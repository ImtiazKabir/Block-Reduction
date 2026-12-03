import { Rational, num, toLatex, toText, layoutOf, hasDenominator } from '../model/algebra';
import {
  Diagram,
  DNode,
  DEdge,
  Selection,
  node,
  findNode,
  inEdges,
  outEdges,
  addNode,
  addEdge,
  removeNode,
  removeEdge,
  retarget,
  describe,
  gainOf,
} from '../model/graph';
import { analyze } from '../model/layout';
import { nodeSize } from '../model/geometry';
import { Outcome, StepResult } from './types';

export const fail = (reason: string): Outcome => ({ ok: false, reason });

export function ok(r: Omit<StepResult, 'notes'> & { notes?: string[] }): Outcome {
  return { ok: true, result: { notes: [], ...r } };
}

export const txt = (r: Rational) => toText(r);

/** LaTeX with parentheses if the gain is a sum or a fraction. */
export function lx(r: Rational): string {
  const L = layoutOf(r);
  const s = toLatex(r);
  if (hasDenominator(r) || L.num.some((t) => t.k === 'op' && t.v !== '·') || L.sign) return `\\left(${s}\\right)`;
  return s;
}

export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function selNodes(d: Diagram, sel: Selection): DNode[] {
  return sel.nodes.map((id) => findNode(d, id)).filter(Boolean) as DNode[];
}

export function byKind(ns: DNode[], k: DNode['kind']) {
  return ns.filter((n) => n.kind === k);
}

export function selectionText(d: Diagram, sel: Selection): string {
  if (!sel.nodes.length) return 'nothing';
  return sel.nodes.map((id) => describe(d, id)).join(', ');
}

export const outOf = (d: Diagram, id: string): DEdge | undefined => outEdges(d, id)[0];
export const inOf = (d: Diagram, id: string): DEdge | undefined => inEdges(d, id)[0];

export function newBlock(d: Diagram, gain: Rational, x: number, y: number): DNode {
  return addNode(d, { kind: 'block', gain, x, y }, 'b');
}
export function newSummer(d: Diagram, x: number, y: number): DNode {
  return addNode(d, { kind: 'summer', x, y }, 's');
}
export function newTakeoff(d: Diagram, x: number, y: number): DNode {
  return addNode(d, { kind: 'takeoff', x, y }, 't');
}

export const width = (n: DNode) => nodeSize(n).w;

/**
 * Pick the "main" edge among candidates: an explicitly selected one wins,
 * otherwise the edge staying on the main forward path, then any forward edge.
 */
export function pickMain(d: Diagram, cands: DEdge[], sel: Selection, end: 'from' | 'to'): DEdge {
  const chosen = cands.find((e) => sel.edges.includes(e.id));
  if (chosen) return chosen;
  const A = analyze(d);
  const score = (e: DEdge) => {
    const other = e[end];
    let s = 0;
    if (A.backEdges.has(e.id)) s -= 10;
    if (A.main.has(other)) s += 4;
    if (A.forward.has(other)) s += 2;
    if (e.sign !== -1) s += 1;
    return s;
  };
  return [...cands].sort((a, b) => score(b) - score(a))[0];
}

/** A take-off point that carries the signal on edge e (inserting one if needed). */
export function tapEdge(d: Diagram, e: DEdge, cache: Map<string, string>): string {
  const src = node(d, e.from);
  if (src.kind === 'takeoff') return src.id;
  const hit = cache.get(e.id);
  if (hit) return hit;
  const dst = node(d, e.to);
  const t = newTakeoff(d, (src.x + dst.x) / 2, (src.y + dst.y) / 2);
  addEdge(d, src.id, t.id);
  e.from = t.id;
  cache.set(e.id, t.id);
  return t.id;
}

/**
 * Automatic tidy-ups that do not change any signal:
 *  - a take-off point with a single branch is just a wire
 *  - an adder with a single + input is just a wire
 *  - an adder with a single − input is a gain of −1
 */
export function cleanup(d: Diagram, res: { mergeInto: Record<string, string>; created: string[] }): string[] {
  const notes = new Set<string>();
  for (let guard = 0; guard < 100; guard++) {
    let changed = false;
    for (const n of [...d.nodes]) {
      const ins = inEdges(d, n.id);
      const outs = outEdges(d, n.id);
      if (n.kind === 'takeoff' && ins.length === 1 && findNode(d, ins[0].from)?.kind === 'takeoff') {
        const parent = ins[0].from;
        for (const o of outs) o.from = parent;
        removeEdge(d, ins[0].id);
        removeNode(d, n.id);
        res.mergeInto[n.id] = parent;
        res.created = res.created.filter((c) => c !== n.id);
        notes.add('Two take-off points in a row carry the same signal, so they were merged into one.');
        changed = true;
      } else if (n.kind === 'takeoff' && outs.length === 1 && ins.length === 1) {
        outs[0].from = ins[0].from;
        removeEdge(d, ins[0].id);
        removeNode(d, n.id);
        res.created = res.created.filter((c) => c !== n.id);
        notes.add('A take-off point left with a single branch is just a wire, so it was removed.');
        changed = true;
      } else if (n.kind === 'summer' && ins.length === 1 && outs.length === 1) {
        const i = ins[0];
        const o = outs[0];
        if (i.sign !== -1) {
          retarget(d, i, o.to, o.sign);
          removeNode(d, n.id);
          res.created = res.created.filter((c) => c !== n.id);
          notes.add('An adder left with a single (+) input is just a wire, so it was removed.');
        } else {
          const b = newBlock(d, num(-1), n.x, n.y);
          retarget(d, i, b.id);
          o.from = b.id;
          removeNode(d, n.id);
          res.mergeInto[n.id] = b.id;
          res.created = [...res.created.filter((c) => c !== n.id), b.id];
          notes.add('An adder left with a single (−) input is the same as a gain of −1.');
        }
        changed = true;
      }
      if (changed) break;
    }
    if (!changed) break;
  }
  return [...notes];
}

export { node, findNode, inEdges, outEdges, addEdge, removeNode, removeEdge, retarget, describe, gainOf };
