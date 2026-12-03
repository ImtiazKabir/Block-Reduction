import { mul, add, div, ONE, scale, Rational, toLatex, isOne, isZero } from '../model/algebra';
import { Diagram, DEdge, DNode, Selection, cloneDiagram, edge as getEdge } from '../model/graph';
import { Rule } from './types';
import {
  fail,
  ok,
  txt,
  lx,
  cap,
  selNodes,
  byKind,
  selectionText,
  outOf,
  inOf,
  newBlock,
  node,
  findNode,
  inEdges,
  outEdges,
  addEdge,
  removeNode,
  removeEdge,
  retarget,
  describe,
  gainOf,
} from './helpers';

/* ================================================================== */
/* Rule 2 — series                                                     */
/* ================================================================== */

export const seriesRule: Rule = {
  id: 2,
  name: 'Blocks in series (cascade)',
  short: 'Series',
  kind: 'reduce',
  statement:
    'When the output of one block feeds directly into the input of another block, with no take-off point or adder between them, the two blocks can be replaced by a single block whose gain is the product of their gains.',
  formula: 'G_1 \\;\\to\\; G_2 \\;\\Rightarrow\\; G_1G_2',
  select: 'Select the two blocks.',
  run(d0, sel) {
    const ns = selNodes(d0, sel);
    const bs = byKind(ns, 'block');
    if (ns.length !== 2 || bs.length !== 2)
      return fail(`Series needs exactly two blocks selected. You selected ${selectionText(d0, sel)}.`);
    let [a, b] = bs;
    let e = outOf(d0, a.id);
    if (!e || e.to !== b.id) {
      [a, b] = [b, a];
      e = outOf(d0, a.id);
    }
    if (!e || e.to !== b.id) {
      const ea = outOf(d0, bs[0].id);
      const eb = outOf(d0, bs[1].id);
      const where = (x: DNode, ex?: DEdge) => (ex ? `the output of ${describe(d0, x.id)} goes to ${describe(d0, ex.to)}` : '');
      return fail(
        `These blocks are not in series: ${where(bs[0], ea)}, and ${where(bs[1], eb)}. ` +
          'Blocks are in series only when one block’s output is wired straight into the other’s input, with no take-off point or adder in between. ' +
          'If a take-off point or adder is in the way, try shifting it first (Rules 4–10).',
      );
    }
    const d = cloneDiagram(d0);
    const A = node(d, a.id), B = node(d, b.id);
    const g = mul(gainOf(A), gainOf(B));
    const M = newBlock(d, g, (A.x + B.x) / 2, (A.y + B.y) / 2);
    const ein = inOf(d, A.id)!;
    const eout = outOf(d, B.id)!;
    retarget(d, ein, M.id);
    eout.from = M.id;
    removeNode(d, A.id);
    removeNode(d, B.id);
    return ok({
      diagram: d,
      involved: { nodes: [a.id, b.id], edges: [e.id] },
      created: [M.id],
      mergeInto: { [a.id]: M.id, [b.id]: M.id },
      spawnFrom: {},
      explanation: `Rule 2 (series): ${txt(gainOf(a))} and ${txt(gainOf(b))} are cascaded, so their gains multiply: ${txt(g)}.`,
      latex: `${lx(gainOf(a))} \\cdot ${lx(gainOf(b))} = ${toLatex(g)}`,
    });
  },
  candidates(d) {
    const out: Selection[] = [];
    for (const e of d.edges) {
      const a = node(d, e.from), b = node(d, e.to);
      if (a.kind === 'block' && b.kind === 'block') out.push({ nodes: [a.id, b.id], edges: [] });
    }
    return out;
  },
};

/* ================================================================== */
/* Rule 3 — parallel                                                   */
/* ================================================================== */

interface Branch {
  first: DEdge; // T → (B or S)
  block?: DNode;
  last: DEdge; // (B or T) → S
  gain: Rational;
  sign: 1 | -1;
}
interface ParMatch {
  T: DNode;
  S: DNode;
  b1: Branch;
  b2: Branch;
}

