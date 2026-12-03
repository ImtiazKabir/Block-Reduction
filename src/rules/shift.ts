/** Rules 4–10: shifting take-off points and adders, rearranging adders. */
import { inv, toLatex } from '../model/algebra';
import { Diagram, DNode, Selection, cloneDiagram, edge as getEdge, Kind } from '../model/graph';
import { Rule, Outcome } from './types';
import {
  fail,
  ok,
  txt,
  lx,
  selNodes,
  selectionText,
  outOf,
  inOf,
  newBlock,
  newSummer,
  tapEdge,
  pickMain,
  width,
  node,
  inEdges,
  outEdges,
  addEdge,
  removeNode,
  removeEdge,
  retarget,
  describe,
  gainOf,
} from './helpers';

const kindName: Record<Kind, string> = {
  block: 'block',
  summer: 'adder',
  takeoff: 'take-off point',
  input: 'input',
  output: 'output',
};

function pair(d: Diagram, sel: Selection, a: Kind, b: Kind): [DNode, DNode] | string {
  const ns = selNodes(d, sel);
  const A = ns.filter((n) => n.kind === a);
  const B = ns.filter((n) => n.kind === b);
  if (a === b) {
    if (ns.length === 2 && A.length === 2) return [A[0], A[1]];
  } else if (ns.length === 2 && A.length === 1 && B.length === 1) return [A[0], B[0]];
  return `Select one ${kindName[a]} and ${a === b ? 'another' : 'one'} ${kindName[b]}. You selected ${selectionText(d, sel)}.`;
}

/** candidate selections: every edge a→b (or b→a), and every choice of an optional "main" edge */
function pairCandidates(d: Diagram, a: Kind, b: Kind, dir: 'ab' | 'ba', mains: (d: Diagram, x: DNode, y: DNode) => string[]) {
  const out: Selection[] = [];
  for (const e of d.edges) {
    const f = node(d, e.from), t = node(d, e.to);
    const [x, y] = dir === 'ab' ? [f, t] : [t, f];
    if (x.kind === a && y.kind === b) {
      const ms = mains(d, x, y);
      if (!ms.length) out.push({ nodes: [x.id, y.id], edges: [] });
      for (const m of ms) out.push({ nodes: [x.id, y.id], edges: [m] });
    }
  }
  return out;
}

const none = () => [] as string[];

/* ================================================================== */
/* Rule 4 — take-off point moved before (ahead of) a block             */
/* ================================================================== */

export const takeoffBeforeBlock: Rule = {
  id: 4,
  name: 'Shifting a take-off point before a block',
  short: 'Take-off → before block',
  kind: 'shift',
  statement:
    'A take-off point located after (at the output of) block G may be moved to before the block (its input), provided each branch leaving the take-off point, other than the main path, has a block G inserted in it so that its signal is unchanged.',
  formula: 'y = Gx \\;\\Rightarrow\\; \\text{branch gets } G',
  select: 'Select the take-off point and the block just before it. (Optional: also click the wire that should stay on the main path.)',
  run(d0, sel): Outcome {
    const p = pair(d0, sel, 'takeoff', 'block');
    if (typeof p === 'string') return fail(p);
    const [t, g] = p;
    const eGT = outOf(d0, g.id);
    if (!eGT || eGT.to !== t.id) {
      const eTG = inOf(d0, g.id);
      if (eTG && eTG.from === t.id)
        return fail(`This take-off point is already before ${describe(d0, g.id)}. To move it after the block use Rule 5.`);
      return fail(`The take-off point is not directly at the output of ${describe(d0, g.id)}, so it cannot be moved across that block.`);
    }
    const d = cloneDiagram(d0);
    const T = node(d, t.id), G = node(d, g.id);
    const outs = outEdges(d, T.id);
    const main = pickMain(d, outs, sel, 'to');
    const others = outs.filter((e) => e.id !== main.id);
    const ein = inOf(d, G.id)!;
    const egt = getEdge(d, eGT.id);
    retarget(d, ein, T.id);
    egt.from = T.id;
    egt.to = G.id;
    main.from = G.id;
    T.x = G.x - width(G) / 2 - 28;
    T.y = G.y;
    const created: string[] = [];
    const spawnFrom: Record<string, string> = {};
    for (const e of others) {
      const dst = node(d, e.to);
      const K = newBlock(d, gainOf(G), (T.x + dst.x) / 2, dst.y);
      addEdge(d, T.id, K.id);
      e.from = K.id;
      created.push(K.id);
      spawnFrom[K.id] = G.id;
    }
    const gt = txt(gainOf(G));
    return ok({
      diagram: d,
      involved: { nodes: [t.id, g.id], edges: [eGT.id, ...others.map((e) => e.id)] },
      created,
      mergeInto: {},
      spawnFrom,
      explanation: `Rule 4: the take-off point moves from the output of ${gt} to its input. The branch used to carry ${gt}·x, but now picks off x, so a block ${gt} is inserted in it.`,
      latex: `\\text{branch: } x \\;\\to\\; ${lx(gainOf(G))}\\,x`,
    });
  },
  candidates(d) {
    return pairCandidates(d, 'takeoff', 'block', 'ba', (dd, t) => outEdges(dd, t.id).map((e) => e.id));
  },
};

