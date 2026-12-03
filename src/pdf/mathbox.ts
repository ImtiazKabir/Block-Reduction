/**
 * A tiny TeX-like typesetter that draws formulas as real (selectable) PDF
 * text with jsPDF. It understands the LaTeX subset produced by this app:
 *   \dfrac \frac \tfrac  _{} ^{}  \left( \right)  \cdot \pm \mp \to
 *   \Rightarrow  \text{}  \; \, \quad \qquad  letters, digits, + - = ( ) /
 * Variables are set in Times Italic, numbers/operators in Times Roman.
 * Coordinates are jsPDF user units (mm); y grows downwards.
 */
import type { jsPDF } from 'jspdf';

const PT = 25.4 / 72; // mm per point

export interface Box {
  w: number;
  h: number; // height above baseline
  d: number; // depth below baseline
  draw(pdf: jsPDF, x: number, y: number): void; // y = baseline
}

/* ------------------------------ parser ------------------------------ */

type Node =
  | { t: 'chars'; s: string; font: 'italic' | 'normal' }
  | { t: 'op'; s: string; kind: 'bin' | 'rel' }
  | { t: 'space'; em: number }
  | { t: 'frac'; num: Node[]; den: Node[]; small: boolean }
  | { t: 'delim'; l: string; r: string; body: Node[] }
  | { t: 'scripts'; base: Node; sup?: Node[]; sub?: Node[] }
  | { t: 'group'; body: Node[] };

function tokenize(src: string): string[] {
  const out: string[] = [];
  for (let i = 0; i < src.length; ) {
    const c = src[i];
    if (c === '\\') {
      const m = /^\\([A-Za-z]+|.)/.exec(src.slice(i));
      out.push(m![0]);
      i += m![0].length;
      if (/^\\(text|mathrm|mathcal)$/.test(m![0]) && src[i] === '{') {
        // keep the argument verbatim (spaces matter in text)
        let depth = 0, j = i;
        for (; j < src.length; j++) {
          if (src[j] === '{') depth++;
          else if (src[j] === '}' && --depth === 0) break;
        }
        out.push('\u0000' + src.slice(i + 1, j).replace(/\\[;,]/g, ' '));
        i = j + 1;
      }
    } else if (/\s/.test(c)) i++;
    else {
      out.push(c);
      i++;
    }
  }
  return out;
}

function parse(src: string): Node[] {
  const toks = tokenize(src);
  let p = 0;
  const group = (): Node[] => {
    if (toks[p] === '{') {
      p++;
      const body = list(['}']);
      p++; // }
      return body;
    }
    const a = atom();
    return a ? [a] : [];
  };
  const rawText = (): string => {
    const tk = toks[p++] ?? '';
    return tk.startsWith('\u0000') ? tk.slice(1) : tk;
  };
  const atom = (): Node | null => {
    const tk = toks[p++];
    if (tk === undefined) return null;
    switch (tk) {
      case '{': {
        const body = list(['}']);
        p++;
        return { t: 'group', body };
      }
      case '\\dfrac':
        return { t: 'frac', num: group(), den: group(), small: false };
      case '\\frac':
      case '\\tfrac':
        return { t: 'frac', num: group(), den: group(), small: true };
      case '\\left': {
        const l = toks[p++];
        const body = list(['\\right']);
        p++; // \right
        const r = toks[p++];
        return { t: 'delim', l: l.replace('\\', ''), r: r.replace('\\', ''), body };
      }
      case '\\text':
      case '\\mathrm':
        return { t: 'chars', s: rawText(), font: 'normal' };
      case '\\mathcal':
        return { t: 'chars', s: rawText(), font: 'normal' };
      case '\\underbrace': {
        const g = group();
        if (toks[p] === '_') {
          p++;
          group();
        }
        return { t: 'group', body: g };
      }
      case '\\cdot':
        return { t: 'op', s: '·', kind: 'bin' };
      case '\\pm':
        return { t: 'op', s: '±', kind: 'bin' };
      case '\\mp':
        return { t: 'op', s: '∓', kind: 'bin' };
      case '\\parallel':
        return { t: 'op', s: '||', kind: 'bin' };
      case '\\to':
        return { t: 'op', s: '→', kind: 'rel' };
      case '\\Rightarrow':
        return { t: 'op', s: '⇒', kind: 'rel' };
      case '\\;':
        return { t: 'space', em: 0.28 };
      case '\\,':
        return { t: 'space', em: 0.17 };
      case '\\!':
        return { t: 'space', em: -0.12 };
      case '\\quad':
        return { t: 'space', em: 1 };
      case '\\qquad':
        return { t: 'space', em: 2 };
      case '\\{':
        return { t: 'chars', s: '{', font: 'normal' };
      case '\\}':
        return { t: 'chars', s: '}', font: 'normal' };
      case '\\big':
      case '\\Big':
        return { t: 'space', em: 0 };
      case '+':
      case '-':
        return { t: 'op', s: tk === '-' ? '–' : '+', kind: 'bin' };
      case '=':
        return { t: 'op', s: '=', kind: 'rel' };
      default:
        if (/^[A-Za-z]$/.test(tk)) return { t: 'chars', s: tk, font: 'italic' };
        if (tk.startsWith('\\')) return { t: 'chars', s: tk.slice(1), font: 'normal' };
        return { t: 'chars', s: tk, font: 'normal' };
    }
  };
  const list = (stop: string[]): Node[] => {
    const out: Node[] = [];
    while (p < toks.length && !stop.includes(toks[p])) {
      const a = atom();
      if (!a) break;
      let node: Node = a;
      // scripts
      while (toks[p] === '^' || toks[p] === '_') {
        const which = toks[p++];
        const g = group();
        const s: Node = node.t === 'scripts' ? node : { t: 'scripts', base: node };
        if (which === '^') (s as any).sup = g;
        else (s as any).sub = g;
        node = s;
      }
      out.push(node);
    }
    return out;
  };
  return list([]);
}

