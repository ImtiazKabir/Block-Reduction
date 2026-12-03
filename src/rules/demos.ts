/**
 * A minimal textbook example for every rule: the smallest diagram on which
 * the rule applies, plus the selection a student would click.
 */
import { Diagram, Selection } from '../model/graph';
import { B } from '../presets';

export interface Demo {
  diagram: Diagram;
  sel: Selection;
}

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
  // 4 — take-off point moved before a block: the feedback branch gains G
  4: () => {
    const b = new B();
    const s = b.s(), g = b.g('G'), t = b.t(), h = b.g('H');
    b.w(b.R, s, g, t, b.C).w(t, h, '-', s);
    return { diagram: b.done(), sel: sel([t, g], [b.edge(t, b.C)]) };
  },
  // 5 — take-off point moved after a block: the feedback branch gains 1/G
  5: () => {
    const b = new B();
    const s = b.s(), t = b.t(), g = b.g('G'), h = b.g('H');
    b.w(b.R, s, t, g, b.C).w(t, h, '-', s);
    return { diagram: b.done(), sel: sel([t, g]) };
  },
  // 6 — take-off point moved before an adder: the branch re-adds the other input
  6: () => {
    const b = new B();
    const s = b.s(), t = b.t(), g = b.g('G'), t2 = b.t(), s2 = b.s(), h = b.g('H'), k = b.g('K');
    b.w(b.R, s, t, g, t2, s2, b.C).w(t2, h, '-', s).w(t, k, '+', s2);
    return { diagram: b.done(), sel: sel([t, s]) };
  },
  // 7 — take-off point moved after an adder: the branch subtracts the other input
  7: () => {
    const b = new B();
    const t = b.t(), s = b.s(), g = b.g('G'), t2 = b.t(), h = b.g('H'), k = b.g('K'), s2 = b.s();
    b.w(b.R, t, s, g, t2, s2, b.C).w(t2, h, '-', s).w(t, k, '+', s2);
    return { diagram: b.done(), sel: sel([t, s]) };
  },
  // 8 — two adjacent adders merged
  8: () => {
    const b = new B();
    const s1 = b.s(), s2 = b.s(), g = b.g('G'), t = b.t(), h1 = b.g('H1'), h2 = b.g('H2');
    b.w(b.R, s1, s2, g, t, b.C).w(t, h1, '-', s1).w(t, h2, '-', s2);
    return { diagram: b.done(), sel: sel([s1, s2]) };
  },
  // 9 — adder moved before a block: the other input gains 1/G
  9: () => {
    const b = new B();
    const g = b.g('G'), s = b.s(), t = b.t(), h = b.g('H');
    b.w(b.R, g, s, t, b.C).w(t, h, '-', s);
    return { diagram: b.done(), sel: sel([s, g]) };
  },
  // 10 — adder moved after a block: the other input gains G
  10: () => {
    const b = new B();
    const s = b.s(), g = b.g('G'), t = b.t(), h = b.g('H');
    b.w(b.R, s, g, t, b.C).w(t, h, '-', s);
    return { diagram: b.done(), sel: sel([s, g], [b.edge(b.R, s)]) };
  },
};

export function demoFor(ruleId: number): Demo {
  return DEMOS[ruleId]();
}
