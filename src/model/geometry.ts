/** Node sizes, port positions and orthogonal wire routing (pure, no DOM). */
import { Tok, layoutOf } from './algebra';
import { Diagram, DNode, DEdge, gainOf, inEdges, outEdges, findNode } from './graph';

export const FONT = 17;
export const SUMMER_R = 15;

export function tokWidth(ts: Tok[]): number {
  let w = 0;
  for (const t of ts) {
    switch (t.k) {
      case 'sym':
        w += t.base.length * FONT * 0.62 + t.sub.length * FONT * 0.42 + t.sup.length * FONT * 0.42;
        break;
      case 'num':
        w += t.v.length * FONT * 0.56;
        break;
      case 'op':
        w += FONT * 0.95;
        break;
      default:
        w += FONT * 0.36;
    }
  }
  return w;
}

export function mathSize(n: DNode): { w: number; h: number; frac: boolean } {
  const L = layoutOf(gainOf(n));
  const nw = tokWidth(L.num) + (L.sign ? FONT * 0.7 : 0);
  if (!L.den) return { w: nw, h: FONT * 1.2, frac: false };
  const dw = tokWidth(L.den);
  return { w: Math.max(nw, dw) + (L.sign ? FONT * 0.8 : 0), h: FONT * 2.6, frac: true };
}

export function nodeSize(n: DNode): { w: number; h: number } {
  switch (n.kind) {
    case 'block': {
      const m = mathSize(n);
      return { w: Math.max(58, m.w + 26), h: m.frac ? Math.max(62, m.h + 16) : 44 };
    }
    case 'summer':
      return { w: SUMMER_R * 2, h: SUMMER_R * 2 };
    case 'takeoff':
      return { w: 8, h: 8 };
    case 'input':
    case 'output':
      return { w: 30, h: 30 };
  }
}

/** A block is drawn right-to-left when signal flows leftwards through it. */
export function isFlipped(d: Diagram, n: DNode): boolean {
  if (n.kind !== 'block') return false;
  if (n.flip !== undefined) return n.flip;
  const i = inEdges(d, n.id)[0];
  const o = outEdges(d, n.id)[0];
  const src = i && findNode(d, i.from);
  const dst = o && findNode(d, o.to);
  if (src && dst) {
    if (src.x > n.x + 4 && dst.x < n.x - 4) return true;
    if (Math.abs(src.x - n.x) <= 4) return dst.x < n.x - 4;
    if (Math.abs(dst.x - n.x) <= 4) return src.x > n.x + 4;
    return false;
  }
  if (src) return src.x > n.x + 4;
  if (dst) return dst.x < n.x - 4;
  return false;
}

export interface Pt {
  x: number;
  y: number;
}
export interface Port extends Pt {
  dx: number; // travel direction at the port (unit, axis aligned)
  dy: number;
}

/** Is there another node on the same row strictly between a and b? */
function rowBlocked(d: Diagram, a: DNode, b: DNode): boolean {
  if (Math.abs(a.y - b.y) > 6) return false;
  const lo = Math.min(a.x, b.x) + 6, hi = Math.max(a.x, b.x) - 6;
  return d.nodes.some((n) => n !== a && n !== b && Math.abs(n.y - a.y) < 6 && n.x > lo && n.x < hi);
}

/** Port where edge `e` leaves its source node. */
export function outPort(d: Diagram, e: DEdge): Port {
  const n = findNode(d, e.from)!;
  const t = findNode(d, e.to)!;
  const { w } = nodeSize(n);
  switch (n.kind) {
    case 'block': {
      const f = isFlipped(d, n);
      return { x: n.x + (f ? -w / 2 : w / 2), y: n.y, dx: f ? -1 : 1, dy: 0 };
    }
    case 'input':
      return { x: n.x + 12, y: n.y, dx: 1, dy: 0 };
    case 'summer': {
      return summerPort(n, summerSide(d, n, e), true);
    }
    case 'takeoff': {
      if (t.kind === 'summer') return takeoffExit(d, n, inPort(d, e), t).port;
      const dx = t.x - n.x;
      const dy = t.y - n.y;
      if (Math.abs(dy) > 12) return { x: n.x, y: n.y, dx: 0, dy: Math.sign(dy) };
      if (dx < 0) return { x: n.x, y: n.y, dx: 0, dy: 1 }; // go round underneath
      if (rowBlocked(d, n, t)) return { x: n.x, y: n.y, dx: 0, dy: -1 }; // hop over
      return { x: n.x, y: n.y, dx: 1, dy: 0 };
    }
    default:
      return { x: n.x, y: n.y, dx: 1, dy: 0 };
  }
}

