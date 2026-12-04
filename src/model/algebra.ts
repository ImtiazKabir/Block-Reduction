/**
 * Small symbolic algebra for block-diagram gains.
 *
 * A gain is a rational function of symbols (G1, H2, K, ...) with integer
 * coefficients. It is stored in a *factored* canonical form:
 *
 *     (n/d) · Π sym^e · Π (multi-term polynomial)^e
 *
 * where exponents may be negative (denominator). Identical factors cancel,
 * so G·(1/G) = 1 and (1+GH)/(1+GH) = 1 automatically. Results come out in the
 * familiar textbook shape, e.g. G1G2 / ((1+G1H1)(1+G2H2)).
 */

export type Mono = [string, number][]; // sorted, powers > 0
export interface Term { c: number; m: Mono }
export type Poly = Term[]; // canonical: combined, no zero coeffs, sorted

export interface Factor { p: Poly; e: number }
export interface Rational {
  n: number; // coefficient numerator (0 => the zero gain)
  d: number; // coefficient denominator (> 0)
  v: [string, number][]; // symbol exponents (non-zero), sorted
  f: Factor[]; // primitive multi-term polynomial factors, sorted by key
}

/* ------------------------------------------------------------------ */
/* helpers                                                             */
/* ------------------------------------------------------------------ */

function gcd(a: number, b: number): number {
  a = Math.abs(a);
  b = Math.abs(b);
  while (b) [a, b] = [b, a % b];
  return a;
}

function splitSym(s: string): [string, number] {
  const m = /^([A-Za-z]+)(\d*)$/.exec(s);
  if (!m) return [s, -1];
  return [m[1], m[2] === '' ? -1 : parseInt(m[2], 10)];
}

/** Natural order: G < G1 < G2 < G10 < H < H1 < K ... */
export function symCmp(a: string, b: string): number {
  const [ba, na] = splitSym(a);
  const [bb, nb] = splitSym(b);
  if (ba !== bb) return ba < bb ? -1 : 1;
  return na - nb;
}

function monoKey(m: Mono): string {
  return m.map(([s, p]) => (p === 1 ? s : `${s}^${p}`)).join('*');
}

function monoDeg(m: Mono): number {
  return m.reduce((a, [, p]) => a + p, 0);
}

function monoCmp(a: Mono, b: Mono): number {
  const da = monoDeg(a);
  const db = monoDeg(b);
  if (da !== db) return da - db;
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    const c = symCmp(a[i][0], b[i][0]);
    if (c) return c;
    if (a[i][1] !== b[i][1]) return b[i][1] - a[i][1];
  }
  return a.length - b.length;
}

function monoMul(a: Mono, b: Mono): Mono {
  const map = new Map<string, number>();
  for (const [s, p] of a) map.set(s, (map.get(s) ?? 0) + p);
  for (const [s, p] of b) map.set(s, (map.get(s) ?? 0) + p);
  return [...map.entries()].filter(([, p]) => p !== 0).sort((x, y) => symCmp(x[0], y[0]));
}

/* ------------------------------------------------------------------ */
/* polynomials                                                         */
/* ------------------------------------------------------------------ */

export function polyNorm(terms: Term[]): Poly {
  const map = new Map<string, Term>();
  for (const t of terms) {
    if (t.c === 0) continue;
    const k = monoKey(t.m);
    const ex = map.get(k);
    if (ex) ex.c += t.c;
    else map.set(k, { c: t.c, m: t.m });
  }
  return [...map.values()].filter((t) => t.c !== 0).sort((a, b) => monoCmp(a.m, b.m));
}

export function polyKey(p: Poly): string {
  return p.map((t) => `${t.c}|${monoKey(t.m)}`).join(';');
}

function polyAdd(a: Poly, b: Poly): Poly {
  return polyNorm([...a.map((t) => ({ ...t })), ...b.map((t) => ({ ...t }))]);
}

function polyMul(a: Poly, b: Poly): Poly {
  const out: Term[] = [];
  for (const x of a) for (const y of b) out.push({ c: x.c * y.c, m: monoMul(x.m, y.m) });
  return polyNorm(out);
}