/* ================================================================== */
/* Rule 5 — take-off point moved after (beyond) a block                */
/* ================================================================== */

export const takeoffAfterBlock: Rule = {
  id: 5,
  name: 'Shifting a take-off point after a block',
  short: 'Take-off → after block',
  kind: 'shift',
  statement:
    'A take-off point located before (at the input of) block G may be moved to after the block (its output), provided each branch leaving the take-off point, other than the one into G, has a block 1/G inserted in it so that its signal is unchanged.',
  formula: 'x = \\tfrac{1}{G}\\,y \\;\\Rightarrow\\; \\text{branch gets } \\tfrac{1}{G}',
  select: 'Select the take-off point and the block just after it.',
  run(d0, sel) {
    const p = pair(d0, sel, 'takeoff', 'block');
    if (typeof p === 'string') return fail(p);
    const [t, g] = p;
    const eTG = inOf(d0, g.id);
    if (!eTG || eTG.from !== t.id) {
      const eGT = outOf(d0, g.id);
      if (eGT && eGT.to === t.id)
        return fail(`This take-off point is already after ${describe(d0, g.id)}. To move it before the block use Rule 4.`);
      return fail(`The take-off point does not feed ${describe(d0, g.id)} directly, so it cannot be moved across that block.`);
    }
    const d = cloneDiagram(d0);
    const T = node(d, t.id), G = node(d, g.id);
    const ein = inOf(d, T.id)!;
    const etg = getEdge(d, eTG.id);
    const eout = outOf(d, G.id)!;
    const others = outEdges(d, T.id).filter((e) => e.id !== etg.id);
    retarget(d, ein, G.id);
    etg.from = G.id;
    etg.to = T.id;
    eout.from = T.id;
    T.x = G.x + width(G) / 2 + 28;
    T.y = G.y;
    const created: string[] = [];
    const spawnFrom: Record<string, string> = {};
    const ig = inv(gainOf(G));
    for (const e of others) {
      const dst = node(d, e.to);
      const K = newBlock(d, ig, (T.x + dst.x) / 2, dst.y);
      addEdge(d, T.id, K.id);
      e.from = K.id;
      created.push(K.id);
      spawnFrom[K.id] = G.id;
    }
    const gt = txt(gainOf(G));
    return ok({
      diagram: d,
      involved: { nodes: [t.id, g.id], edges: [eTG.id, ...others.map((e) => e.id)] },
      created,
      mergeInto: {},
      spawnFrom,
      explanation: `Rule 5: the take-off point moves from the input of ${gt} to its output. The branch now picks off ${gt}·x instead of x, so a block 1/${gt.includes(' ') ? `(${gt})` : gt} is inserted to undo it.`,
      latex: `\\text{branch: } ${lx(gainOf(G))}\\,x \\cdot ${toLatex(ig)} = x`,
    });
  },
  candidates(d) {
    return pairCandidates(d, 'takeoff', 'block', 'ab', none);
  },
};

/* ================================================================== */
/* Rule 6 — take-off point moved before (ahead of) an adder            */
/* ================================================================== */