type Dir = { dx: number; dy: number };
const SIDES: Dir[] = [
  { dx: -1, dy: 0 },
  { dx: 0, dy: -1 },
  { dx: 0, dy: 1 },
  { dx: 1, dy: 0 },
];

/** Boundary port of a summer on a given side, facing `toward` for travel. */
function summerPort(n: Pt, side: Dir, outward: boolean): Port {
  return { x: n.x + side.dx * SUMMER_R, y: n.y + side.dy * SUMMER_R, dx: outward ? side.dx : -side.dx, dy: outward ? side.dy : -side.dy };
}

/** Dominant axis direction from a to b. */
function dominant(a: Pt, b: Pt): Dir {
  const dx = b.x - a.x, dy = b.y - a.y;
  return Math.abs(dx) >= Math.abs(dy) ? { dx: dx >= 0 ? 1 : -1, dy: 0 } : { dx: 0, dy: dy >= 0 ? 1 : -1 };
}

function segHitsRect(a: Pt, b: Pt, x0: number, y0: number, x1: number, y1: number): boolean {
  const lx = Math.min(a.x, b.x), hx = Math.max(a.x, b.x), ly = Math.min(a.y, b.y), hy = Math.max(a.y, b.y);
  return hx > x0 && lx < x1 && hy > y0 && ly < y1;
}

/** How awkward a route is: bends, length, and running through parts. */
function routeCost(d: Diagram, pts: Pt[], ends: DNode[]): number {
  let c = (pts.length - 2) * 30;
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], b = pts[i + 1];
    c += (Math.abs(b.x - a.x) + Math.abs(b.y - a.y)) * 0.08;
    for (const m of d.nodes) {
      if (m.kind === 'takeoff') continue;
      const end = ends.includes(m);
      if (end && (m.kind === 'input' || m.kind === 'output')) continue;
      const { w, h } = nodeSize(m);
      // a wire may touch its own parts at the port, but not run back through them
      if (segHitsRect(a, b, m.x - w / 2 + 2, m.y - h / 2 + 2, m.x + w / 2 - 2, m.y + h / 2 - 2)) c += end ? 120 : 60;
    }
  }
  return c;
}

const DIRS: Dir[] = [
  { dx: 1, dy: 0 },
  { dx: -1, dy: 0 },
  { dx: 0, dy: 1 },
  { dx: 0, dy: -1 },
];

/**
 * Exit of take-off point t for a branch heading into port Q: whichever
 * direction gives the cleanest route, but never straight back along the wire
 * that feeds the take-off point.
 */
function takeoffExit(d: Diagram, t: DNode, Q: Port, target: DNode): { port: Port; cost: number } {
  const feed = inEdges(d, t.id)[0];
  const back = feed ? inPort(d, feed) : null;
  let best: { port: Port; cost: number } | null = null;
  for (const dir of DIRS) {
    if (back && dir.dx === -back.dx && dir.dy === -back.dy) continue;
    const P: Port = { x: t.x, y: t.y, ...dir };
    const toward = dir.dy === 0 && Math.sign(Q.x - t.x) === dir.dx;
    // habit: go straight toward the target, otherwise round underneath
    const habit = toward ? 0 : dir.dy === 1 ? 0.5 : 1;
    const cost = routeCost(d, route(P, Q), [t, target]) + habit;
    if (!best || cost < best.cost) best = { port: P, cost };
  }
  return best!;
}