function polyScale(a: Poly, k: number): Poly {
  return polyNorm(a.map((t) => ({ c: t.c * k, m: t.m })));
}

function polyPow(a: Poly, e: number): Poly {
  let r: Poly = [{ c: 1, m: [] }];
  for (let i = 0; i < e; i++) r = polyMul(r, a);
  return r;
}

/* ------------------------------------------------------------------ */
/* rationals                                                           */
/* ------------------------------------------------------------------ */

export const ZERO: Rational = { n: 0, d: 1, v: [], f: [] };
export const ONE: Rational = { n: 1, d: 1, v: [], f: [] };

export function num(n: number, d = 1): Rational {
  if (d === 0) throw new Error('division by zero');
  if (n === 0) return ZERO;
  if (d < 0) {
    n = -n;
    d = -d;
  }
  const g = gcd(n, d);
  return { n: n / g, d: d / g, v: [], f: [] };
}

export function sym(name: string): Rational {
  return { n: 1, d: 1, v: [[name, 1]], f: [] };
}

export function isZero(r: Rational): boolean {
  return r.n === 0;
}

export function isOne(r: Rational): boolean {
  return r.n === 1 && r.d === 1 && r.v.length === 0 && r.f.length === 0;
}

function build(n: number, d: number, vmap: Map<string, number>, fmap: Map<string, Factor>): Rational {
  if (n === 0) return ZERO;
  if (d < 0) {
    n = -n;
    d = -d;
  }
  const g = gcd(n, d);
  const v = [...vmap.entries()].filter(([, e]) => e !== 0).sort((a, b) => symCmp(a[0], b[0]));
  const f = [...fmap.entries()]
    .filter(([, x]) => x.e !== 0)
    .sort((a, b) => factorCmp(a[1].p, b[1].p, a[0], b[0]))
    .map(([, x]) => x);
  return cancelFactors({ n: n / g, d: d / g, v, f });
}

/* ---- cancelling a factor that divides one on the other side of the bar ---- */

/** Lexicographic monomial order (a true monomial order, needed for division). */
function lexCmp(a: Mono, b: Mono): number {
  let i = 0, j = 0;
  while (i < a.length || j < b.length) {
    const sa = a[i]?.[0], sb = b[j]?.[0];
    const c = sa === undefined ? 1 : sb === undefined ? -1 : symCmp(sa, sb);
    if (c < 0) return 1; // a has a power of an earlier symbol that b lacks
    if (c > 0) return -1;
    if (a[i][1] !== b[j][1]) return a[i][1] - b[j][1];
    i++;
    j++;
  }
  return 0;
}

function leading(p: Poly): Term {
  let best = p[0];
  for (const t of p) if (lexCmp(t.m, best.m) > 0) best = t;
  return best;
}

const divCache = new Map<string, Poly | null>();

/** a / b when b divides a exactly (integer coefficients), else null. */
export function polyDivExact(a: Poly, b: Poly): Poly | null {
  const key = polyKey(a) + '/' + polyKey(b);
  if (divCache.has(key)) return divCache.get(key)!;
  const res = divide(a, b);
  if (divCache.size > 5000) divCache.clear();
  divCache.set(key, res);
  return res;
}

function divide(a: Poly, b: Poly): Poly | null {
  if (!b.length) return null;
  const degA = Math.max(...a.map((t) => monoDeg(t.m)));
  const degB = Math.max(...b.map((t) => monoDeg(t.m)));
  if (degB > degA) return null;
  const symsA = new Set(a.flatMap((t) => t.m.map(([x]) => x)));
  if (b.some((t) => t.m.some(([x]) => !symsA.has(x)))) return null;
  const lb = leading(b);
  let r = a;
  const q: Term[] = [];
  for (let guard = 0; r.length; guard++) {
    if (guard > 4000) return null;
    const lr = leading(r);
    if (lr.c % lb.c !== 0) return null;
    const m: Mono = [];
    const have = new Map(lr.m);
    for (const [x, pw] of lb.m) {
      const h = have.get(x) ?? 0;
      if (h < pw) return null;
      have.set(x, h - pw);
    }
    for (const [x, pw] of have) if (pw > 0) m.push([x, pw]);
    m.sort((u, v) => symCmp(u[0], v[0]));
    const t: Term = { c: lr.c / lb.c, m };
    q.push(t);
    r = polyAdd(r, polyScale(polyMul([t], b), -1));
  }
  return polyNorm(q);
}

