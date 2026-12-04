import { Diagram, Selection } from '../model/graph';
import { Rule, Outcome } from './types';
import { cleanup } from './helpers';
import { seriesRule, parallelRule, feedbackRule } from './reduce';
import {
  takeoffBeforeBlock,
  takeoffAfterBlock,
  takeoffBeforeAdder,
  takeoffAfterAdder,
  rearrangeAdders,
  adderBeforeBlock,
  adderAfterBlock,
} from './shift';

export const RULES: Rule[] = [
  feedbackRule,
  seriesRule,
  parallelRule,
  takeoffBeforeBlock,
  takeoffAfterBlock,
  takeoffBeforeAdder,
  takeoffAfterAdder,
  rearrangeAdders,
  adderBeforeBlock,
  adderAfterBlock,
];

export const ruleById = (id: number) => RULES.find((r) => r.id === id)!;

/** Apply a rule and run the signal-preserving tidy-ups. */
export function applyRule(rule: Rule, d: Diagram, sel: Selection): Outcome {
  let out: Outcome;
  try {
    out = rule.run(d, sel);
  } catch (e: any) {
    return { ok: false, reason: `Rule ${rule.id} cannot be applied here (${e.message}).` };
  }
  if (!out.ok) return out;
  const r = out.result;
  r.notes = [...r.notes, ...cleanup(r.diagram, r)];
  // a wire whose ends changed no longer fits the user's manual bend
  const before = new Map(d.edges.map((e) => [e.id, e]));
  for (const e of r.diagram.edges) {
    const o = before.get(e.id);
    if (e.bend && (!o || o.from !== e.from || o.to !== e.to)) delete e.bend;
  }
  return out;
}

export type { Rule, Outcome };