/* ------------------------------ layout ------------------------------ */

function textBox(pdf: jsPDF, s: string, font: 'italic' | 'normal', size: number): Box {
  pdf.setFont('times', font);
  pdf.setFontSize(size);
  const em = size * PT;
  const w = pdf.getTextWidth(s) + (font === 'italic' ? em * 0.04 : 0);
  return {
    w,
    h: em * 0.68,
    d: /[()|gjpqy,]/.test(s) ? em * 0.22 : em * 0.02,
    draw(pdf, x, y) {
      pdf.setFont('times', font);
      pdf.setFontSize(size);
      pdf.text(s, x, y);
    },
  };
}

function hbox(items: Box[]): Box {
  const w = items.reduce((a, b) => a + b.w, 0);
  const h = Math.max(0, ...items.map((b) => b.h));
  const d = Math.max(0, ...items.map((b) => b.d));
  return {
    w,
    h,
    d,
    draw(pdf, x, y) {
      let cx = x;
      for (const b of items) {
        b.draw(pdf, cx, y);
        cx += b.w;
      }
    },
  };
}

const space = (w: number): Box => ({ w, h: 0, d: 0, draw() {} });

function opBox(pdf: jsPDF, s: string, size: number): Box {
  const em = size * PT;
  if (s === '→' || s === '⇒' || s === '∓') {
    const w = s === '∓' ? em * 0.6 : em * 1.0;
    return {
      w,
      h: em * 0.5,
      d: em * 0.05,
      draw(pdf, x, y) {
        const lw = em * 0.05;
        pdf.setLineWidth(lw);
        const ax = y - em * 0.25; // math axis
        if (s === '∓') {
          const c = x + w / 2, r = em * 0.24;
          pdf.line(c - r, ax - em * 0.2, c + r, ax - em * 0.2); // minus on top
          pdf.line(c - r, ax + em * 0.12, c + r, ax + em * 0.12); // plus below
          pdf.line(c, ax - em * 0.04, c, ax + em * 0.3);
          return;
        }
        const x0 = x + em * 0.08, x1 = x + w - em * 0.08;
        if (s === '→') pdf.line(x0, ax, x1, ax);
        else {
          pdf.line(x0, ax - em * 0.08, x1 - em * 0.1, ax - em * 0.08);
          pdf.line(x0, ax + em * 0.08, x1 - em * 0.1, ax + em * 0.08);
        }
        pdf.line(x1, ax, x1 - em * 0.25, ax - em * 0.18);
        pdf.line(x1, ax, x1 - em * 0.25, ax + em * 0.18);
      },
    };
  }
  return textBox(pdf, s, 'normal', size);
}