function powR(r: Rational, e: number): Rational {
  let out = ONE;
  const base = e < 0 ? inv(r) : r;
  for (let i = 0; i < Math.abs(e); i++) out = mul(out, base);
  return out;
}

/**
 * If a numerator factor divides a denominator factor exactly (or the other
 * way round), cancel it: e.g. (1 − a)/((1 − a)(1 + b)) expanded still
 * simplifies to 1/(1 + b).
 */
function cancelFactors(r: Rational): Rational {
  for (const big of r.f) {
    for (const small of r.f) {
      if (big === small || Math.sign(big.e) === Math.sign(small.e) || small.p.length > big.p.length) continue;
      const q = polyDivExact(big.p, small.p);
      if (!q) continue;
      // big^e = small^e · q^e, and small^e cancels against small's own exponent
      const rest: Rational = { ...r, f: r.f.filter((x) => x !== big) };
      return mul(mul(rest, powR({ ...ONE, f: [{ p: small.p, e: 1 }] }, big.e)), powR(fromPoly(q), big.e));
    }
  }
  return r;
}

function factorCmp(a: Poly, b: Poly, ka: string, kb: string): number {
  if (a.length !== b.length) return a.length - b.length;
  return ka < kb ? -1 : ka > kb ? 1 : 0;
}

function maps(r: Rational): [Map<string, number>, Map<string, Factor>] {
  const vm = new Map<string, number>(r.v);
  const fm = new Map<string, Factor>();
  for (const x of r.f) fm.set(polyKey(x.p), { p: x.p, e: x.e });
  return [vm, fm];
}

export function mul(a: Rational, b: Rational): Rational {
  if (a.n === 0 || b.n === 0) return ZERO;
  const [vm, fm] = maps(a);
  for (const [s, e] of b.v) vm.set(s, (vm.get(s) ?? 0) + e);
  for (const x of b.f) {
    const k = polyKey(x.p);
    const ex = fm.get(k);
    if (ex) ex.e += x.e;
    else fm.set(k, { p: x.p, e: x.e });
  }
  return build(a.n * b.n, a.d * b.d, vm, fm);
}

export function inv(a: Rational): Rational {
  if (a.n === 0) throw new Error('division by zero');
  return {
    n: a.n < 0 ? -a.d : a.d,
    d: Math.abs(a.n),
    v: a.v.map(([s, e]) => [s, -e] as [string, number]),
    f: a.f.map((x) => ({ p: x.p, e: -x.e })),
  };
}

export function div(a: Rational, b: Rational): Rational {
  return mul(a, inv(b));
}

export function neg(a: Rational): Rational {
  return a.n === 0 ? a : { ...a, n: -a.n };
}

export function scale(a: Rational, k: number): Rational {
  return mul(a, num(k));
}

/** Turn an integer polynomial into canonical factored form. */
export function fromPoly(P: Poly): Rational {
  P = polyNorm(P);
  if (P.length === 0) return ZERO;
  let g = 0;
  for (const t of P) g = gcd(g, t.c);
  // monomial gcd
  let mg = new Map<string, number>(P[0].m);
  for (const t of P.slice(1)) {
    const tm = new Map(t.m);
    for (const [s, p] of [...mg]) {
      const q = tm.get(s);
      if (q === undefined) mg.delete(s);
      else mg.set(s, Math.min(p, q));
    }
  }
  let sign = P[0].c < 0 ? -1 : 1;
  const rest = polyNorm(
    P.map((t) => ({
      c: (t.c / g) * sign,
      m: t.m.map(([s, p]) => [s, p - (mg.get(s) ?? 0)] as [string, number]).filter(([, p]) => p > 0),
    })),
  );
  const fm = new Map<string, Factor>();
  let coef = g * sign;
  if (rest.length === 1) {
    coef *= rest[0].c; // ±1
  } else {
    fm.set(polyKey(rest), { p: rest, e: 1 });
  }
  return build(coef, 1, mg, fm);
}

