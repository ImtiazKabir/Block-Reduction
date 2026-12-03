/** Builds interpolated frames between two diagrams for step animations. */
import { Diagram, DNode, DEdge, Selection } from '../model/graph';
import { StepResult } from '../rules/types';

export type Cls = '' | 'hl' | 'new' | 'sel' | 'hint';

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

export interface Anim {
  from: Diagram;
  to: Diagram;
  result: StepResult;
  ruleId: number;
  start: number;
  hl: number; // ms
  morph: number;
  settle: number;
}

export const animTotal = (a: Anim) => a.hl + a.morph + a.settle;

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

export function animPhase(a: Anim, now: number): { phase: 'hl' | 'morph' | 'settle' | 'done'; t: number } {
  const e = now - a.start;
  if (e < a.hl) return { phase: 'hl', t: e / a.hl };
  if (e < a.hl + a.morph) return { phase: 'morph', t: (e - a.hl) / a.morph };
  if (e < animTotal(a)) return { phase: 'settle', t: (e - a.hl - a.morph) / a.settle };
  return { phase: 'done', t: 1 };
}

export function frameAt(a: Anim, now: number): Frame {
  const { phase, t } = animPhase(a, now);
  const { from, to, result } = a;
  if (phase === 'hl') return staticFrame(from, selStyles(result.involved, 'hl'));
  if (phase === 'settle' || phase === 'done')
    return staticFrame(to, phase === 'settle' ? { nodes: Object.fromEntries(result.created.map((id) => [id, 'new' as Cls])) } : {});

  const oldIds = new Map(from.nodes.map((n) => [n.id, n]));
  const newIds = new Map(to.nodes.map((n) => [n.id, n]));
  const tm = ease(seg(t, 0.12, 0.88));
  const fadeOut = 1 - ease(seg(t, 0, 0.5));
  const fadeIn = ease(seg(t, 0.5, 1));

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
