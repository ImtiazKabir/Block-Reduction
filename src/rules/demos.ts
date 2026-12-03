/**
 * A minimal textbook example for every rule: the smallest diagram on which
 * the rule applies, plus the selection a student would click.
 */
import { Diagram, Selection } from '../model/graph';
import { B } from '../presets';

export interface Demo {
  diagram: Diagram;
  sel: Selection;
  /** hand placement of the result (when auto-layout can't draw the textbook figure) */
  arrange?: (after: Diagram) => Diagram;
}

type Pos = Record<string, [number, number]>;

/** Set positions by id; `pick` resolves roles of nodes created by the rule. */
function place(d: Diagram, pos: Pos, pick: Record<string, (d: Diagram) => string | undefined> = {}): Diagram {
  const out = { ...d, nodes: d.nodes.map((n) => ({ ...n })) };
  const ids: Record<string, string> = {};
  for (const [role, f] of Object.entries(pick)) {
    const id = f(out);
    if (id) ids[role] = id;
  }
  for (const n of out.nodes) {
    const p = pos[n.id] ?? Object.entries(ids).filter(([, id]) => id === n.id).map(([role]) => pos[role])[0];
    if (p) {
      n.x = p[0];
      n.y = p[1];
      delete n.flip;
    }
  }
  return out;
}

const newOf = (kind: 'summer' | 'takeoff', known: string) => (d: Diagram) => d.nodes.find((n) => n.kind === kind && n.id !== known)?.id;

const sel = (nodes: string[], edges: string[] = []): Selection => ({ nodes, edges });

const DEMOS: Record<number, () => Demo> = {
  // 1 — closed loop
  1: () => {
    const b = new B();
    const s = b.s(), g = b.g('G'), t = b.t(), h = b.g('H');
    b.w(b.R, s, g, t, b.C).w(t, h, '-', s);
    return { diagram: b.done(), sel: sel([g, h]) };
  },
  // 2 — series
  2: () => {
    const b = new B();
    const g1 = b.g('G1'), g2 = b.g('G2');
    b.w(b.R, g1, g2, b.C);
    return { diagram: b.done(), sel: sel([g1, g2]) };
  },
  // 3 — parallel
  3: () => {
    const b = new B();
    const t = b.t(), g1 = b.g('G1'), g2 = b.g('G2'), s = b.s();
    b.w(b.R, t, g1, s, b.C).w(t, g2, '+', s);
    return { diagram: b.done(), sel: sel([g1, g2]) };
  },
  // 4 — take-off point moved before a block: the branch gains G
  4: () => {
    const b = new B().labels(undefined, 'C1');
    const g = b.g('G'), t = b.t(), c2 = b.output('C2');
    b.w(b.R, g, t, b.C).w(t, c2);
    return { diagram: b.done(), sel: sel([t, g], [b.edge(t, b.C)]) };
  },
  // 5 — take-off point moved after a block: the branch gains 1/G
  5: () => {
    const b = new B().labels(undefined, 'C1');
    const t = b.t(), g = b.g('G'), c2 = b.output('C2');
    b.w(b.R, t, g, b.C).w(t, c2);
    return { diagram: b.done(), sel: sel([t, g]) };
  },
  // 6 — take-off point moved before an adder: the branch re-adds the other input
  6: () => {
    const b = new B().labels('R1', 'C1');
    const s = b.s(), t = b.t(), r2 = b.input('R2'), c2 = b.output('C2');
    b.w(b.R, s, t, b.C).w(r2, '+', s).w(t, c2);
    const diagram = place(b.done(), { R: [60, 100], [s]: [160, 100], [t]: [300, 100], C: [430, 100], [r2]: [80, 170], [c2]: [430, 240] });
    return {
      diagram,
      sel: sel([t, s], [b.edge(b.R, s), b.edge(t, b.C)]),
      arrange: (a) =>
        place(
          a,
          { R: [60, 100], [t]: [160, 100], [s]: [300, 100], C: [430, 100], [r2]: [210, 170], P: [300, 170], S2: [300, 240], [c2]: [430, 240] },
          { P: newOf('takeoff', t), S2: newOf('summer', s) },
        ),
    };
  },
  // 7 — take-off point moved after an adder: the branch subtracts the other input
  7: () => {
    const b = new B().labels('R1', 'C1');
    const t = b.t(), s = b.s(), r2 = b.input('R2'), c2 = b.output('C2');
    b.w(b.R, t, s, b.C).w(r2, '+', s).w(t, c2);
    const diagram = place(b.done(), { R: [60, 100], [t]: [160, 100], [s]: [300, 100], C: [430, 100], [r2]: [210, 170], [c2]: [430, 240] });
    return {
      diagram,
      sel: sel([t, s]),
      arrange: (a) =>
        place(
          a,
          { R: [60, 100], [s]: [160, 100], [t]: [300, 100], C: [430, 100], [r2]: [80, 170], P: [160, 170], S2: [300, 240], [c2]: [430, 240] },
          { P: newOf('takeoff', t), S2: newOf('summer', s) },
        ),
    };
  },
  // 8 — two adjacent adders merged into one
  8: () => {
    const b = new B().labels('R1');
    const s1 = b.s(), s2 = b.s(), r2 = b.input('R2'), r3 = b.input('R3');
    b.w(b.R, s1, s2, b.C).w(r2, '+', s1).w(r3, '-', s2);
    const at = { R: [60, 120], C: [430, 120], [r2]: [100, 50], [r3]: [230, 190] } as Pos;
    return {
      diagram: place(b.done(), { ...at, [s1]: [170, 120], [s2]: [310, 120] }),
      sel: sel([s1, s2]),
      arrange: (a) => place(a, { ...at, [s2]: [310, 120] }),
    };
  },
  // 9 — adder moved before a block: the other input gains 1/G
  9: () => {
    const b = new B().labels('R1');
    const g = b.g('G'), s = b.s(), r2 = b.input('R2');
    b.w(b.R, g, s, b.C).w(r2, '+', s);
    return { diagram: b.done(), sel: sel([s, g]) };
  },
  // 10 — adder moved after a block: the other input gains G
  10: () => {
    const b = new B().labels('R1');
    const s = b.s(), g = b.g('G'), r2 = b.input('R2');
    b.w(b.R, s, g, b.C).w(r2, '+', s);
    return { diagram: b.done(), sel: sel([s, g], [b.edge(b.R, s)]) };
  },
};

export function demoFor(ruleId: number): Demo {
  return DEMOS[ruleId]();
}