function expandParts(r: Rational, positive: boolean): Poly {
  let p: Poly = [{ c: 1, m: [] }];
  const mono: Mono = r.v
    .filter(([, e]) => (positive ? e > 0 : e < 0))
    .map(([s, e]) => [s, Math.abs(e)] as [string, number]);
  p = polyMul(p, [{ c: 1, m: mono }]);
  for (const x of r.f) if (positive ? x.e > 0 : x.e < 0) p = polyMul(p, polyPow(x.p, Math.abs(x.e)));
  return p;
}

export function numPoly(r: Rational): Poly {
  return polyScale(expandParts(r, true), r.n);
}

export function denPoly(r: Rational): Poly {
  return polyScale(expandParts(r, false), r.d);
}

export function add(a: Rational, b: Rational): Rational {
  if (a.n === 0) return b;
  if (b.n === 0) return a;
  const [va, fa] = maps(a);
  const [vb, fb] = maps(b);
  // common part: minimum exponent of every factor
  const gv = new Map<string, number>();
  for (const s of new Set([...va.keys(), ...vb.keys()])) gv.set(s, Math.min(va.get(s) ?? 0, vb.get(s) ?? 0));
  const gf = new Map<string, Factor>();
  for (const k of new Set([...fa.keys(), ...fb.keys()])) {
    const p = (fa.get(k) ?? fb.get(k))!.p;
    gf.set(k, { p, e: Math.min(fa.get(k)?.e ?? 0, fb.get(k)?.e ?? 0) });
  }
  const G = build(1, 1, gv, new Map([...gf].map(([k, x]) => [k, { ...x }])));
  const ra = div({ ...a, n: 1, d: 1 }, G);
  const rb = div({ ...b, n: 1, d: 1 }, G);
  // ra, rb now have only non-negative exponents
  const A = polyScale(expandParts(ra, true), a.n * b.d);
  const B = polyScale(expandParts(rb, true), b.n * a.d);
  const S = polyAdd(A, B);
  if (S.length === 0) return ZERO;
  return mul(mul(G, fromPoly(S)), num(1, a.d * b.d));
}

export function sub(a: Rational, b: Rational): Rational {
  return add(a, neg(b));
}

export function equals(a: Rational, b: Rational): boolean {
  const l = polyMul(numPoly(a), denPoly(b));
  const r = polyMul(numPoly(b), denPoly(a));
  return polyKey(l) === polyKey(r);
}

export function hasDenominator(r: Rational): boolean {
  return r.d !== 1 || r.v.some(([, e]) => e < 0) || r.f.some((x) => x.e < 0);
}

/* ------------------------------------------------------------------ */
/* display tokens                                                      */
/* ------------------------------------------------------------------ */

export type Tok =
  | { k: 'sym'; base: string; sub: string; sup: string }
  | { k: 'num'; v: string }
  | { k: 'op'; v: '+' | '−' | '·' }
  | { k: 'lp' }
  | { k: 'rp' };

export interface MathLayout {
  sign: boolean; // leading minus in front of whole expression (only for fractions)
  num: Tok[];
  den: Tok[] | null;
}

function symTok(name: string, pow: number): Tok {
  const m = /^([A-Za-z]+)(\d*)$/.exec(name);
  return { k: 'sym', base: m ? m[1] : name, sub: m ? m[2] : '', sup: pow > 1 ? String(pow) : '' };
}

function polyTokens(p: Poly): Tok[] {
  const out: Tok[] = [];
  p.forEach((t, i) => {
    const c = Math.abs(t.c);
    if (i > 0) out.push({ k: 'op', v: t.c < 0 ? '−' : '+' });
    else if (t.c < 0) out.push({ k: 'op', v: '−' });
    if (c !== 1 || t.m.length === 0) out.push({ k: 'num', v: String(c) });
    for (const [s, e] of t.m) out.push(symTok(s, e));
  });
  return out;
}