function branchesBetween(d: Diagram, T: DNode, S: DNode): Branch[] {
  const out: Branch[] = [];
  for (const e of outEdges(d, T.id)) {
    if (e.to === S.id) out.push({ first: e, last: e, gain: ONE, sign: e.sign ?? 1 });
    else {
      const B = node(d, e.to);
      const o = B.kind === 'block' ? outOf(d, B.id) : undefined;
      if (o && o.to === S.id) out.push({ first: e, block: B, last: o, gain: gainOf(B), sign: o.sign ?? 1 });
    }
  }
  return out;
}

function parallelMatches(d: Diagram): ParMatch[] {
  const res: ParMatch[] = [];
  for (const T of d.nodes.filter((n) => n.kind === 'takeoff'))
    for (const S of d.nodes.filter((n) => n.kind === 'summer')) {
      const br = branchesBetween(d, T, S);
      for (let i = 0; i < br.length; i++)
        for (let j = i + 1; j < br.length; j++) res.push({ T, S, b1: br[i], b2: br[j] });
    }
  return res;
}

const parNodes = (m: ParMatch) => [m.T.id, m.S.id, ...(m.b1.block ? [m.b1.block.id] : []), ...(m.b2.block ? [m.b2.block.id] : [])];

export const parallelRule: Rule = {
  id: 3,
  name: 'Blocks in parallel',
  short: 'Parallel',
  kind: 'reduce',
  statement:
    'When two branches start from the same take-off point and end at the same adder, and each branch contains a single block (or is a plain wire, gain 1), they can be replaced by a single block whose gain is the signed sum of the branch gains.',
  formula: 'G_1 \\parallel G_2 \\;\\Rightarrow\\; G_1 \\pm G_2',
  select: 'Select the two parallel blocks (or a block plus its take-off point / adder if the other branch is a plain wire).',
  run(d0, sel) {
    const ns = selNodes(d0, sel);
    if (!ns.length) return fail('Select the two parallel blocks first.');
    const bad = ns.filter((n) => !['block', 'takeoff', 'summer'].includes(n.kind));
    if (bad.length) return fail(`${cap(describe(d0, bad[0].id))} cannot be part of a parallel combination.`);
    const selBlocks = byKind(ns, 'block').map((n) => n.id);
    const ms = parallelMatches(d0).filter((m) => {
      const nodes = parNodes(m);
      if (!sel.nodes.every((id) => nodes.includes(id))) return false;
      const mb = nodes.filter((id) => node(d0, id).kind === 'block');
      return selBlocks.length === mb.length || ns.some((n) => n.kind !== 'block');
    });
    if (!ms.length) {
      const bs = byKind(ns, 'block');
      if (bs.length === 2) {
        const [a, b] = bs;
        const ia = inOf(d0, a.id), ib = inOf(d0, b.id), oa = outOf(d0, a.id), ob = outOf(d0, b.id);
        if (ia && ib && ia.from !== ib.from)
          return fail(
            `These blocks are not in parallel: their inputs do not come from the same take-off point (${describe(d0, a.id)} is fed by ${describe(d0, ia.from)}, ${describe(d0, b.id)} by ${describe(d0, ib.from)}).`,
          );
        if (oa && ob && oa.to !== ob.to)
          return fail(
            `These blocks start at the same take-off point but end at different places (${describe(d0, oa.to)} and ${describe(d0, ob.to)}). Parallel blocks must meet at the same adder.`,
          );
      }
      return fail(
        'No parallel combination matches your selection. Parallel needs two branches that start at the same take-off point and end at the same adder, each holding just one block (or a plain wire). ' +
          'If a branch holds two blocks, combine them first with the series rule.',
      );
    }
    const m = ms[0];
    const d = cloneDiagram(d0);
    const g1 = m.b1.sign === 1 ? m.b1.gain : scale(m.b1.gain, -1);
    const g2 = m.b2.sign === 1 ? m.b2.gain : scale(m.b2.gain, -1);
    const g = add(g1, g2);
    const S = node(d, m.S.id);
    const T = node(d, m.T.id);
    const blocksIn = [m.b1.block, m.b2.block].filter(Boolean) as DNode[];
    const pos = blocksIn.length
      ? [...blocksIn].sort((a, b) => Math.abs(a.y - S.y) - Math.abs(b.y - S.y))[0]
      : { x: (T.x + S.x) / 2, y: S.y };
    const N = newBlock(d, g, pos.x, pos.y);
    // reuse branch 1's wires
    const f1 = getEdge(d, m.b1.first.id);
    const l1 = getEdge(d, m.b1.last.id);
    if (m.b1.block) {
      retarget(d, f1, N.id);
      l1.from = N.id;
      l1.sign = 1;
      removeNode(d, m.b1.block.id);
    } else {
      removeEdge(d, f1.id);
      addEdge(d, T.id, N.id);
      addEdge(d, N.id, S.id, 1);
    }
    if (m.b2.block) removeNode(d, m.b2.block.id);
    else removeEdge(d, m.b2.first.id);
    const sgn = (s: number) => (s === 1 ? '+' : '−');
    return ok({
      diagram: d,
      involved: {
        nodes: parNodes(m),
        edges: [m.b1.first.id, m.b1.last.id, m.b2.first.id, m.b2.last.id],
      },
      created: [N.id],
      mergeInto: Object.fromEntries(blocksIn.map((b) => [b.id, N.id])),
      spawnFrom: {},
      explanation: `Rule 3 (parallel): the branches (${sgn(m.b1.sign)}${txt(m.b1.gain)}) and (${sgn(m.b2.sign)}${txt(m.b2.gain)}) leave the same take-off point and meet at the same adder, so their gains add: ${txt(g)}.`,
      latex: `${m.b1.sign === 1 ? '' : '-'}${lx(m.b1.gain)} ${m.b2.sign === 1 ? '+' : '-'} ${lx(m.b2.gain)} = ${toLatex(g)}`,
    });
  },
  candidates(d) {
    return parallelMatches(d).map((m) => ({ nodes: parNodes(m), edges: [] }));
  },
};

