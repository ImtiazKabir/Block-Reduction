import { describe, it, expect } from 'vitest';
import { RULES, applyRule } from '../src/rules';
import { demoFor } from '../src/rules/demos';
import { transferFunction } from '../src/model/solve';
import { validate } from '../src/model/validate';
import { equals, toText } from '../src/model/algebra';

describe('rule demos', () => {
  for (const r of RULES) {
    it(`rule ${r.id} demo applies and keeps C/R`, () => {
      const { diagram, sel } = demoFor(r.id);
      expect(validate(diagram)).toEqual([]);
      const out = applyRule(r, diagram, sel);
      expect(out.ok, !out.ok ? out.reason : '').toBe(true);
      if (!out.ok) return;
      expect(equals(transferFunction(diagram), transferFunction(out.result.diagram))).toBe(true);
      console.log(`rule ${r.id}: ${toText(transferFunction(diagram))} | created ${out.result.created.length} | ${out.result.explanation.slice(0, 90)}`);
    });
  }
});