function productTokens(coef: number, vars: [string, number][], facs: Factor[], allowBare: boolean): Tok[] {
  const out: Tok[] = [];
  const items = vars.length + facs.length;
  if (coef !== 1 || items === 0) out.push({ k: 'num', v: String(coef) });
  for (const [s, e] of vars) out.push(symTok(s, Math.abs(e)));
  for (const x of facs) {
    const bare = allowBare && items === 1 && coef === 1 && Math.abs(x.e) === 1;
    if (!bare) out.push({ k: 'lp' });
    out.push(...polyTokens(x.p));
    if (!bare) out.push({ k: 'rp' });
    if (Math.abs(x.e) > 1) {
      // attach power to the closing paren as a pseudo symbol
      out.push({ k: 'sym', base: '', sub: '', sup: String(Math.abs(x.e)) });
    }
  }
  return out;
}

export function layoutOf(r: Rational): MathLayout {
  if (r.n === 0) return { sign: false, num: [{ k: 'num', v: '0' }], den: null };
  const nv = r.v.filter(([, e]) => e > 0);
  const dv = r.v.filter(([, e]) => e < 0);
  const nf = r.f.filter((x) => x.e > 0);
  const df = r.f.filter((x) => x.e < 0);
  let numToks: Tok[];
  let sign = r.n < 0;
  // Distribute a leading minus into a lone polynomial numerator: −(a−b) → b−a style is avoided,
  // we show "−a + b" which reads naturally.
  if (sign && nv.length === 0 && nf.length === 1 && nf[0].e === 1 && Math.abs(r.n) === 1) {
    numToks = polyTokens(polyScale(nf[0].p, -1));
    sign = false;
  } else {
    numToks = productTokens(Math.abs(r.n), nv, nf, true);
  }
  const hasDen = r.d !== 1 || dv.length > 0 || df.length > 0;
  if (!hasDen) {
    if (sign) numToks = [{ k: 'op', v: '−' }, ...numToks];
    return { sign: false, num: numToks, den: null };
  }
  return { sign, num: numToks, den: productTokens(r.d, dv, df, true) };
}

function tokText(t: Tok, explicit: boolean): string {
  switch (t.k) {
    case 'sym':
      return (t.base ? t.base + t.sub : '') + (t.sup ? '^' + t.sup : '');
    case 'num':
      return t.v;
    case 'op':
      return t.v === '·' ? (explicit ? '*' : '·') : t.v === '−' ? (explicit ? '-' : '−') : '+';
    case 'lp':
      return '(';
    case 'rp':
      return ')';
  }
}

function toksText(ts: Tok[], explicit: boolean): string {
  let s = '';
  ts.forEach((t, i) => {
    const prev = ts[i - 1];
    const isOp = t.k === 'op';
    if (isOp && i > 0) s += ` ${tokText(t, explicit)} `;
    else {
      if (explicit && prev && !(prev.k === 'op') && prev.k !== 'lp' && t.k !== 'rp' && !(t.k === 'sym' && !t.base))
        s += '*';
      s += tokText(t, explicit);
    }
  });
  return s;
}

/** Human readable: G1G2/(1 + G1H1) */
export function toText(r: Rational): string {
  const L = layoutOf(r);
  const n = toksText(L.num, false);
  if (!L.den) return n;
  const multi = (ts: Tok[]) => ts.some((t) => t.k === 'op') || ts.length > 1;
  const nn = L.num.some((t) => t.k === 'op') ? `(${n})` : n;
  const dd = multi(L.den) ? `(${toksText(L.den, false)})` : toksText(L.den, false);
  return `${L.sign ? '−' : ''}${nn}/${dd}`;
}

/** Machine readable string that `parseExpr` reads back exactly. */
export function toExpr(r: Rational): string {
  const L = layoutOf(r);
  const n = toksText(L.num, true);
  if (!L.den) return n;
  return `${L.sign ? '-' : ''}(${n})/(${toksText(L.den, true)})`;
}

function tokLatex(ts: Tok[]): string {
  return ts
    .map((t) => {
      switch (t.k) {
        case 'sym':
          return (t.base ? t.base + (t.sub ? `_{${t.sub}}` : '') : '') + (t.sup ? `^{${t.sup}}` : '');
        case 'num':
          return t.v;
        case 'op':
          return t.v === '−' ? ' - ' : t.v === '+' ? ' + ' : ' \\cdot ';
        case 'lp':
          return '\\left(';
        case 'rp':
          return '\\right)';
      }
    })
    .join('');
}