export const takeoffBeforeAdder: Rule = {
  id: 6,
  name: 'Shifting a take-off point before an adder',
  short: 'Take-off → before adder',
  kind: 'shift',
  statement:
    'A take-off point located after (at the output of) an adder may be moved to before the adder (onto its main input), provided each branch leaving the take-off point, other than the main path, gets its own adder that re-adds the original adder’s other inputs with the same signs.',
  formula: 'y = x \\pm z \\;\\Rightarrow\\; \\text{branch} = x \\pm z',
  select: 'Select the take-off point and the adder just before it. (Optional: click the adder input wire that is the main input.)',
  run(d0, sel) {
    const p = pair(d0, sel, 'takeoff', 'summer');
    if (typeof p === 'string') return fail(p);
    const [t, s] = p;
    const eST = outOf(d0, s.id);
    if (!eST || eST.to !== t.id) {
      if (outEdges(d0, t.id).some((e) => e.to === s.id))
        return fail('This take-off point is on an input of the adder (before it). To move it after the adder use Rule 7.');
      return fail('The take-off point is not directly at the output of this adder.');
    }
    if (outEdges(d0, t.id).some((e) => e.to === s.id))
      return fail('This take-off point also feeds back straight into the same adder (a unity loop). Close that loop with Rule 1 first.');
    const d = cloneDiagram(d0);
    const T = node(d, t.id), S = node(d, s.id);
    const ins = inEdges(d, S.id);
    const m = pickMain(d, ins, sel, 'from');
    const sm = m.sign ?? 1;
    const others = ins.filter((e) => e.id !== m.id);
    const outs = outEdges(d, T.id);
    const b0 = pickMain(d, outs, sel, 'to');
    const branches = outs.filter((e) => e.id !== b0.id);
    const est = getEdge(d, eST.id);
    retarget(d, m, T.id);
    est.from = T.id;
    est.to = S.id;
    est.sign = sm;
    b0.from = S.id;
    T.x = S.x - 40;
    T.y = S.y;
    const created: string[] = [];
    const spawnFrom: Record<string, string> = {};
    const cache = new Map<string, string>();
    for (const bj of branches) {
      const dst = node(d, bj.to);
      const Sj = newSummer(d, (T.x + dst.x) / 2, dst.y);
      created.push(Sj.id);
      spawnFrom[Sj.id] = S.id;
      bj.from = Sj.id;
      addEdge(d, T.id, Sj.id, sm);
      for (const ei of others) {
        const before = new Set(d.nodes.map((n) => n.id));
        const tap = tapEdge(d, ei, cache);
        if (!before.has(tap)) created.push(tap);
        addEdge(d, tap, Sj.id, ei.sign ?? 1);
      }
    }
    return ok({
      diagram: d,
      involved: { nodes: [t.id, s.id], edges: [eST.id, ...branches.map((e) => e.id)] },
      created,
      mergeInto: {},
      spawnFrom,
      explanation:
        'Rule 6: the take-off point moves from the output of the adder to its main input. The branch used to receive the adder’s output, so a copy of the adder (with the same other inputs and signs) is placed in the branch.',
      latex: '\\text{branch} = x \\pm z \\text{ (re-added)}',
    });
  },
  candidates(d) {
    return pairCandidates(d, 'takeoff', 'summer', 'ba', none);
  },
};

/* ================================================================== */
/* Rule 7 — take-off point moved after (beyond) an adder               */
/* ================================================================== */

export const takeoffAfterAdder: Rule = {
  id: 7,
  name: 'Shifting a take-off point after an adder',
  short: 'Take-off → after adder',
  kind: 'shift',
  statement:
    'A take-off point located on an input of an adder may be moved to after the adder (its output), provided each branch leaving the take-off point gets an adder that subtracts the original adder’s other inputs, so the branch still carries the original signal.',
  formula: 'y = x \\pm z \\;\\Rightarrow\\; x = y \\mp z',
  select: 'Select the take-off point and the adder it feeds.',
  run(d0, sel) {
    const p = pair(d0, sel, 'takeoff', 'summer');
    if (typeof p === 'string') return fail(p);
    const [t, s] = p;
    const eTS = outEdges(d0, t.id).find((e) => e.to === s.id);
    if (!eTS) {
      const eST = outOf(d0, s.id);
      if (eST && eST.to === t.id)
        return fail('This take-off point is already after the adder. To move it before the adder use Rule 6.');
      return fail('The take-off point does not feed this adder directly.');
    }
    if (outEdges(d0, t.id).filter((e) => e.to === s.id).length > 1)
      return fail('This take-off point feeds the adder through two wires. Combine them first with the parallel rule (Rule 3).');
    const d = cloneDiagram(d0);
    const T = node(d, t.id), S = node(d, s.id);
    const ets = getEdge(d, eTS.id);
    const s0 = ets.sign ?? 1;
    const ein = inOf(d, T.id)!;
    const eout = outOf(d, S.id)!;
    const others = inEdges(d, S.id).filter((e) => e.id !== ets.id);
    const branches = outEdges(d, T.id).filter((e) => e.id !== ets.id);
    retarget(d, ein, S.id, s0);
    ets.from = S.id;
    ets.to = T.id;
    delete ets.sign;
    eout.from = T.id;
    T.x = S.x + 40;
    T.y = S.y;
    const created: string[] = [];
    const spawnFrom: Record<string, string> = {};
    const cache = new Map<string, string>();
    for (const bj of branches) {
      const dst = node(d, bj.to);
      const Sj = newSummer(d, (T.x + dst.x) / 2, dst.y);
      created.push(Sj.id);
      spawnFrom[Sj.id] = S.id;
      bj.from = Sj.id;
      addEdge(d, T.id, Sj.id, s0);
      for (const ei of others) {
        const before = new Set(d.nodes.map((n) => n.id));
        const tap = tapEdge(d, ei, cache);
        if (!before.has(tap)) created.push(tap);
        addEdge(d, tap, Sj.id, (-s0 * (ei.sign ?? 1)) as 1 | -1);
      }
    }
    return ok({
      diagram: d,
      involved: { nodes: [t.id, s.id], edges: [eTS.id, ...branches.map((e) => e.id)] },
      created,
      mergeInto: {},
      spawnFrom,
      explanation:
        'Rule 7: the take-off point moves from the adder’s input to its output. The branch would now receive the adder’s output, so an adder is placed in the branch that subtracts the other inputs again, leaving the original signal.',
      latex: 'x = y \\mp z',
    });
  },
  candidates(d) {
    return pairCandidates(d, 'takeoff', 'summer', 'ab', none);
  },
};

