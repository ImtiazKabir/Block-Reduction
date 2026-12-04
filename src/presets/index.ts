import { parseExpr } from '../model/algebra';
import { Diagram, DNode, DEdge, deserialize } from '../model/graph';
import problem1 from './files/problem1.json';
import problem2 from './files/problem2.json';
import problem3 from './files/problem3.json';
import problem4 from './files/problem4.json';
import { layout } from '../model/layout';

/** Tiny builder: presets are described by topology only; positions come from auto-layout. */
export class B {
  nodes: DNode[] = [];
  edges: DEdge[] = [];
  seq = 0;
  R = this.add('input', undefined, 'R');
  C = this.add('output', undefined, 'C');
  add(kind: DNode['kind'], gain?: string, id?: string): string {
    const nid = id ?? `${kind === 'block' ? 'b' : kind === 'summer' ? 's' : 't'}${++this.seq}`;
    this.nodes.push({ id: nid, kind, x: 0, y: 0, ...(gain ? { gain: parseExpr(gain) } : {}) });
    return nid;
  }
  g = (name: string) => this.add('block', name);
  s = () => this.add('summer');
  t = () => this.add('takeoff');
  /** chain of nodes; a "-" string before an adder id makes that wire negative */
  w(...ids: string[]) {
    let neg = false;
    let prev: string | null = null;
    for (const id of ids) {
      if (id === '-' || id === '+') {
        neg = id === '-';
        continue;
      }
      if (prev) {
        const e: DEdge = { id: `e${++this.seq}`, from: prev, to: id };
        if (this.nodes.find((n) => n.id === id)!.kind === 'summer') e.sign = neg ? -1 : 1;
        this.edges.push(e);
      }
      neg = false;
      prev = id;
    }
    return this;
  }
  /** an extra labelled input (rule demos only) */
  input(label: string): string {
    const id = this.add('input', undefined, label);
    this.nodes.find((n) => n.id === id)!.label = label;
    return id;
  }
  /** an extra labelled output (rule demos only) */
  output(label: string): string {
    const id = this.add('output', undefined, label);
    this.nodes.find((n) => n.id === id)!.label = label;
    return id;
  }
  /** rename the default R / C terminals */
  labels(r?: string, c?: string) {
    if (r) this.nodes.find((n) => n.id === this.R)!.label = r;
    if (c) this.nodes.find((n) => n.id === this.C)!.label = c;
    return this;
  }
  /** id of the wire from → to */
  edge(from: string, to: string): string {
    return this.edges.find((e) => e.from === from && e.to === to)!.id;
  }
  done(): Diagram {
    return layout({ nodes: this.nodes, edges: this.edges, seq: this.seq });
  }
}

export interface Preset {
  key: string;
  name: string;
  level: 'Basic' | 'Intermediate' | 'Advanced';
  note: string;
  build: () => Diagram;
}