function parenBox(pdf: jsPDF, ch: string, body: Box, size: number): Box {
  if (ch === '.' || ch === '') return space(0);
  const em = size * PT;
  const H = body.h + body.d;
  if (H <= em * 1.05 && '()[]|'.includes(ch)) {
    const b = textBox(pdf, ch, 'normal', size);
    return b;
  }
  // stretchy vector parenthesis matching the body height
  const top = body.h + em * 0.08;
  const bot = body.d + em * 0.08;
  const hh = top + bot;
  const w = Math.min(em * 0.5, em * 0.22 + hh * 0.08);
  return {
    w,
    h: top,
    d: bot,
    draw(pdf, x, y) {
      pdf.setLineWidth(em * 0.055);
      const left = ch === '(' || ch === '[';
      const xa = left ? x + w * 0.8 : x + w * 0.2;
      const bulge = (left ? -1 : 1) * w * 0.75;
      if (ch === '(' || ch === ')') {
        pdf.lines([[bulge, hh * 0.28, bulge, hh * 0.72, 0, hh]], xa, y - top, [1, 1], 'S');
      } else {
        const xs = left ? x + w * 0.25 : x + w * 0.75;
        pdf.line(xa, y - top, xs, y - top);
        pdf.line(xs, y - top, xs, y + bot);
        pdf.line(xs, y + bot, xa, y + bot);
      }
    },
  };
}

function layoutList(pdf: jsPDF, nodes: Node[], size: number): Box {
  const em = size * PT;
  const items: Box[] = [];
  nodes.forEach((n, i) => {
    if (n.t === 'op') {
      const prev = nodes[i - 1];
      const unary = n.kind === 'bin' && (!prev || prev.t === 'op' || (prev.t === 'chars' && /[(\[=]$/.test(prev.s)));
      const gap = unary ? 0 : n.kind === 'rel' ? em * 0.28 : em * 0.22;
      items.push(space(gap), opBox(pdf, n.s, size), space(gap));
    } else items.push(layoutNode(pdf, n, size));
  });
  return hbox(items);
}

function layoutNode(pdf: jsPDF, n: Node, size: number): Box {
  const em = size * PT;
  switch (n.t) {
    case 'chars':
      return textBox(pdf, n.s, n.font, size);
    case 'op':
      return opBox(pdf, n.s, size);
    case 'space':
      return space(n.em * em);
    case 'group':
      return layoutList(pdf, n.body, size);
    case 'frac': {
      const s2 = n.small ? size * 0.8 : size;
      const num = layoutList(pdf, n.num, s2);
      const den = layoutList(pdf, n.den, s2);
      const axis = em * 0.26, th = em * 0.045, gap = em * 0.14, pad = em * 0.12;
      const w = Math.max(num.w, den.w) + 2 * pad;
      return {
        w,
        h: axis + th / 2 + gap + num.d + num.h,
        d: den.h + den.d + gap + th / 2 - axis,
        draw(pdf, x, y) {
          num.draw(pdf, x + (w - num.w) / 2, y - axis - th / 2 - gap - num.d);
          den.draw(pdf, x + (w - den.w) / 2, y - axis + th / 2 + gap + den.h);
          pdf.setLineWidth(th);
          pdf.line(x + pad * 0.4, y - axis, x + w - pad * 0.4, y - axis);
        },
      };
    }
    case 'delim': {
      const body = layoutList(pdf, n.body, size);
      return hbox([parenBox(pdf, n.l, body, size), body, parenBox(pdf, n.r, body, size)]);
    }
    case 'scripts': {
      const base = layoutNode(pdf, n.base, size);
      const ss = size * 0.68;
      const sup = n.sup ? layoutList(pdf, n.sup, ss) : null;
      const sub = n.sub ? layoutList(pdf, n.sub, ss) : null;
      const up = Math.max(em * 0.38, base.h - em * 0.25);
      const down = Math.max(em * 0.2, base.d + em * 0.05);
      const sw = Math.max(sup?.w ?? 0, sub?.w ?? 0);
      return {
        w: base.w + sw + em * 0.03,
        h: Math.max(base.h, sup ? up + sup.h : 0),
        d: Math.max(base.d, sub ? down + sub.d : 0),
        draw(pdf, x, y) {
          base.draw(pdf, x, y);
          if (sup) sup.draw(pdf, x + base.w + em * 0.02, y - up);
          if (sub) sub.draw(pdf, x + base.w - em * 0.02, y + down);
        },
      };
    }
  }
}

/** Typeset a LaTeX-subset formula at `size` points. */
export function mathBox(pdf: jsPDF, latex: string, size: number): Box {
  return layoutList(pdf, parse(latex), size);
}

/** Typeset and shrink (down to 55%) so the formula fits `maxW`. */
export function fitMath(pdf: jsPDF, latex: string, size: number, maxW: number): Box {
  let s = size;
  let b = mathBox(pdf, latex, s);
  while (b.w > maxW && s > size * 0.55) {
    s *= 0.92;
    b = mathBox(pdf, latex, s);
  }
  return b;
}