/**
 * Choose a side of adder n for each of its wires (inputs and the output)
 * together, so the four sides are shared out sensibly: every wire is tried on
 * every side, and the cheapest combination wins, using each side at most once
 * while there are no more than four wires.
 */
function summerSides(d: Diagram, n: DNode): Map<string, Dir> {
  const wires: { e: DEdge; out: boolean }[] = [
    ...inEdges(d, n.id).map((e) => ({ e, out: false })),
    ...outEdges(d, n.id).map((e) => ({ e, out: true })),
  ];
  const cost = wires.map(({ e, out }) => {
    const other = findNode(d, out ? e.to : e.from)!;
    return SIDES.map((side, si) => {
      const mine = summerPort(n, side, out);
      // textbook habit as a tie-break: inputs from the left, output to the right
      const habit = out ? [2, 1, 1, 0][si] : [0, 1, 1, 2][si];
      // a take-off point leaves in whatever direction suits this side best
      if (!out && other.kind === 'takeoff') return takeoffExit(d, other, mine, n).cost + habit;
      let theirs: Port;
      if (other.kind === 'summer') {
        const dir = dominant(other, n);
        theirs = summerPort(other, dir, !out);
      } else theirs = out ? inPort(d, e) : outPort(d, e);
      const pts = out ? route(mine, theirs) : route(theirs, mine);
      return routeCost(d, pts, [other, n]) + habit;
    });
  });
  const k = wires.length;
  const res = new Map<string, Dir>();
  if (!k) return res;
  if (k > 6) {
    wires.forEach((w, i) => res.set(w.e.id, SIDES[cost[i].indexOf(Math.min(...cost[i]))]));
    return res;
  }
  let best = Infinity, bestA: number[] = [];
  const a: number[] = [];
  const use = [0, 0, 0, 0];
  const go = (i: number, acc: number) => {
    if (acc >= best) return;
    if (i === k) {
      best = acc;
      bestA = [...a];
      return;
    }
    for (let s = 0; s < 4; s++) {
      // sharing a side is allowed only when there are too many wires; the output never shares
      const clash = use[s] ? (k <= 4 || wires[i].out || a.some((x, j) => x === s && wires[j].out) ? 1000 : 25 * use[s]) : 0;
      a.push(s);
      use[s]++;
      go(i + 1, acc + cost[i][s] + clash);
      use[s]--;
      a.pop();
    }
  };
  go(0, 0);
  wires.forEach((w, i) => res.set(w.e.id, SIDES[bestA[i]]));
  return res;
}

function summerSide(d: Diagram, n: DNode, e: DEdge): Dir {
  return summerSides(d, n).get(e.id) ?? { dx: -1, dy: 0 };
}

/** Port where edge `e` enters its target node; dx/dy is the travel direction. */
export function inPort(d: Diagram, e: DEdge): Port {
  const n = findNode(d, e.to)!;
  const s = findNode(d, e.from)!;
  const { w } = nodeSize(n);
  switch (n.kind) {
    case 'block': {
      const f = isFlipped(d, n);
      return { x: n.x + (f ? w / 2 : -w / 2), y: n.y, dx: f ? -1 : 1, dy: 0 };
    }
    case 'output':
      return { x: n.x - 12, y: n.y, dx: 1, dy: 0 };
    case 'summer': {
      const sides = summerSides(d, n);
      const side = sides.get(e.id) ?? { dx: -1, dy: 0 };
      // spread inputs that share a side so their wires stay distinguishable
      const same = inEdges(d, n.id).filter((x) => {
        const sd = sides.get(x.id)!;
        return sd.dx === side.dx && sd.dy === side.dy;
      });
      let off = 0;
      if (same.length > 1) {
        const key = (x: DEdge) => {
          const src = findNode(d, x.from)!;
          return side.dy !== 0 ? -side.dy * src.y : -side.dx * src.x;
        };
        same.sort((a, b) => key(b) - key(a));
        const k = same.findIndex((x) => x.id === e.id);
        off = (k - (same.length - 1) / 2) * 8;
      }
      const along = Math.sqrt(Math.max(0, SUMMER_R * SUMMER_R - off * off));
      const px = side.dy !== 0 ? n.x + off : n.x + side.dx * along;
      const py = side.dy !== 0 ? n.y + side.dy * along : n.y + off;
      return { x: px, y: py, dx: -side.dx, dy: -side.dy };
    }
    case 'takeoff': {
      const dx = n.x - s.x;
      const dy = n.y - s.y;
      if (Math.abs(dy) > 12 && Math.abs(dx) < 12) return { x: n.x, y: n.y, dx: 0, dy: Math.sign(dy) };
      return { x: n.x, y: n.y, dx: dx >= 0 ? 1 : -1, dy: 0 };
    }
    default:
      return { x: n.x, y: n.y, dx: 1, dy: 0 };
  }
}

