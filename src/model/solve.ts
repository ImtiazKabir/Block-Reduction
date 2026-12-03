/**
 * Independent overall transfer function C/R, used as ground truth.
 * Unknowns are the adder output signals; every other signal is a chain
 * of blocks / take-off points back to an adder or to R.
 */
import { Rational, ONE, ZERO, mul, add, sub, div, isZero, neg } from './algebra';
import { Diagram, node, inEdges, gainOf } from './graph';

interface Traced {
  gain: Rational;
  base: string; // 'R' input id or summer id
}

function trace(d: Diagram, fromId: string): Traced {
  let g = ONE;
  let cur = fromId;
  for (let guard = 0; guard < 500; guard++) {
    const n = node(d, cur);
    if (n.kind === 'input' || n.kind === 'summer') return { gain: g, base: cur };
    if (n.kind === 'output') throw new Error('Output C cannot feed anything');
    const ins = inEdges(d, cur);
    if (ins.length !== 1) throw new Error(`Node ${cur} must have exactly one input`);
    if (n.kind === 'block') g = mul(g, gainOf(n));
    cur = ins[0].from;
  }
  throw new Error('A loop without any adder was found (algebraic loop)');
}

export function transferFunction(d: Diagram): Rational {
  const R = d.nodes.find((n) => n.kind === 'input');
  const C = d.nodes.find((n) => n.kind === 'output');
  if (!R || !C) throw new Error('Need input R and output C');
  const S = d.nodes.filter((n) => n.kind === 'summer').map((n) => n.id);
  const idx = new Map(S.map((s, i) => [s, i]));
  const n = S.length;
  const A: Rational[][] = S.map(() => S.map(() => ZERO));
  const b: Rational[] = S.map(() => ZERO);
  S.forEach((s, i) => {
    A[i][i] = ONE;
    for (const e of inEdges(d, s)) {
      const t = trace(d, e.from);
      const g = e.sign === -1 ? neg(t.gain) : t.gain;
      if (t.base === R.id) b[i] = add(b[i], g);
      else {
        const j = idx.get(t.base)!;
        A[i][j] = sub(A[i][j], g);
      }
    }
  });
  // Gauss-Jordan elimination
  for (let c = 0; c < n; c++) {
    let p = -1;
    for (let r = c; r < n; r++) if (!isZero(A[r][c])) { p = r; break; }
    if (p < 0) throw new Error('The loop equations are singular (e.g. a loop gain of exactly 1 with positive feedback)');
    [A[c], A[p]] = [A[p], A[c]];
    [b[c], b[p]] = [b[p], b[c]];
    const piv = A[c][c];
    for (let k = c; k < n; k++) A[c][k] = div(A[c][k], piv);
    b[c] = div(b[c], piv);
    for (let r = 0; r < n; r++) {
      if (r === c || isZero(A[r][c])) continue;
      const f = A[r][c];
      for (let k = c; k < n; k++) A[r][k] = sub(A[r][k], mul(f, A[c][k]));
      b[r] = sub(b[r], mul(f, b[c]));
    }
  }
  const cin = inEdges(d, C.id);
  if (cin.length !== 1) throw new Error('Output C must have exactly one input');
  const t = trace(d, cin[0].from);
  if (t.base === R.id) return t.gain;
  return mul(t.gain, b[idx.get(t.base)!]);
}