/* ================================================================== */
/* Rule 8 — rearrangement (merging) of adders                          */
/* ================================================================== */

export const rearrangeAdders: Rule = {
  id: 8,
  name: 'Rearrangement of adders',
  short: 'Merge adders',
  kind: 'shift',
  statement:
    'Two adders connected directly (the output of one feeds the other) can be combined into a single adder with all of their inputs. Signs entering the first adder are multiplied by the sign of the link between the two. Addition is associative and commutative, so the order of summing points can be rearranged freely.',
  formula: '(x \\pm y) \\pm z = x \\pm y \\pm z',
  select: 'Select the two adjacent adders.',
  run(d0, sel) {
    const p = pair(d0, sel, 'summer', 'summer');
    if (typeof p === 'string') return fail(p);
    let [a, b] = p;
    let e = outOf(d0, a.id);
    if (!e || e.to !== b.id) {
      [a, b] = [b, a];
      e = outOf(d0, a.id);
    }
    if (!e || e.to !== b.id)
      return fail('These adders are not directly connected. Rearrangement applies only to adders where one feeds straight into the other.');
    const d = cloneDiagram(d0);
    const s12 = e.sign ?? 1;
    for (const ei of inEdges(d, a.id)) retarget(d, ei, b.id, (s12 * (ei.sign ?? 1)) as 1 | -1);
    removeEdge(d, e.id);
    removeNode(d, a.id);
    return ok({
      diagram: d,
      involved: { nodes: [a.id, b.id], edges: [e.id] },
      created: [],
      mergeInto: { [a.id]: b.id },
      spawnFrom: {},
      explanation:
        'Rule 8: the two adjacent adders are merged into one adder that sums all their inputs' +
        (s12 === -1 ? ' (inputs of the first adder flip sign because it entered the second with −).' : '.'),
      latex: '(x \\pm y) \\pm z = x \\pm y \\pm z',
    });
  },
  candidates(d) {
    return pairCandidates(d, 'summer', 'summer', 'ab', none);
  },
};

/* ================================================================== */
/* Rule 9 — adder moved before (ahead of) a block                      */
/* ================================================================== */