const STUB = 22;

function clean(pts: Pt[]): Pt[] {
  const out: Pt[] = [];
  for (const p of pts) {
    const q = out[out.length - 1];
    if (q && Math.abs(q.x - p.x) < 0.5 && Math.abs(q.y - p.y) < 0.5) continue;
    out.push(p);
  }
  // drop collinear middle points
  for (let i = out.length - 2; i >= 1; i--) {
    const a = out[i - 1], b = out[i], c = out[i + 1];
    if ((Math.abs(a.x - b.x) < 0.5 && Math.abs(b.x - c.x) < 0.5) || (Math.abs(a.y - b.y) < 0.5 && Math.abs(b.y - c.y) < 0.5))
      out.splice(i, 1);
  }
  return out;
}

export function route(P: Port, Q: Port): Pt[] {
  const sgn = (v: number) => (v > 0.5 ? 1 : v < -0.5 ? -1 : 0);
  const hP = P.dy === 0, hQ = Q.dy === 0;
  // straight
  if (hP && hQ && P.dx === Q.dx && Math.abs(P.y - Q.y) < 0.5 && sgn(Q.x - P.x) === P.dx) return [P, Q];
  if (!hP && !hQ && P.dy === Q.dy && Math.abs(P.x - Q.x) < 0.5 && sgn(Q.y - P.y) === P.dy) return [P, Q];
  // L shapes
  if (hP && !hQ && sgn(Q.x - P.x) === P.dx && sgn(Q.y - P.y) === Q.dy) return clean([P, { x: Q.x, y: P.y }, Q]);
  if (!hP && hQ && sgn(Q.y - P.y) === P.dy && sgn(Q.x - P.x) === Q.dx) return clean([P, { x: P.x, y: Q.y }, Q]);
  // Z shapes
  if (hP && hQ && P.dx === Q.dx && (Q.x - P.x) * P.dx > 2 * 8) {
    const mx = (P.x + Q.x) / 2;
    return clean([P, { x: mx, y: P.y }, { x: mx, y: Q.y }, Q]);
  }
  if (!hP && !hQ && P.dy === Q.dy && (Q.y - P.y) * P.dy > 2 * 8) {
    const my = (P.y + Q.y) / 2;
    return clean([P, { x: P.x, y: my }, { x: Q.x, y: my }, Q]);
  }
  // general: stubs then connect
  const s1 = { x: P.x + P.dx * STUB, y: P.y + P.dy * STUB };
  const s2 = { x: Q.x - Q.dx * STUB, y: Q.y - Q.dy * STUB };
  if (!hP && !hQ && P.dy === -Q.dy) {
    const my = P.dy > 0 ? Math.max(s1.y, s2.y) : Math.min(s1.y, s2.y);
    return clean([P, s1, { x: s1.x, y: my }, { x: s2.x, y: my }, s2, Q]);
  }
  if (hP && hQ && P.dx === -Q.dx) {
    const mx = P.dx > 0 ? Math.max(s1.x, s2.x) : Math.min(s1.x, s2.x);
    return clean([P, s1, { x: mx, y: s1.y }, { x: mx, y: s2.y }, s2, Q]);
  }
  if (hP) return clean([P, s1, { x: s1.x, y: s2.y }, s2, Q]);
  return clean([P, s1, { x: s2.x, y: s1.y }, s2, Q]);
}

