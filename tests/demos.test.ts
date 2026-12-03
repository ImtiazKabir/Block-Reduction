import { describe, it, expect } from 'vitest';
import { RULES, applyRule } from '../src/rules';
import { demoFor } from '../src/rules/demos';
import { transferFunction } from '../src/model/solve';
import { validate } from '../src/model/validate';
import { equals, ZERO } from '../src/model/algebra';

describe('rule demos', () => {
  for (const r of RULES) {
    it(`rule ${r.id} demo applies and keeps C/R`, () => {
      const { diagram, sel } = demoFor(r.id);
      const out = applyRule(r, diagram, sel);
      expect(out.ok, !out.ok ? out.reason : '').toBe(true);
      if (!out.ok) return;
      const io = diagram.nodes.filter((n) => n.kind === 'input' || n.kind === 'output').length;
      if (io === 2) {
        // single-input / single-output demos must be complete, valid systems
        expect(validate(diagram)).toEqual([]);
        expect(equals(transferFunction(diagram), transferFunction(out.result.diagram))).toBe(true);
      } else {
        // multi-terminal demos: every output keeps the same gain from every input
        for (const R of diagram.nodes.filter((n) => n.kind === 'input'))
          for (const C of diagram.nodes.filter((n) => n.kind === 'output')) {
            // superposition: other inputs become zero sources, other outputs are dropped
            const tf = (d: typeof diagram) => {
              const nodes = d.nodes
                .filter((n) => n.kind !== 'output' || n.id === C.id)
                .map((n) => (n.kind === 'input' && n.id !== R.id ? { ...n, kind: 'block' as const, gain: ZERO } : n));
              const edges = d.edges.filter((e) => nodes.some((n) => n.id === e.to));
              for (const n of d.nodes) if (n.kind === 'input' && n.id !== R.id) edges.push({ id: `z${n.id}`, from: R.id, to: n.id });
              return transferFunction({ ...d, nodes: [nodes.find((n) => n.id === R.id)!, ...nodes.filter((n) => n.id !== R.id)], edges });
            };
            expect(equals(tf(diagram), tf(out.result.diagram)), `rule ${r.id}: ${R.id}->${C.id}`).toBe(true);
          }
      }
      console.log(`rule ${r.id}: ${diagram.nodes.length} nodes -> ${out.result.diagram.nodes.length} | ${out.result.explanation.slice(0, 80)}`);
    });
  }
});