export const adderBeforeBlock: Rule = {
  id: 9,
  name: 'Shifting an adder before a block',
  short: 'Adder → before block',
  kind: 'shift',
  statement:
    'An adder located after (at the output of) block G may be moved to before the block, provided each of the adder’s other inputs gets a block 1/G inserted in it.',
  formula: 'Gx \\pm z = G\\left(x \\pm \\tfrac{z}{G}\\right)',
  select: 'Select the adder and the block just before it.',
  run(d0, sel) {
    const p = pair(d0, sel, 'summer', 'block');
    if (typeof p === 'string') return fail(p);
    const [s, g] = p;
    const eGS = outOf(d0, g.id);
    if (!eGS || eGS.to !== s.id) {
      const eSG = outOf(d0, s.id);
      if (eSG && eSG.to === g.id) return fail(`This adder is already before ${describe(d0, g.id)}. To move it after the block use Rule 10.`);
      return fail(`The output of ${describe(d0, g.id)} does not go straight into this adder.`);
    }
    const d = cloneDiagram(d0);
    const S = node(d, s.id), G = node(d, g.id);
    const egs = getEdge(d, eGS.id);
    const sg = egs.sign ?? 1;
    const ein = inOf(d, G.id)!;
    const eout = outOf(d, S.id)!;
    const others = inEdges(d, S.id).filter((e) => e.id !== egs.id);
    retarget(d, ein, S.id, sg);
    egs.from = S.id;
    egs.to = G.id;
    delete egs.sign;
    eout.from = G.id;
    S.x = G.x - width(G) / 2 - 40;
    S.y = G.y;
    const ig = inv(gainOf(G));
    const created: string[] = [];
    const spawnFrom: Record<string, string> = {};
    for (const ei of others) {
      const src = node(d, ei.from);
      const sign = ei.sign ?? 1;
      const K = newBlock(d, ig, (src.x + S.x) / 2, src.y);
      retarget(d, ei, K.id);
      addEdge(d, K.id, S.id, sign);
      created.push(K.id);
      spawnFrom[K.id] = G.id;
    }
    const gt = txt(gainOf(G));
    return ok({
      diagram: d,
      involved: { nodes: [s.id, g.id], edges: [eGS.id, ...others.map((e) => e.id)] },
      created,
      mergeInto: {},
      spawnFrom,
      explanation: `Rule 9: the adder moves from the output of ${gt} to its input. The other inputs will now pass through ${gt}, so each gets a block 1/${gt.includes(' ') ? `(${gt})` : gt} first.`,
      latex: `${lx(gainOf(G))}x \\pm z = ${lx(gainOf(G))}\\left(x \\pm ${lx(ig)}z\\right)`,
    });
  },
  candidates(d) {
    return pairCandidates(d, 'summer', 'block', 'ba', none);
  },
};

/* ================================================================== */
/* Rule 10 — adder moved after (beyond) a block                        */
/* ================================================================== */

export const adderAfterBlock: Rule = {
  id: 10,
  name: 'Shifting an adder after a block',
  short: 'Adder → after block',
  kind: 'shift',
  statement:
    'An adder located before (at the input of) block G may be moved to after the block, provided each of the adder’s other inputs gets a block G inserted in it.',
  formula: 'G(x \\pm z) = Gx \\pm Gz',
  select: 'Select the adder and the block just after it. (Optional: click the adder input wire that is the main input.)',
  run(d0, sel) {
    const p = pair(d0, sel, 'summer', 'block');
    if (typeof p === 'string') return fail(p);
    const [s, g] = p;
    const eSG = outOf(d0, s.id);
    if (!eSG || eSG.to !== g.id) {
      const eGS = outOf(d0, g.id);
      if (eGS && eGS.to === s.id) return fail(`This adder is already after ${describe(d0, g.id)}. To move it before the block use Rule 9.`);
      return fail(`This adder does not feed ${describe(d0, g.id)} directly.`);
    }
    const d = cloneDiagram(d0);
    const S = node(d, s.id), G = node(d, g.id);
    const esg = getEdge(d, eSG.id);
    const ins = inEdges(d, S.id);
    const m = pickMain(d, ins, sel, 'from');
    const sm = m.sign ?? 1;
    const others = ins.filter((e) => e.id !== m.id);
    const eout = outOf(d, G.id)!;
    retarget(d, m, G.id);
    esg.from = G.id;
    esg.to = S.id;
    esg.sign = sm;
    eout.from = S.id;
    S.x = G.x + width(G) / 2 + 40;
    S.y = G.y;
    const created: string[] = [];
    const spawnFrom: Record<string, string> = {};
    for (const ei of others) {
      const src = node(d, ei.from);
      const sign = ei.sign ?? 1;
      const K = newBlock(d, gainOf(G), (src.x + S.x) / 2, src.y);
      retarget(d, ei, K.id);
      addEdge(d, K.id, S.id, sign);
      created.push(K.id);
      spawnFrom[K.id] = G.id;
    }
    const gt = txt(gainOf(G));
    return ok({
      diagram: d,
      involved: { nodes: [s.id, g.id], edges: [eSG.id, ...others.map((e) => e.id)] },
      created,
      mergeInto: {},
      spawnFrom,
      explanation: `Rule 10: the adder moves from the input of ${gt} to its output. The other inputs no longer pass through ${gt}, so each gets its own block ${gt}.`,
      latex: `${lx(gainOf(G))}(x \\pm z) = ${lx(gainOf(G))}x \\pm ${lx(gainOf(G))}z`,
    });
  },
  candidates(d) {
    return pairCandidates(d, 'summer', 'block', 'ab', (dd, s) => inEdges(dd, s.id).map((e) => e.id));
  },
};
