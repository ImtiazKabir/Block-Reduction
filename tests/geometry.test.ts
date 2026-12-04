import { describe, it, expect } from 'vitest';
import { PRESETS } from '../src/presets';
import { solve } from '../src/solver/auto';
import { layout } from '../src/model/layout';
import { Diagram, inEdges, outEdges } from '../src/model/graph';
import { inPort, outPort } from '../src/model/geometry';
import { sym } from '../src/model/algebra';

/** Side of the adder a wire uses, from the port position. */
function sideAt(d: Diagram, id: string, p: { x: number; y: number }): string {
  const n = d.nodes.find((x) => x.id === id)!;
  const dx = p.x - n.x, dy = p.y - n.y;
  return Math.abs(dx) >= Math.abs(dy) ? (dx < 0 ? 'L' : 'R') : dy < 0 ? 'T' : 'B';
}

function checkAdders(d: Diagram) {
  for (const n of d.nodes.filter((x) => x.kind === 'summer')) {
    const ins = inEdges(d, n.id), outs = outEdges(d, n.id);
    if (ins.length + outs.length > 4) continue;
    const sides = [...ins.map((e) => sideAt(d, n.id, inPort(d, e))), ...outs.map((e) => sideAt(d, n.id, outPort(d, e)))];
    expect(new Set(sides).size, `adder ${n.id} sides ${sides.join(',')}`).toBe(sides.length);
  }
}

describe('adder wires use separate sides', () => {
  for (const p of PRESETS) {
    it(p.name, () => {
      const d0 = p.build();
      checkAdders(d0);
      for (const s of solve(d0).steps) checkAdders(layout(s.result.diagram));
    });
  }

  it('output moves off a side that inputs need', () => {
    // R on the left, one input from the right, one from above; C is below
    const d: Diagram = {
      seq: 10,
      nodes: [
        { id: 'R', kind: 'input', x: 0, y: 0 },
        { id: 's', kind: 'summer', x: 200, y: 0 },
        { id: 'a', kind: 'block', x: 400, y: 0, gain: sym('G') },
        { id: 'b', kind: 'block', x: 200, y: -150, gain: sym('G') },
        { id: 'C', kind: 'output', x: 300, y: 200 },
      ],
      edges: [
        { id: 'e1', from: 'R', to: 's', sign: 1 },
        { id: 'e2', from: 'a', to: 's', sign: -1 },
        { id: 'e3', from: 'b', to: 's', sign: 1 },
        { id: 'e4', from: 's', to: 'C' },
      ],
    };
    const side = (eid: string, isOut = false) => {
      const e = d.edges.find((x) => x.id === eid)!;
      return sideAt(d, 's', isOut ? outPort(d, e) : inPort(d, e));
    };
    expect([side('e1'), side('e2'), side('e3'), side('e4', true)]).toEqual(['L', 'R', 'T', 'B']);
  });

  for (const [label, fx, fy] of [['fed from the right', 600, 0], ['fed from above', 400, -150]] as const) {
    it(`a take-off point to the right enters the right slot (${label})`, () => {
      const d: Diagram = {
        seq: 10,
        nodes: [
          { id: 'R', kind: 'input', x: 0, y: 0 },
          { id: 's', kind: 'summer', x: 200, y: 0 },
          { id: 'g', kind: 'block', x: 200, y: 150, gain: sym('G') },
          { id: 'C', kind: 'output', x: 400, y: 250 },
          { id: 'f', kind: 'block', x: fx, y: fy, gain: sym('H') },
          { id: 't', kind: 'takeoff', x: 400, y: 0 },
          { id: 'x', kind: 'output', x: 400, y: 120 },
        ],
        edges: [
          { id: 'e1', from: 'R', to: 's', sign: 1 },
          { id: 'e2', from: 'f', to: 't' },
          { id: 'e3', from: 't', to: 's', sign: -1 },
          { id: 'e4', from: 't', to: 'x' },
          { id: 'e5', from: 's', to: 'g' },
          { id: 'e6', from: 'g', to: 'C' },
        ],
      };
      const e3 = d.edges.find((e) => e.id === 'e3')!;
      expect(sideAt(d, 's', inPort(d, e3))).toBe('R');
      expect(outPort(d, e3).dx).toBe(-1);
    });
  }
});