/* ================================================================== */
/* Rule 1 — feedback loop                                              */
/* ================================================================== */

interface FbMatch {
  S: DNode;
  G?: DNode;
  T: DNode;
  H?: DNode;
  eSG: DEdge; // S → G (or S → T when G = 1)
  eGT?: DEdge; // G → T
  eTH: DEdge; // T → H (or T → S when H = 1)
  eFb: DEdge; // H → S (or T → S)
}

function feedbackMatches(d: Diagram): FbMatch[] {
  const res: FbMatch[] = [];
  for (const S of d.nodes.filter((n) => n.kind === 'summer')) {
    const eSG = outOf(d, S.id);
    if (!eSG) continue;
    let G: DNode | undefined;
    let eGT: DEdge | undefined;
    let T: DNode | undefined;
    const x = node(d, eSG.to);
    if (x.kind === 'block') {
      G = x;
      eGT = outOf(d, x.id);
      const t = eGT && node(d, eGT.to);
      if (t && t.kind === 'takeoff') T = t;
    } else if (x.kind === 'takeoff') T = x;
    if (!T) continue;
    for (const e of outEdges(d, T.id)) {
      if (e.to === S.id) res.push({ S, G, T, eSG, eGT, eTH: e, eFb: e });
      else {
        const H = node(d, e.to);
        const o = H.kind === 'block' ? outOf(d, H.id) : undefined;
        if (o && o.to === S.id) res.push({ S, G, T, H, eSG, eGT, eTH: e, eFb: o });
      }
    }
  }
  return res;
}

const fbNodes = (m: FbMatch) => [m.S.id, m.T.id, ...(m.G ? [m.G.id] : []), ...(m.H ? [m.H.id] : [])];

