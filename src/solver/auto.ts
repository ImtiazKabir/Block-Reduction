/**
 * Automatic reduction following the algorithm taught in class:
 *   1. series   2. parallel   3. feedback loops
 *   4. if stuck, shift a take-off point   5. or shift / rearrange an adder
 *   6. repeat until a single block remains.
 * When shifting is needed, a breadth-first search finds the shortest
 * sequence of shifts that unlocks a series / parallel / feedback step.
 */
import { Diagram, Selection, isReduced, blocks } from '../model/graph';
import { RULES, applyRule, ruleById } from '../rules';
import { StepResult, Rule } from '../rules/types';

export interface Move {
  rule: Rule;
  sel: Selection;
}

const REDUCE_ORDER = [2, 3, 1]; // series, parallel, feedback
const SHIFT_ORDER = [4, 5, 6, 7, 9, 10, 8]; // take-off shifts first, then adders

function firstReduction(d: Diagram): { move: Move; result: StepResult } | null {
  for (const id of REDUCE_ORDER) {
    const rule = ruleById(id);
    for (const sel of rule.candidates(d)) {
      const out = applyRule(rule, d, sel);
      if (out.ok) return { move: { rule, sel }, result: out.result };
    }
  }
  return null;
}

function size(d: Diagram) {
  return blocks(d).length * 3 + d.nodes.length;
}

/** structural complexity: adders + take-off points */
function junctions(d: Diagram) {
  return d.nodes.filter((n) => n.kind === 'summer' || n.kind === 'takeoff').length;
}

/** apply series / parallel / feedback greedily until none applies */
function closure(d: Diagram): Diagram {
  let cur = d;
  for (let i = 0; i < 40; i++) {
    const r = firstReduction(cur);
    if (!r) break;
    cur = r.result.diagram;
  }
  return cur;
}

/** The next move the class algorithm would make, or null if reduced/stuck. */
export function nextMove(d: Diagram, maxDepth = 3): Move | null {
  if (isReduced(d)) return null;
  const red = firstReduction(d);
  if (red) return red.move;

  // Rules 4/5 of the algorithm: shift take-off points / adders. Search for the
  // shortest sequence of shifts after which reductions remove at least one junction.
  const j0 = junctions(d);
  type St = { d: Diagram; first: Move | null };
  let frontier: St[] = [{ d, first: null }];
  const seen = new Set<string>();
  for (let depth = 1; depth <= maxDepth; depth++) {
    const next: St[] = [];
    let best: { first: Move; score: number } | null = null;
    for (const st of frontier) {
      for (const id of SHIFT_ORDER) {
        const rule = ruleById(id);
        for (const sel of rule.candidates(st.d)) {
          const out = applyRule(rule, st.d, sel);
          if (!out.ok) continue;
          const first = st.first ?? { rule, sel };
          const after = closure(out.result.diagram);
          if (isReduced(after) || junctions(after) < j0) {
            const score = (isReduced(after) ? 0 : junctions(after) * 1000) + size(after) * 10 + SHIFT_ORDER.indexOf(first.rule.id);
            if (!best || score < best.score) best = { first, score };
          } else if (depth < maxDepth && next.length < 3000) {
            const key = signature(out.result.diagram);
            if (!seen.has(key)) {
              seen.add(key);
              next.push({ d: out.result.diagram, first });
            }
          }
        }
      }
    }
    if (best) return best.first;
    frontier = next;
  }
  return null;
}

function signature(d: Diagram): string {
  return d.nodes.map((n) => n.kind[0]).sort().join('') + '|' + d.edges.length + '|' + blocks(d).map((b) => JSON.stringify(b.gain)).sort().join(',');
}

export interface Solution {
  steps: { move: Move; result: StepResult }[];
  final: Diagram;
  solved: boolean;
}

export function solve(d: Diagram, maxSteps = 60): Solution {
  const steps: Solution['steps'] = [];
  let cur = d;
  for (let i = 0; i < maxSteps && !isReduced(cur); i++) {
    const m = nextMove(cur);
    if (!m) break;
    const out = applyRule(m.rule, cur, m.sel);
    if (!out.ok) break;
    steps.push({ move: m, result: out.result });
    cur = out.result.diagram;
  }
  return { steps, final: cur, solved: isReduced(cur) };
}

export { RULES };
