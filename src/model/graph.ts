import { Rational, toText, ONE, parseExpr, toExpr } from './algebra';

export type Kind = 'input' | 'output' | 'block' | 'summer' | 'takeoff';

export interface DNode {
  id: string;
  kind: Kind;
  x: number;
  y: number;
  gain?: Rational; // blocks only
  flip?: boolean; // set by auto-layout: block drawn right-to-left (feedback path)
  label?: string; // inputs/outputs only: name shown instead of R / C (rule demos use R1, R2, C1, C2)
}

export interface DEdge {
  id: string;
  from: string;
  to: string;
  sign?: 1 | -1; // only on edges entering a summer
  /** user-placed channel: the wire's middle runs along x = v (vertical) or y = v (horizontal) */
  bend?: { axis: 'x' | 'y'; v: number };
}

export interface Diagram {
  nodes: DNode[];
  edges: DEdge[];
  seq: number; // id counter, keeps ids unique across all reduction steps
}

export interface Selection {
  nodes: string[];
  edges: string[];
}

export const emptySelection = (): Selection => ({ nodes: [], edges: [] });

export function cloneDiagram(d: Diagram): Diagram {
  return {
    seq: d.seq,
    nodes: d.nodes.map((n) => ({ ...n })),
    edges: d.edges.map((e) => ({ ...e })),
  };
}

export function emptyDiagram(): Diagram {
  return {
    seq: 2,
    nodes: [
      { id: 'R', kind: 'input', x: 80, y: 200 },
      { id: 'C', kind: 'output', x: 760, y: 200 },
    ],
    edges: [],
  };
}

export function node(d: Diagram, id: string): DNode {
  const n = d.nodes.find((x) => x.id === id);
  if (!n) throw new Error(`no node ${id}`);
  return n;
}

export function findNode(d: Diagram, id: string): DNode | undefined {
  return d.nodes.find((x) => x.id === id);
}

export function edge(d: Diagram, id: string): DEdge {
  const e = d.edges.find((x) => x.id === id);
  if (!e) throw new Error(`no edge ${id}`);
  return e;
}

export const inEdges = (d: Diagram, id: string) => d.edges.filter((e) => e.to === id);
export const outEdges = (d: Diagram, id: string) => d.edges.filter((e) => e.from === id);

export function newId(d: Diagram, prefix: string): string {
  d.seq += 1;
  return `${prefix}${d.seq}`;
}

export function addNode(d: Diagram, n: Omit<DNode, 'id'> & { id?: string }, prefix = 'n'): DNode {
  const nn: DNode = { ...n, id: n.id ?? newId(d, prefix) } as DNode;
  d.nodes.push(nn);
  return nn;
}

export function addEdge(d: Diagram, from: string, to: string, sign?: 1 | -1): DEdge {
  const e: DEdge = { id: newId(d, 'e'), from, to };
  if (node(d, to).kind === 'summer') e.sign = sign ?? 1;
  d.edges.push(e);
  return e;
}

export function removeEdge(d: Diagram, id: string) {
  d.edges = d.edges.filter((e) => e.id !== id);
}

export function removeNode(d: Diagram, id: string) {
  d.nodes = d.nodes.filter((n) => n.id !== id);
  d.edges = d.edges.filter((e) => e.from !== id && e.to !== id);
}

/** Re-point an edge's target, fixing the sign field for summers. */
export function retarget(d: Diagram, e: DEdge, to: string, sign?: 1 | -1) {
  e.to = to;
  if (node(d, to).kind === 'summer') e.sign = sign ?? e.sign ?? 1;
  else delete e.sign;
}

export function gainOf(n: DNode): Rational {
  return n.gain ?? ONE;
}

/** Name used in messages. */
export function describe(d: Diagram, id: string): string {
  const n = findNode(d, id);
  if (!n) return id;
  switch (n.kind) {
    case 'input':
      return 'input R';
    case 'output':
      return 'output C';
    case 'block':
      return `block ${toText(gainOf(n))}`;
    case 'summer':
      return 'an adder';
    case 'takeoff':
      return 'a take-off point';
  }
}

export const blocks = (d: Diagram) => d.nodes.filter((n) => n.kind === 'block');
export const summers = (d: Diagram) => d.nodes.filter((n) => n.kind === 'summer');
export const takeoffs = (d: Diagram) => d.nodes.filter((n) => n.kind === 'takeoff');

/** Is the diagram fully reduced: R → (one block) → C ? */
export function isReduced(d: Diagram): boolean {
  if (d.nodes.some((n) => n.kind === 'summer' || n.kind === 'takeoff')) return false;
  return blocks(d).length <= 1;
}

export function finalGain(d: Diagram): Rational | null {
  if (!isReduced(d)) return null;
  const b = blocks(d)[0];
  return b ? gainOf(b) : ONE;
}

/* ---------------- serialization (human readable JSON) ---------------- */

export interface SavedNode {
  id: string;
  kind: Kind;
  x: number;
  y: number;
  gain?: string;
}
export interface SavedDiagram {
  format: 'block-reduction/v1';
  name?: string;
  seq: number;
  nodes: SavedNode[];
  edges: DEdge[];
}

export function serialize(d: Diagram, name?: string): SavedDiagram {
  return {
    format: 'block-reduction/v1',
    name,
    seq: d.seq,
    nodes: d.nodes.map((n) => ({
      id: n.id,
      kind: n.kind,
      x: Math.round(n.x),
      y: Math.round(n.y),
      ...(n.kind === 'block' ? { gain: toExpr(gainOf(n)) } : {}),
    })),
    edges: d.edges.map((e) => ({ ...e })),
  };
}

export function deserialize(s: any): Diagram {
  if (!s || typeof s !== 'object' || !Array.isArray(s.nodes) || !Array.isArray(s.edges))
    throw new Error('Not a block diagram file');
  const nodes: DNode[] = s.nodes.map((n: any) => {
    if (typeof n.id !== 'string' || !['input', 'output', 'block', 'summer', 'takeoff'].includes(n.kind))
      throw new Error('Corrupt node in file');
    const out: DNode = { id: n.id, kind: n.kind, x: Number(n.x) || 0, y: Number(n.y) || 0 };
    if (n.kind === 'block') out.gain = parseExpr(String(n.gain ?? '1'));
    return out;
  });
  const ids = new Set(nodes.map((n) => n.id));
  const edges: DEdge[] = s.edges.map((e: any) => {
    if (!ids.has(e.from) || !ids.has(e.to)) throw new Error('Corrupt wire in file');
    const out: DEdge = { id: String(e.id), from: e.from, to: e.to };
    if (e.sign === -1 || e.sign === 1) out.sign = e.sign;
    if (e.bend && (e.bend.axis === 'x' || e.bend.axis === 'y') && Number.isFinite(Number(e.bend.v)))
      out.bend = { axis: e.bend.axis, v: Number(e.bend.v) };
    return out;
  });
  let seq = Number(s.seq) || 0;
  for (const x of [...nodes.map((n) => n.id), ...edges.map((e) => e.id)]) {
    const m = /(\d+)$/.exec(x);
    if (m) seq = Math.max(seq, parseInt(m[1], 10));
  }
  return { nodes, edges, seq };
}