export function toLatex(r: Rational): string {
  const L = layoutOf(r);
  if (!L.den) return tokLatex(L.num);
  return `${L.sign ? '-' : ''}\\dfrac{${tokLatex(L.num)}}{${tokLatex(L.den)}}`;
}

/* ------------------------------------------------------------------ */
/* parser                                                              */
/* ------------------------------------------------------------------ */

type PTok = { t: 'num'; v: Rational } | { t: 'sym'; v: string } | { t: 'op'; v: string };

function lex(src: string): PTok[] {
  const out: PTok[] = [];
  let i = 0;
  const s = src.replace(/−/g, '-').replace(/·/g, '*');
  while (i < s.length) {
    const ch = s[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      let j = i;
      while (j < s.length && /[0-9.]/.test(s[j])) j++;
      const lit = s.slice(i, j);
      if (!/^\d+(\.\d+)?$/.test(lit) && !/^\.\d+$/.test(lit)) throw new Error(`Bad number "${lit}"`);
      const [ip, fp = ''] = lit.split('.');
      const d = Math.pow(10, fp.length);
      out.push({ t: 'num', v: num(parseInt((ip || '0') + fp, 10), d) });
      i = j;
      continue;
    }
    if (/[A-Z]/.test(ch)) {
      let j = i + 1;
      while (j < s.length && /[0-9]/.test(s[j])) j++;
      out.push({ t: 'sym', v: s.slice(i, j) });
      i = j;
      continue;
    }
    if (/[a-z]/.test(ch)) throw new Error(`Use capital letters for block names (found "${ch}")`);
    if ('+-*/()^'.includes(ch)) {
      out.push({ t: 'op', v: ch });
      i++;
      continue;
    }
    throw new Error(`Unexpected character "${ch}"`);
  }
  return out;
}

/** Parse a gain such as "G1", "H", "2", "-1", "G1G2/(1+G1H1)", "1/G". */
export function parseExpr(src: string): Rational {
  const toks = lex(src);
  if (toks.length === 0) throw new Error('Empty gain');
  let pos = 0;
  const peek = () => toks[pos];
  const isOp = (v: string) => peek()?.t === 'op' && (peek() as any).v === v;

  function expr(): Rational {
    let r = term();
    while (isOp('+') || isOp('-')) {
      const o = (toks[pos++] as any).v;
      const t = term();
      r = o === '+' ? add(r, t) : sub(r, t);
    }
    return r;
  }
  function term(): Rational {
    let r = unary();
    for (;;) {
      if (isOp('*')) {
        pos++;
        r = mul(r, unary());
      } else if (isOp('/')) {
        pos++;
        const d = unary();
        if (isZero(d)) throw new Error('Division by zero');
        r = div(r, d);
      } else if (peek() && (peek().t === 'sym' || peek().t === 'num' || isOp('('))) {
        r = mul(r, unary());
      } else break;
    }
    return r;
  }
  function unary(): Rational {
    if (isOp('-')) {
      pos++;
      return neg(unary());
    }
    if (isOp('+')) {
      pos++;
      return unary();
    }
    return power();
  }
  function power(): Rational {
    let b = atom();
    if (isOp('^')) {
      pos++;
      const e = peek();
      if (!e || e.t !== 'num' || e.v.d !== 1) throw new Error('Exponent must be a whole number');
      pos++;
      const k = e.v.n;
      let r = ONE;
      for (let i = 0; i < k; i++) r = mul(r, b);
      b = r;
    }
    return b;
  }
  function atom(): Rational {
    const t = peek();
    if (!t) throw new Error('Unexpected end of gain');
    if (t.t === 'num') {
      pos++;
      return t.v;
    }
    if (t.t === 'sym') {
      pos++;
      return sym(t.v);
    }
    if (isOp('(')) {
      pos++;
      const r = expr();
      if (!isOp(')')) throw new Error('Missing ")"');
      pos++;
      return r;
    }
    throw new Error(`Unexpected "${(t as any).v}"`);
  }
  const r = expr();
  if (pos !== toks.length) throw new Error(`Unexpected "${(toks[pos] as any).v}"`);
  return r;
}
