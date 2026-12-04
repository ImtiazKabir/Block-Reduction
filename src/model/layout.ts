/**
 * Structural analysis + automatic textbook-style layout.
 *  - forward path R → C on the main row
 *  - feed-forward branches above
 *  - feedback paths below, drawn right-to-left
 */
import { Diagram, DNode, cloneDiagram, outEdges, inEdges } from './graph';
import { nodeSize } from './geometry';

export interface Analysis {
  backEdges: Set<string>;
  forward: Set<string>; // nodes that reach C without using a back edge
  main: Set<string>; // nodes on the main forward path
  col: Map<string, number>;
}

export function analyze(d: Diagram, hint?: Diagram): Analysis {
  // Student diagrams have one R and one C; rule demos may have extra labelled
  // inputs/outputs (R2, C2 …). The first of each is the main one.
  const Rs = d.nodes.filter((n) => n.kind === 'input');
  const Cs = d.nodes.filter((n) => n.kind === 'output');
  const R = Rs[0];
  const C = Cs[0];
  const backEdges = new Set<string>();
  const forward = new Set<string>();
  const main = new Set<string>();
  const col = new Map<string, number>();
  if (!R || !C) return { backEdges, forward, main, col };

  // DFS for back edges
  const state = new Map<string, number>(); // 1 = on stack, 2 = done
  const dfs = (id: string) => {
    state.set(id, 1);
    for (const e of outEdges(d, id)) {
      const s = state.get(e.to);
      if (s === 1) backEdges.add(e.id);
      else if (!s) dfs(e.to);
    }
    state.set(id, 2);
  };
  for (const r of Rs) dfs(r.id);
  for (const n of d.nodes) if (!state.get(n.id)) dfs(n.id);

  const dag = d.edges.filter((e) => !backEdges.has(e.id));
  // forward set: reverse reachability from C over DAG edges
  const stack = Cs.map((c) => c.id);
  while (stack.length) {
    const x = stack.pop()!;
    if (forward.has(x)) continue;
    forward.add(x);
    for (const e of dag) if (e.to === x) stack.push(e.from);
  }
  // Continuity with the previous step: nodes that were drawn on a feedback row
  // stay feedback nodes, together with new take-off points they feed. (After
  // shifting a take-off point across an adder, a feedback block can also feed
  // a forward branch, which would otherwise pull it onto the main line.)
  const wasMain = new Set<string>();
  if (hint) {
    const hR = hint.nodes.find((n) => n.kind === 'input');
    const prev = new Map(hint.nodes.map((n) => [n.id, n]));
    if (hR) for (const n of hint.nodes) if (Math.abs(n.y - hR.y) < 5) wasMain.add(n.id);
    if (hR) {
      const fb = new Set<string>();
      for (const n of d.nodes) {
        const h = prev.get(n.id);
        if (h && h.y > hR.y + 5 && n.kind !== 'input' && n.kind !== 'output') fb.add(n.id);
      }
      for (let grew = true; grew; ) {
        grew = false;
        for (const n of d.nodes) {
          if (fb.has(n.id) || prev.has(n.id) || n.kind !== 'takeoff') continue;
          const i = inEdges(d, n.id)[0];
          if (i && fb.has(i.from)) {
            fb.add(n.id);
            grew = true;
          }
        }
      }
      if ([...fb].some((id) => forward.has(id))) {
        const cand = new Set([...forward].filter((id) => !fb.has(id)));
        const seen = new Set<string>([R.id]);
        const st = [R.id];
        while (st.length) {
          const x = st.pop()!;
          for (const e of dag) if (e.from === x && cand.has(e.to) && !seen.has(e.to)) {
            seen.add(e.to);
            st.push(e.to);
          }
        }
        if (seen.has(C.id)) {
          forward.clear();
          cand.forEach((id) => forward.add(id));
        }
      }
    }
  }
  // longest-path columns over forward nodes
  const fEdges = dag.filter((e) => forward.has(e.from) && forward.has(e.to));
  const indeg = new Map<string, number>();
  for (const id of forward) indeg.set(id, 0);
  for (const e of fEdges) indeg.set(e.to, (indeg.get(e.to) ?? 0) + 1);
  const q = [...forward].filter((id) => indeg.get(id) === 0);
  for (const id of forward) col.set(id, 0);
  while (q.length) {
    const x = q.shift()!;
    for (const e of fEdges)
      if (e.from === x) {
        col.set(e.to, Math.max(col.get(e.to)!, col.get(x)! + 1));
        indeg.set(e.to, indeg.get(e.to)! - 1);
        if (indeg.get(e.to) === 0) q.push(e.to);
      }
  }
  // main path: the R → C path through the most adders (textbook convention keeps
  // summing points on the main line), then the longest one.
  const order = [...forward].sort((a, b) => col.get(a)! - col.get(b)!);
  const score = new Map<string, number>();
  const best = new Map<string, string>();
  for (const id of order) {
    const w = (byKind(d, id) === 'summer' ? 100 : 1) + (wasMain.has(id) ? 150 : 0);
    let s = byKind(d, id) === 'input' ? (id === R.id ? 1 : 0) : -Infinity;
    for (const e of fEdges)
      if (e.to === id && score.has(e.from)) {
        const v = score.get(e.from)! + w;
        const b = best.get(id);
        if (v > s || (v === s && b !== undefined && col.get(e.from)! > col.get(b)!)) {
          s = v;
          best.set(id, e.from);
        }
      }
    if (s > -Infinity) score.set(id, s);
  }
  let cur: string | undefined = C.id;
  for (let guard = 0; guard < 500 && cur; guard++) {
    main.add(cur);
    if (byKind(d, cur) === 'input') break;
    cur = best.get(cur);
  }
  // extra inputs sit just before the element they feed, not at the far left
  for (const r of Rs) {
    if (main.has(r.id) || !forward.has(r.id)) continue;
    const succ = outEdges(d, r.id).map((e) => col.get(e.to)).filter((c): c is number => c !== undefined);
    if (succ.length) col.set(r.id, Math.max(0, Math.min(...succ) - 1));
  }
  return { backEdges, forward, main, col };
}