export const feedbackRule: Rule = {
  id: 1,
  name: 'Closed-loop (feedback) system',
  short: 'Feedback',
  kind: 'reduce',
  statement:
    'An adder followed by a forward block G whose output is picked off at a take-off point and returned through a feedback block H (or a plain wire, H = 1) into the same adder forms a closed loop. It is replaced by the single block G/(1 + GH) for negative feedback, or G/(1 − GH) for positive feedback.',
  formula: '\\underbrace{\\dfrac{G}{1 + GH}}_{\\text{negative fb}} \\qquad \\underbrace{\\dfrac{G}{1 - GH}}_{\\text{positive fb}}',
  select: 'Select the forward block G and the feedback block H (or the adder of the loop).',
  run(d0, sel) {
    const ns = selNodes(d0, sel);
    if (!ns.length) return fail('Select the blocks of the loop (forward block G and feedback block H).');
    const ms = feedbackMatches(d0).filter((m) => {
      const nodes = fbNodes(m);
      return sel.nodes.every((id) => nodes.includes(id));
    });
    if (!ms.length) {
      const bs = byKind(ns, 'block');
      const reasons: string[] = [];
      for (const b of bs) {
        const i = inOf(d0, b.id), o = outOf(d0, b.id);
        const ni = i && node(d0, i.from), no = o && node(d0, o.to);
        if (no && no.kind === 'summer') continue; // looks like a feedback block
        if (ni && ni.kind !== 'summer')
          reasons.push(`${cap(describe(d0, b.id))} is not fed directly by an adder (its input comes from ${describe(d0, ni.id)}).`);
        else if (no && no.kind !== 'takeoff')
          reasons.push(`The output of ${describe(d0, b.id)} goes to ${describe(d0, no.id)}, not to a take-off point that loops back.`);
      }
      return fail(
        'No closed loop matches your selection. ' +
          (reasons.length ? reasons.join(' ') + ' ' : '') +
          'A loop needs: adder → forward block G → take-off point → feedback block H (or plain wire) → back into that same adder. ' +
          'If another block, adder or take-off point sits inside the loop, simplify or shift it first.',
      );
    }
    const m = ms[0];
    const d = cloneDiagram(d0);
    const G = m.G ? gainOf(m.G) : ONE;
    const H = m.H ? gainOf(m.H) : ONE;
    const sf = m.eFb.sign ?? 1;
    const den = add(ONE, scale(mul(G, H), -sf));
    if (isZero(den))
      return fail('This loop has a loop gain of exactly 1 with positive feedback, so 1 − GH = 0 and the loop cannot be closed on its own. Try a different step.');
    const cl = div(G, den);
    const S = node(d, m.S.id);
    const T = node(d, m.T.id);
    const pos = m.G ? node(d, m.G.id) : { x: (S.x + T.x) / 2, y: S.y };
    const N = newBlock(d, cl, pos.x, pos.y);
    const others = inEdges(d, S.id).filter((e) => e.id !== m.eFb.id);
    const removeS = others.length === 1 && others[0].sign !== -1;
    const eSG = getEdge(d, m.eSG.id);
    const mergeInto: Record<string, string> = {};
    if (m.G) {
      const eGT = getEdge(d, m.eGT!.id);
      if (removeS) {
        retarget(d, others[0], N.id);
        removeEdge(d, eSG.id);
      } else retarget(d, eSG, N.id);
      eGT.from = N.id;
      removeNode(d, m.G.id);
      mergeInto[m.G.id] = N.id;
    } else {
      if (removeS) retarget(d, others[0], N.id);
      else addEdge(d, S.id, N.id);
      eSG.from = N.id;
    }
    removeEdge(d, m.eTH.id);
    removeEdge(d, m.eFb.id);
    if (m.H) {
      removeNode(d, m.H.id);
      mergeInto[m.H.id] = N.id;
    }
    if (removeS) {
      removeNode(d, S.id);
      mergeInto[S.id] = N.id;
    }
    const kind = sf === -1 ? 'negative' : 'positive';
    const op = sf === -1 ? '+' : '-';
    return ok({
      diagram: d,
      involved: { nodes: fbNodes(m), edges: [m.eSG.id, ...(m.eGT ? [m.eGT.id] : []), m.eTH.id, m.eFb.id] },
      created: [N.id],
      mergeInto,
      spawnFrom: {},
      explanation:
        `Rule 1 (closed loop, ${kind} feedback): forward gain G = ${txt(G)}, feedback gain H = ${txt(H)}, ` +
        `so the loop becomes G/(1 ${sf === -1 ? '+' : '−'} GH) = ${txt(cl)}.` +
        (!removeS ? ' The adder keeps its other inputs.' : ''),
      latex: `\\dfrac{G}{1 ${op} GH} = \\dfrac{${toLatex(G)}}{1 ${op} ${isOne(G) || isOne(H) ? lx(mul(G, H)) : lx(G) + lx(H)}} = ${toLatex(cl)}`,
    });
  },
  candidates(d) {
    return feedbackMatches(d)
      .filter((m) => {
        const G = m.G ? gainOf(m.G) : ONE;
        const H = m.H ? gainOf(m.H) : ONE;
        return !isZero(add(ONE, scale(mul(G, H), -(m.eFb.sign ?? 1))));
      })
      .map((m) => ({ nodes: fbNodes(m), edges: [] }));
  },
};

export { findNode };
