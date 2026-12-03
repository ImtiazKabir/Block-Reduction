import { sym, toText } from '../model/algebra';
import { Diagram, DNode, cloneDiagram, node, inEdges, outEdges, addEdge, addNode, removeNode, removeEdge, findNode } from '../model/graph';
import { edgePath, Pt } from '../model/geometry';

export const snap = (v: number) => Math.round(v / 10) * 10;

export function nextName(d: Diagram, letter = 'G'): string {
  const used = new Set(d.nodes.filter((n) => n.kind === 'block').map((n) => toText(n.gain!)));
  for (let i = 1; ; i++) if (!used.has(`${letter}${i}`)) return `${letter}${i}`;
}

export function addPart(d0: Diagram, kind: 'block' | 'summer' | 'takeoff', at: Pt): { d: Diagram; id: string } {
  const d = cloneDiagram(d0);
  const p = { x: snap(at.x), y: snap(at.y) };
  // avoid stacking on an existing node
  while (d.nodes.some((n) => Math.abs(n.x - p.x) < 30 && Math.abs(n.y - p.y) < 30)) {
    p.x += 30;
    p.y += 20;
  }
  const n = addNode(d, { kind, x: p.x, y: p.y, ...(kind === 'block' ? { gain: sym(nextName(d)) } : {}) }, kind === 'block' ? 'b' : kind === 'summer' ? 's' : 't');
  return { d, id: n.id };
}

/** Connect `from` → `to`, inserting a take-off point when `from` already has an output. */
export function connect(d0: Diagram, from: string, to: string): { d: Diagram } | { error: string } {
  if (from === to) return { error: 'A wire cannot start and end at the same element.' };
  const a = node(d0, from), b = node(d0, to);
  if (b.kind === 'input') return { error: 'The input R cannot receive a wire.' };
  if (a.kind === 'output') return { error: 'The output C cannot send a wire. Drag from the element that feeds C.' };
  if ((b.kind === 'block' || b.kind === 'takeoff' || b.kind === 'output') && inEdges(d0, to).length)
    return { error: `That ${b.kind === 'output' ? 'output' : b.kind === 'block' ? 'block' : 'take-off point'} already has an input. Delete the old wire first.` };
  if (d0.edges.some((e) => e.from === from && e.to === to)) return { error: 'These elements are already connected.' };
  const d = cloneDiagram(d0);
  let src = from;
  const existing = outEdges(d, from);
  if (a.kind !== 'takeoff' && existing.length) {
    // branch: insert a take-off point on the existing wire, near the source
    const e = existing[0];
    let p: Pt = { x: a.x + 40, y: a.y };
    try {
      const pts = edgePath(d, e);
      const q = pts[1] ?? pts[0];
      p = { x: (pts[0].x + q.x) / 2, y: (pts[0].y + q.y) / 2 };
    } catch {
      /* use default */
    }
    const t = addNode(d, { kind: 'takeoff', x: snap(p.x), y: snap(p.y) }, 't');
    e.from = t.id;
    addEdge(d, from, t.id);
    src = t.id;
  }
  const s = node(d, src);
  let sign: 1 | -1 = 1;
  if (b.kind === 'summer') sign = s.x < b.x - 20 && Math.abs(s.y - b.y) < 25 ? 1 : -1;
  addEdge(d, src, to, sign);
  return { d };
}

/** Split an edge with a new take-off point at p; returns its id. */
export function splitEdge(d0: Diagram, edgeId: string, p: Pt): { d: Diagram; id: string } {
  const d = cloneDiagram(d0);
  const e = d.edges.find((x) => x.id === edgeId)!;
  // snap point onto the drawn path
  let best = p, bd = Infinity;
  try {
    const pts = edgePath(d, e);
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = pts[i], b = pts[i + 1];
      const dx = b.x - a.x, dy = b.y - a.y;
      const L = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L));
      const q = { x: a.x + t * dx, y: a.y + t * dy };
      const dd = (q.x - p.x) ** 2 + (q.y - p.y) ** 2;
      if (dd < bd) {
        bd = dd;
        best = q;
      }
    }
  } catch {
    /* keep p */
  }
  const t = addNode(d, { kind: 'takeoff', x: best.x, y: best.y }, 't');
  const sign = e.sign;
  const to = e.to;
  e.to = t.id;
  delete e.sign;
  const ne = addEdge(d, t.id, to, sign);
  if (sign) ne.sign = sign;
  return { d, id: t.id };
}

export function deleteItems(d0: Diagram, nodes: string[], edges: string[]): Diagram {
  const d = cloneDiagram(d0);
  for (const id of edges) removeEdge(d, id);
  for (const id of nodes) {
    const n = findNode(d, id);
    if (n && n.kind !== 'input' && n.kind !== 'output') removeNode(d, id);
  }
  return d;
}

export function moveNode(d0: Diagram, id: string, p: Pt): Diagram {
  const d = cloneDiagram(d0);
  const n = d.nodes.find((x) => x.id === id) as DNode;
  n.x = snap(p.x);
  n.y = snap(p.y);
  for (const m of d.nodes) delete m.flip; // orientation follows the drawing again
  return d;
}
