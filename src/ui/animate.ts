/** Builds interpolated frames between two diagrams for step animations. */
import { Diagram, DNode, DEdge, Selection } from '../model/graph';
import { StepResult } from '../rules/types';

export type Cls = '' | 'hl' | 'new' | 'sel' | 'hint' | 'move';

export interface DrawNode {
  node: DNode;
  opacity: number;
  scale: number;
  cls: Cls;
  ctx: Diagram; // diagram used for port/flip decisions
}
export interface DrawEdge {
  key: string;
  edge: DEdge;
  opacity: number;
  cls: Cls;
  ctx: Diagram;
}
export interface Frame {
  nodes: DrawNode[];
  edges: DrawEdge[];
  bounds: Diagram[]; // diagrams whose bbox the view should cover
}

/** One part sliding to its tidy position, during [t0, t1] ms of the tidy phase. */
export interface TidyMove {
  id: string;
  from: { x: number; y: number };
  to: { x: number; y: number };
  t0: number;
  t1: number;
}
export interface TidyPlan {
  final: Diagram;
  moves: TidyMove[];
  total: number;
  pause: number; // ms of stillness before the first part moves
}

/**
 * A step animation: highlight → morph `from` into `to` (the rule's direct,
 * untidied result) → settle, then optionally a tidy phase that moves the
 * parts one at a time to `tidy.final`. A standalone tidy uses only the last
 * phase (hl = morph = settle = 0).
 */
export interface Anim {
  from: Diagram;
  to: Diagram;
  result?: StepResult;
  ruleId: number;
  start: number;
  hl: number; // ms
  morph: number;
  settle: number;
  tidy?: TidyPlan;
}

export const animTotal = (a: Anim) => a.hl + a.morph + a.settle + (a.tidy ? a.tidy.pause + a.tidy.total : 0);

/** Order parts left-to-right (then top-to-bottom) and give each its own slot. */
export function makeTidyPlan(mid: Diagram, final: Diagram, perMs: number, pause = 350): TidyPlan | undefined {
  const at = new Map(final.nodes.map((n) => [n.id, n]));
  const moving = mid.nodes
    .map((n) => ({ n, f: at.get(n.id) }))
    .filter(({ n, f }) => f && (Math.hypot(f.x - n.x, f.y - n.y) > 3 || (n.kind === 'block' && !!f.flip !== !!n.flip)))
    .sort((a, b) => a.f!.x - b.f!.x || a.f!.y - b.f!.y);
  const bendChanged = mid.edges.some((e) => e.bend);
  if (!moving.length && !bendChanged) return undefined;
  const moves: TidyMove[] = [];
  let t = 0;
  for (const { n, f } of moving) {
    moves.push({ id: n.id, from: { x: n.x, y: n.y }, to: { x: f!.x, y: f!.y }, t0: t, t1: t + perMs });
    t += perMs * 0.75;
  }
  const total = moving.length ? t + perMs * 0.25 : perMs;
  return { final, moves, total, pause };
}

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const clamp = (t: number) => Math.max(0, Math.min(1, t));
const seg = (t: number, a: number, b: number) => clamp((t - a) / (b - a));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export function staticFrame(d: Diagram, styles: { nodes?: Record<string, Cls>; edges?: Record<string, Cls> } = {}): Frame {
  return {
    nodes: d.nodes.map((n) => ({ node: n, opacity: 1, scale: 1, cls: styles.nodes?.[n.id] ?? '', ctx: d })),
    edges: d.edges.map((e) => ({ key: e.id, edge: e, opacity: 1, cls: styles.edges?.[e.id] ?? '', ctx: d })),
    bounds: [d],
  };
}

function selStyles(sel: Selection, cls: Cls) {
  return {
    nodes: Object.fromEntries(sel.nodes.map((id) => [id, cls])) as Record<string, Cls>,
    edges: Object.fromEntries(sel.edges.map((id) => [id, cls])) as Record<string, Cls>,
  };
}

export type Phase = 'hl' | 'morph' | 'settle' | 'tidy' | 'done';

export function animPhase(a: Anim, now: number): { phase: Phase; t: number } {
  const e = now - a.start;
  if (e < a.hl) return { phase: 'hl', t: e / a.hl };
  if (e < a.hl + a.morph) return { phase: 'morph', t: (e - a.hl) / a.morph };
  if (e < a.hl + a.morph + a.settle) return { phase: 'settle', t: (e - a.hl - a.morph) / a.settle };
  if (a.tidy && e < animTotal(a)) return { phase: 'tidy', t: e - a.hl - a.morph - a.settle - a.tidy.pause };
  return { phase: 'done', t: 1 };
}

/** The diagram shown at the end of an animation. */
export const animFinal = (a: Anim) => a.tidy?.final ?? a.to;