const byKind = (d: Diagram, id: string) => d.nodes.find((n) => n.id === id)?.kind;

function components(d: Diagram, ids: Set<string>): string[][] {
  const seen = new Set<string>();
  const out: string[][] = [];
  for (const id of ids) {
    if (seen.has(id)) continue;
    const comp: string[] = [];
    const st = [id];
    while (st.length) {
      const x = st.pop()!;
      if (seen.has(x)) continue;
      seen.add(x);
      comp.push(x);
      for (const e of d.edges) {
        if (e.from === x && ids.has(e.to)) st.push(e.to);
        if (e.to === x && ids.has(e.from)) st.push(e.from);
      }
    }
    out.push(comp);
  }
  return out;
}

const GAP = 54;

/** Lay out `src`; `hint` (the previous step's diagram) keeps feedback paths below the main line. */
export function layout(src: Diagram, hint?: Diagram): Diagram {
  const d = cloneDiagram(src);
  const A = analyze(d, hint);
  const byId = new Map(d.nodes.map((n) => [n.id, n]));
  const size = new Map(d.nodes.map((n) => [n.id, nodeSize(n)]));
  if (A.forward.size === 0) return d;

  const ncol = Math.max(...A.col.values()) + 1;
  const colW = new Array(ncol).fill(0);
  for (const [id, c] of A.col) colW[c] = Math.max(colW[c], size.get(id)!.w);
  const gap = new Array(ncol).fill(GAP); // gap[c] = space before column c

  // feedback components (nodes not in forward set)
  const fbIds = new Set(d.nodes.filter((n) => !A.forward.has(n.id)).map((n) => n.id));
  const fbComps = components(d, fbIds).map((ids) => {
    const set = new Set(ids);
    const srcCols: number[] = [];
    const dstCols: number[] = [];
    for (const e of d.edges) {
      if (set.has(e.to) && A.forward.has(e.from)) srcCols.push(A.col.get(e.from)!);
      if (set.has(e.from) && A.forward.has(e.to)) dstCols.push(A.col.get(e.to)!);
    }
    // depth levels from the entry nodes
    const depth = new Map<string, number>();
    const entries = ids.filter((id) => inEdges(d, id).some((e) => !set.has(e.from)));
    const q = (entries.length ? entries : [ids[0]]).map((id) => [id, 0] as [string, number]);
    while (q.length) {
      const [x, k] = q.shift()!;
      if (depth.has(x) && depth.get(x)! >= k) continue;
      if (k > ids.length) continue;
      depth.set(x, k);
      for (const e of outEdges(d, x)) if (set.has(e.to)) q.push([e.to, k + 1]);
    }
    for (const id of ids) if (!depth.has(id)) depth.set(id, 0);
    const levels = Math.max(...depth.values()) + 1;
    const cr = srcCols.length ? Math.max(...srcCols) : 0;
    const cl = dstCols.length ? Math.min(...dstCols) : 0;
    return { ids, depth, levels, cl: Math.min(cl, cr), cr: Math.max(cl, cr), reversed: cl > cr };
  });

  // widen columns so feedback blocks fit between their endpoints
  const colX = () => {
    const xs: number[] = [];
    let x = 0;
    for (let c = 0; c < ncol; c++) {
      x += c === 0 ? 0 : colW[c - 1] / 2 + gap[c] + colW[c] / 2;
      xs.push(x);
    }
    return xs;
  };
  for (let iter = 0; iter < 4; iter++) {
    const xs = colX();
    let changed = false;
    for (const fc of fbComps) {
      const levelW = new Array(fc.levels).fill(0);
      for (const id of fc.ids) levelW[fc.depth.get(id)!] = Math.max(levelW[fc.depth.get(id)!], size.get(id)!.w);
      const need = levelW.reduce((a, b) => a + b, 0) + GAP * 0.6 * (fc.levels + 1);
      const have = xs[fc.cr] - xs[fc.cl];
      if (have + 1 < need) {
        const ngaps = Math.max(1, fc.cr - fc.cl);
        const add = (need - have) / ngaps;
        if (fc.cr === fc.cl) {
          gap[Math.min(fc.cl + 1, ncol - 1)] += add / 2;
          if (fc.cl > 0) gap[fc.cl] += add / 2;
        } else for (let c = fc.cl + 1; c <= fc.cr; c++) gap[c] += add;
        changed = true;
      }
    }
    if (!changed) break;
  }
  const xs = colX();

  // rows: main row 0, feed-forward rows negative, feedback rows positive
  const rowOf = new Map<string, number>();
  const xOf = new Map<string, number>();
  for (const id of A.forward) xOf.set(id, xs[A.col.get(id)!]);
  for (const id of A.main) rowOf.set(id, 0);

  type Iv = [number, number];
  const assign = (rows: Iv[][], iv: Iv, height: number): number => {
    for (let r = 0; ; r++) {
      let ok = true;
      for (let k = 0; k < height; k++) {
        const row = (rows[r + k] ??= []);
        if (row.some(([a, b]) => !(iv[1] < a || iv[0] > b))) ok = false;
      }
      if (ok) {
        for (let k = 0; k < height; k++) rows[r + k].push(iv);
        return r;
      }
    }
  };

  // feed-forward (off-main forward nodes)
  const ffIds = new Set([...A.forward].filter((id) => !A.main.has(id)));
  const ffComps = components(d, ffIds)
    .map((ids) => {
      const cols = ids.map((id) => A.col.get(id)!);
      return { ids, lo: Math.min(...cols), hi: Math.max(...cols) };
    })
    .sort((a, b) => a.hi - a.lo - (b.hi - b.lo));
  const upRows: Iv[][] = [];
  for (const fc of ffComps) {
    // nodes in the same column inside one component get stacked
    const perCol = new Map<number, string[]>();
    for (const id of fc.ids) {
      const c = A.col.get(id)!;
      perCol.set(c, [...(perCol.get(c) ?? []), id]);
    }
    const h = Math.max(...[...perCol.values()].map((v) => v.length));
    const r = assign(upRows, [fc.lo - 0.4, fc.hi + 0.4], h);
    for (const ids of perCol.values()) ids.forEach((id, k) => rowOf.set(id, -(r + 1 + k)));
  }

  // feedback
  const downRows: Iv[][] = [];
  const sortedFb = [...fbComps].sort((a, b) => a.cr - a.cl - (b.cr - b.cl));
  for (const fc of sortedFb) {
    const perLevel = new Map<number, string[]>();
    for (const id of fc.ids) {
      const k = fc.depth.get(id)!;
      perLevel.set(k, [...(perLevel.get(k) ?? []), id]);
    }
    const h = Math.max(...[...perLevel.values()].map((v) => v.length));
    const r = assign(downRows, [fc.cl + 0.05, fc.cr - 0.05], h);
    const xl = xs[fc.cl], xr = xs[fc.cr];
    const levelW = new Array(fc.levels).fill(0);
    for (const id of fc.ids) levelW[fc.depth.get(id)!] = Math.max(levelW[fc.depth.get(id)!], size.get(id)!.w);
    const total = levelW.reduce((a, b) => a + b, 0);
    const spare = (xr - xl - total) / (fc.levels + 1);
    // signal flows right → left: level 0 is right-most
    let x = xr;
    for (let k = 0; k < fc.levels; k++) {
      x -= spare + levelW[k] / 2;
      for (const [j, id] of (perLevel.get(k) ?? []).entries()) {
        xOf.set(id, fc.reversed ? xl + (xr - x) : x);
        rowOf.set(id, r + 1 + j);
      }
      x -= levelW[k] / 2;
    }
  }

  // row heights → y
  const rows = new Map<number, number>();
  for (const [id, r] of rowOf) rows.set(r, Math.max(rows.get(r) ?? 0, size.get(id)!.h));
  const yOfRow = new Map<number, number>([[0, 0]]);
  const rmax = Math.max(0, ...rows.keys()), rmin = Math.min(0, ...rows.keys());
  for (let r = 1; r <= rmax; r++)
    yOfRow.set(r, yOfRow.get(r - 1)! + (rows.get(r - 1) ?? 30) / 2 + 42 + (rows.get(r) ?? 30) / 2);
  for (let r = -1; r >= rmin; r--)
    yOfRow.set(r, yOfRow.get(r + 1)! - (rows.get(r + 1) ?? 30) / 2 - 42 - (rows.get(r) ?? 30) / 2);

  for (const e of d.edges) delete e.bend;
  for (const n of d.nodes) {
    n.x = xOf.get(n.id) ?? n.x;
    n.y = yOfRow.get(rowOf.get(n.id) ?? 0) ?? 0;
    if (n.kind === 'block') n.flip = !A.forward.has(n.id);
  }
  // normalise to a margin
  let minX = Infinity, minY = Infinity;
  for (const n of d.nodes) {
    const s = size.get(n.id)!;
    minX = Math.min(minX, n.x - s.w / 2);
    minY = Math.min(minY, n.y - s.h / 2);
  }
  for (const n of d.nodes as DNode[]) {
    n.x = Math.round(n.x - minX + 60);
    n.y = Math.round(n.y - minY + 70);
  }
  void byId;
  return d;
}

/**
 * Textbook layout that stays where the diagram already is: the result is
 * shifted so input R keeps its position (nothing jumps across the canvas).
 */
export function tidy(src: Diagram, hint?: Diagram): Diagram {
  const d = layout(src, hint);
  const r0 = src.nodes.find((n) => n.kind === 'input');
  const r1 = d.nodes.find((n) => n.kind === 'input');
  if (r0 && r1) {
    const dx = Math.round(r0.x - r1.x), dy = Math.round(r0.y - r1.y);
    for (const n of d.nodes) {
      n.x += dx;
      n.y += dy;
    }
  }
  return d;
}