export const PRESETS: Preset[] = [
  {
    key: 'simple-neg',
    name: 'Simple negative feedback',
    level: 'Basic',
    note: 'The canonical closed loop: C/R = G/(1 + GH).',
    build() {
      const b = new B();
      const s = b.s(), g = b.g('G'), t = b.t(), h = b.g('H');
      b.w(b.R, s, g, t, b.C).w(t, h, '-', s);
      return b.done();
    },
  },
  {
    key: 'simple-pos',
    name: 'Positive feedback',
    level: 'Basic',
    note: 'With a + sign on the feedback the loop becomes G/(1 − GH).',
    build() {
      const b = new B();
      const s = b.s(), g = b.g('G'), t = b.t(), h = b.g('H');
      b.w(b.R, s, g, t, b.C).w(t, h, '+', s);
      return b.done();
    },
  },
  {
    key: 'unity',
    name: 'Unity feedback',
    level: 'Basic',
    note: 'The feedback path is a plain wire (H = 1).',
    build() {
      const b = new B();
      const s = b.s(), g1 = b.g('G1'), g2 = b.g('G2'), t = b.t();
      b.w(b.R, s, g1, g2, t, b.C).w(t, '-', s);
      return b.done();
    },
  },
  {
    key: 'series-parallel',
    name: 'Series and parallel',
    level: 'Basic',
    note: 'Combine the parallel pair, then multiply along the cascade.',
    build() {
      const b = new B();
      const g1 = b.g('G1'), t = b.t(), g2 = b.g('G2'), g3 = b.g('G3'), s = b.s(), g4 = b.g('G4');
      b.w(b.R, g1, t, g2, s, g4, b.C).w(t, g3, '+', s);
      return b.done();
    },
  },
  {
    key: 'cascaded-loops',
    name: 'Two cascaded loops',
    level: 'Intermediate',
    note: 'Two independent loops in series.',
    build() {
      const b = new B();
      const s1 = b.s(), g1 = b.g('G1'), t1 = b.t(), s2 = b.s(), g2 = b.g('G2'), t2 = b.t();
      const h1 = b.g('H1'), h2 = b.g('H2');
      b.w(b.R, s1, g1, t1, s2, g2, t2, b.C).w(t1, h1, '-', s1).w(t2, h2, '-', s2);
      return b.done();
    },
  },
  {
    key: 'nested',
    name: 'Nested (minor + major) loops',
    level: 'Intermediate',
    note: 'Reduce the inner loop first, then the outer loop.',
    build() {
      const b = new B();
      const s1 = b.s(), g1 = b.g('G1'), s2 = b.s(), g2 = b.g('G2'), t1 = b.t(), g3 = b.g('G3'), t2 = b.t();
      const h1 = b.g('H1'), h2 = b.g('H2');
      b.w(b.R, s1, g1, s2, g2, t1, g3, t2, b.C).w(t1, h1, '-', s2).w(t2, h2, '-', s1);
      return b.done();
    },
  },
  {
    key: 'minor-unity',
    name: 'Minor loop inside unity feedback',
    level: 'Intermediate',
    note: 'Adders back to back: reduce the inner loop, then the unity loop.',
    build() {
      const b = new B();
      const s1 = b.s(), s2 = b.s(), g1 = b.g('G1'), t1 = b.t(), g2 = b.g('G2'), t2 = b.t(), h = b.g('H');
      b.w(b.R, s1, s2, g1, t1, g2, t2, b.C).w(t1, h, '-', s2).w(t2, '-', s1);
      return b.done();
    },
  },
  {
    key: 'feedforward',
    name: 'Loop with a feed-forward path',
    level: 'Intermediate',
    note: 'Close the loop, then the result is in parallel with the feed-forward block.',
    build() {
      const b = new B();
      const t0 = b.t(), s1 = b.s(), g1 = b.g('G1'), t1 = b.t(), s2 = b.s(), g2 = b.g('G2'), h = b.g('H');
      b.w(b.R, t0, s1, g1, t1, s2, b.C).w(t1, h, '-', s1).w(t0, g2, '+', s2);
      return b.done();
    },
  },
  {
    key: 'three-input',
    name: 'Three-input adder',
    level: 'Intermediate',
    note: 'One adder collects two feedback signals.',
    build() {
      const b = new B();
      const s = b.s(), g1 = b.g('G1'), t1 = b.t(), g2 = b.g('G2'), t2 = b.t(), h1 = b.g('H1'), h2 = b.g('H2');
      b.w(b.R, s, g1, t1, g2, t2, b.C).w(t1, h1, '-', s).w(t2, h2, '-', s);
      return b.done();
    },
  },
  {
    key: 'overlap-takeoff',
    name: 'Overlapping loops (shift a take-off point)',
    level: 'Advanced',
    note: 'The loops interlock; shift a take-off point (Rule 4/5) to separate them.',
    build() {
      const b = new B();
      const s1 = b.s(), g1 = b.g('G1'), s2 = b.s(), g2 = b.g('G2'), t1 = b.t(), g3 = b.g('G3'), t2 = b.t();
      const h1 = b.g('H1'), h2 = b.g('H2');
      b.w(b.R, s1, g1, s2, g2, t1, g3, t2, b.C).w(t1, h1, '-', s1).w(t2, h2, '-', s2);
      return b.done();
    },
  },
  {
    key: 'overlap-adder',
    name: 'Feed-forward into a loop (shift an adder)',
    level: 'Advanced',
    note: 'The feed-forward adder sits inside the outer loop; shift it and rearrange adders.',
    build() {
      const b = new B();
      const t0 = b.t(), s1 = b.s(), g1 = b.g('G1'), s2 = b.s(), g2 = b.g('G2'), t1 = b.t(), g3 = b.g('G3');
      const s3 = b.s(), t2 = b.t(), h1 = b.g('H1'), h2 = b.g('H2'), g4 = b.g('G4');
      b.w(b.R, t0, s1, g1, s2, g2, t1, g3, s3, t2, b.C)
        .w(t1, h1, '-', s2)
        .w(t2, h2, '-', s1)
        .w(t0, g4, '+', s3);
      return b.done();
    },
  },
  {
    key: 'three-loops',
    name: 'Three loops (exam style)',
    level: 'Advanced',
    note: 'Positive inner loop, a middle loop and an outer loop.',
    build() {
      const b = new B();
      const s1 = b.s(), g1 = b.g('G1'), s2 = b.s(), g2 = b.g('G2'), s3 = b.s(), g3 = b.g('G3'), t1 = b.t();
      const g4 = b.g('G4'), t2 = b.t(), h1 = b.g('H1'), h2 = b.g('H2'), h3 = b.g('H3');
      b.w(b.R, s1, g1, s2, g2, s3, g3, t1, g4, t2, b.C)
        .w(t1, h1, '+', s3)
        .w(t1, h2, '-', s2)
        .w(t2, h3, '-', s1);
      return b.done();
    },
  },
  {
    key: 'interlocked',
    name: 'Three interlocked loops',
    level: 'Advanced',
    note: 'Two overlapping loops plus a unity loop around the last block.',
    build() {
      const b = new B();
      const s1 = b.s(), g1 = b.g('G1'), s2 = b.s(), g2 = b.g('G2'), t2 = b.t(), s3 = b.s(), g3 = b.g('G3'), t3 = b.t();
      const h1 = b.g('H1'), h2 = b.g('H2');
      b.w(b.R, s1, g1, s2, g2, t2, s3, g3, t3, b.C)
        .w(t2, h1, '-', s1)
        .w(t3, h2, '-', s2)
        .w(t3, '-', s3);
      return b.done();
    },
  },
  // hand-drawn problems, kept with their own layout
  {
    key: 'problem-1',
    name: 'Feed-forward with three loops',
    level: 'Advanced',
    note: 'A feed-forward block G4, two feedback loops H1 and H2, and a unity loop from C back to the input.',
    build: () => deserialize(problem1),
  },
  {
    key: 'problem-2',
    name: 'Two feedbacks joined at an adder',
    level: 'Advanced',
    note: 'H1 and H3 are summed in the feedback path before reaching the first adder.',
    build: () => deserialize(problem2),
  },
  {
    key: 'problem-3',
    name: 'Feedback adders in a chain (G1–G5)',
    level: 'Advanced',
    note: 'Three feedback paths H2, H3 and H4 combine through two adders; H1 is positive feedback.',
    build: () => deserialize(problem3),
  },
  {
    key: 'problem-4',
    name: 'Feedback adder network (G1–G5)',
    level: 'Advanced',
    note: 'Same C/R as the previous problem, drawn with a different arrangement of feedback adders.',
    build: () => deserialize(problem4),
  },
];
