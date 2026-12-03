import { describe, it, expect } from 'vitest';
import { PRESETS } from '../src/presets';
import { RULES, applyRule, ruleById } from '../src/rules';
import { transferFunction } from '../src/model/solve';
import { validate } from '../src/model/validate';
import { equals, toText } from '../src/model/algebra';
import { Diagram } from '../src/model/graph';
import { solve } from '../src/solver/auto';
import { layout } from '../src/model/layout';

function checkInvariants(d: Diagram) {
  expect(validate(d)).toEqual([]);
}

describe('every rule preserves C/R on every preset (random walks)', () => {
  for (const p of PRESETS) {
    it(p.name, () => {
      const d0 = p.build();
      checkInvariants(d0);
      const tf = transferFunction(d0);
      let seed = 7;
      const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
      for (let walk = 0; walk < 6; walk++) {
        let d = d0;
        for (let step = 0; step < 8; step++) {
          const moves = RULES.flatMap((r) => r.candidates(d).map((sel) => ({ r, sel })));
          if (!moves.length) break;
          // exhaustively check all moves at this state
          for (const m of moves) {
            const out = applyRule(m.r, d, m.sel);
            if (!out.ok) {
              // a refusal is fine, but it must be a deliberate message, not a crash
              expect(out.reason, `rule ${m.r.id} crashed`).not.toMatch(/cannot be applied here \(/);
              continue;
            }
            checkInvariants(out.result.diagram);
            const tf2 = transferFunction(out.result.diagram);
            expect(equals(tf, tf2), `rule ${m.r.id} changed TF: ${toText(tf)} vs ${toText(tf2)}`).toBe(true);
          }
          const m = moves[Math.floor(rnd() * moves.length)];
          const out = applyRule(m.r, d, m.sel);
          if (out.ok) d = layout(out.result.diagram, d);
        }
      }
    });
  }
});

describe('auto-solver reduces every preset to one block', () => {
  for (const p of PRESETS) {
    it(p.name, () => {
      const d0 = p.build();
      const tf = transferFunction(d0);
      const sol = solve(d0);
      expect(sol.solved, `stuck after ${sol.steps.length} steps`).toBe(true);
      const b = sol.final.nodes.find((n) => n.kind === 'block')!;
      expect(equals(b.gain!, tf)).toBe(true);
      console.log(`${p.name}: ${sol.steps.length} steps [${sol.steps.map((s) => s.move.rule.id).join(',')}] → ${toText(b.gain!)}`);
    });
  }
});

describe('descriptive refusals', () => {
  it('series refuses non-adjacent blocks', () => {
    const d = PRESETS.find((p) => p.key === 'simple-neg')!.build();
    const g = d.nodes.find((n) => n.kind === 'block' && toText(n.gain!) === 'G')!;
    const h = d.nodes.find((n) => n.kind === 'block' && toText(n.gain!) === 'H')!;
    const out = applyRule(ruleById(2), d, { nodes: [g.id, h.id], edges: [] });
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.reason).toMatch(/not in series/);
    const fb = applyRule(ruleById(1), d, { nodes: [g.id, h.id], edges: [] });
    expect(fb.ok).toBe(true);
  });
});