export function frameAt(a: Anim, now: number): Frame {
  const { phase, t } = animPhase(a, now);
  const { from, to, result } = a;
  if (phase === 'hl') return staticFrame(from, result ? selStyles(result.involved, 'hl') : {});
  if (phase === 'settle')
    return staticFrame(to, result ? { nodes: Object.fromEntries(result.created.map((id) => [id, 'new' as Cls])) } : {});
  if (phase === 'tidy') return tidyFrame(to, a.tidy!, t);
  if (phase === 'done') return staticFrame(animFinal(a));
  if (!result) return staticFrame(to);

  const oldIds = new Map(from.nodes.map((n) => [n.id, n]));
  const newIds = new Map(to.nodes.map((n) => [n.id, n]));
  const tm = ease(seg(t, 0.12, 0.88));
  // a crossfade, so the middle of the morph shows old and new parts together
  const fadeOut = 1 - ease(seg(t, 0.1, 0.8));
  const fadeIn = ease(seg(t, 0.2, 0.9));

  // where does each old node travel to?
  const target = (n: DNode): { x: number; y: number } => {
    const nn = newIds.get(n.id);
    if (nn) return nn;
    const m = result.mergeInto[n.id];
    const mm = m ? newIds.get(m) : undefined;
    return mm ?? n;
  };
  const oldFrame: Diagram = {
    ...from,
    nodes: from.nodes.map((n) => {
      const tg = target(n);
      return { ...n, x: lerp(n.x, tg.x, tm), y: lerp(n.y, tg.y, tm) };
    }),
  };
  const newFrame: Diagram = {
    ...to,
    nodes: to.nodes.map((n) => {
      const o = oldIds.get(n.id);
      const sp = !o ? oldIds.get(result.spawnFrom[n.id]) : undefined;
      const start = o ?? sp ?? n;
      return { ...n, x: lerp(start.x, n.x, tm), y: lerp(start.y, n.y, tm) };
    }),
  };

  const nodes: DrawNode[] = [];
  for (const n of oldFrame.nodes)
    if (!newIds.has(n.id)) nodes.push({ node: n, opacity: fadeOut, scale: 1 - 0.3 * (1 - fadeOut), cls: 'hl', ctx: oldFrame });
  for (const n of newFrame.nodes) {
    const created = !oldIds.has(n.id);
    nodes.push({
      node: n,
      opacity: created ? fadeIn : 1,
      scale: created ? 0.7 + 0.3 * fadeIn : 1,
      cls: created ? 'new' : result.involved.nodes.includes(n.id) ? 'hl' : '',
      ctx: newFrame,
    });
  }
  const oldEdges = new Map(from.edges.map((e) => [e.id, e]));
  const same = (e: DEdge) => {
    const o = oldEdges.get(e.id);
    return o && o.from === e.from && o.to === e.to;
  };
  const keepIds = new Set(to.edges.filter(same).map((e) => e.id));
  const edges: DrawEdge[] = [];
  for (const e of from.edges)
    if (!keepIds.has(e.id)) edges.push({ key: `${e.id}@old`, edge: e, opacity: fadeOut, cls: 'hl', ctx: oldFrame });
  for (const e of to.edges) {
    const keep = keepIds.has(e.id);
    edges.push({ key: keep ? e.id : `${e.id}@new`, edge: e, opacity: keep ? 1 : fadeIn, cls: keep ? '' : 'new', ctx: newFrame });
  }
  return { nodes, edges, bounds: [from, to] };
}

/** Tidy phase at `e` ms: each part slides on its own, wires follow their ends. */
export function tidyFrame(mid: Diagram, plan: TidyPlan, e: number): Frame {
  const fin = new Map(plan.final.nodes.map((n) => [n.id, n]));
  const mv = new Map(plan.moves.map((m) => [m.id, m]));
  const started = new Set<string>();
  const cls: Record<string, Cls> = {};
  const nodes = mid.nodes.map((n) => {
    const m = mv.get(n.id);
    if (!m) return n;
    const k = ease(clamp((e - m.t0) / (m.t1 - m.t0)));
    if (e >= m.t0) started.add(n.id);
    if (k > 0 && k < 1) cls[n.id] = 'move';
    const f = fin.get(n.id);
    return { ...n, x: lerp(m.from.x, m.to.x, k), y: lerp(m.from.y, m.to.y, k), flip: k >= 1 ? f?.flip : n.flip };
  });
  // a hand-placed wire bend is dropped once one of its ends starts to move
  const edges = mid.edges.map((x) => {
    if (!x.bend || !(started.has(x.from) || started.has(x.to) || e > 0)) return x;
    const { bend: _b, ...rest } = x;
    return rest;
  });
  const cur: Diagram = { ...mid, nodes, edges };
  const fr = staticFrame(cur, { nodes: cls });
  fr.bounds = [mid, plan.final];
  return fr;
}