export function edgePath(d: Diagram, e: DEdge): Pt[] {
  const P = outPort(d, e), Q = inPort(d, e);
  return e.bend ? routeVia(P, Q, e.bend) : route(P, Q);
}

/** Orthogonal route whose middle runs along a user-chosen channel. */
export function routeVia(P: Port, Q: Port, bend: { axis: 'x' | 'y'; v: number }): Pt[] {
  const s1 = { x: P.x + P.dx * STUB, y: P.y + P.dy * STUB };
  const s2 = { x: Q.x - Q.dx * STUB, y: Q.y - Q.dy * STUB };
  const v = bend.v;
  if (bend.axis === 'x') {
    // leave the port, go across to the channel, run along it, come back to the port
    const pre = P.dy === 0 ? [P, { x: v, y: P.y }] : [P, s1, { x: v, y: s1.y }];
    const post = Q.dy === 0 ? [{ x: v, y: Q.y }, Q] : [{ x: v, y: s2.y }, s2, Q];
    return clean([...pre, ...post]);
  }
  const pre = P.dy !== 0 ? [P, { x: P.x, y: v }] : [P, s1, { x: s1.x, y: v }];
  const post = Q.dy !== 0 ? [{ x: Q.x, y: v }, Q] : [{ x: s2.x, y: v }, s2, Q];
  return clean([...pre, ...post]);
}

export function pathD(pts: Pt[]): string {
  return pts.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
}

export function bbox(d: Diagram, pad = 40) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const n of d.nodes) {
    const { w, h } = nodeSize(n);
    x0 = Math.min(x0, n.x - w / 2);
    x1 = Math.max(x1, n.x + w / 2);
    y0 = Math.min(y0, n.y - h / 2);
    y1 = Math.max(y1, n.y + h / 2);
  }
  for (const e of d.edges) {
    try {
      for (const p of edgePath(d, e)) {
        x0 = Math.min(x0, p.x);
        x1 = Math.max(x1, p.x);
        y0 = Math.min(y0, p.y);
        y1 = Math.max(y1, p.y);
      }
    } catch {
      /* ignore */
    }
  }
  if (!isFinite(x0)) return { x: 0, y: 0, w: 800, h: 400 };
  return { x: x0 - pad, y: y0 - pad, w: x1 - x0 + 2 * pad, h: y1 - y0 + 2 * pad };
}

/** Closest point of an edge's drawn route to p, with the segment's orientation. */
export function nearestOnEdge(d: Diagram, e: DEdge, p: Pt): { dist: number; pt: Pt; axis: 'x' | 'y' } {
  let best = { dist: Infinity, pt: p, axis: 'y' as 'x' | 'y' };
  let pts: Pt[];
  try {
    pts = edgePath(d, e);
  } catch {
    return best;
  }
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], b = pts[i + 1];
    const dx = b.x - a.x, dy = b.y - a.y;
    const L = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L));
    const q = { x: a.x + t * dx, y: a.y + t * dy };
    const dist = Math.hypot(q.x - p.x, q.y - p.y);
    if (dist < best.dist) best = { dist, pt: q, axis: Math.abs(dx) < Math.abs(dy) ? 'x' : 'y' };
  }
  return best;
}

/** Middle of the longest segment of an edge's route — a natural spot to insert a part. */
export function midOfEdge(d: Diagram, e: DEdge): Pt {
  let pts: Pt[];
  try {
    pts = edgePath(d, e);
  } catch {
    const a = findNode(d, e.from)!, b = findNode(d, e.to)!;
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  }
  let bi = 0, bl = -1;
  for (let i = 0; i + 1 < pts.length; i++) {
    const l = Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y);
    if (l > bl) {
      bl = l;
      bi = i;
    }
  }
  const a = pts[bi], b = pts[Math.min(bi + 1, pts.length - 1)];
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}
