import { Diagram, Selection } from '../model/graph';

export interface StepResult {
  diagram: Diagram;
  involved: Selection; // ids in the *old* diagram that take part
  created: string[]; // node ids that are new in the result
  mergeInto: Record<string, string>; // removed old node → node it collapses into
  spawnFrom: Record<string, string>; // new node → old node it grows out of
  explanation: string; // plain sentence
  latex?: string; // formula for the step
  notes: string[]; // automatic tidy-ups (single-branch take-offs etc.)
}

export type Outcome = { ok: true; result: StepResult } | { ok: false; reason: string };

export interface Rule {
  id: number;
  name: string;
  short: string; // compact label for buttons
  statement: string; // precise statement of the rule
  formula: string; // KaTeX summary
  select: string; // what the student must click
  kind: 'reduce' | 'shift';
  run(d: Diagram, sel: Selection): Outcome;
  candidates(d: Diagram): Selection[];
}
