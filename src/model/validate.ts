import { Diagram, inEdges, outEdges, describe } from './graph';
import { transferFunction } from './solve';

/** Returns a list of problems; empty means the diagram is ready to reduce. */
export function validate(d: Diagram): string[] {
  const errs: string[] = [];
  const R = d.nodes.filter((n) => n.kind === 'input');
  const C = d.nodes.filter((n) => n.kind === 'output');
  if (R.length !== 1) errs.push('The diagram needs exactly one input R.');
  if (C.length !== 1) errs.push('The diagram needs exactly one output C.');
  for (const n of d.nodes) {
    const ins = inEdges(d, n.id);
    const outs = outEdges(d, n.id);
    const name = describe(d, n.id);
    switch (n.kind) {
      case 'input':
        if (ins.length) errs.push('Input R cannot have incoming wires.');
        if (outs.length !== 1) errs.push('Input R must be wired to exactly one thing.');
        break;
      case 'output':
        if (outs.length) errs.push('Output C cannot have outgoing wires.');
        if (ins.length !== 1) errs.push('Output C must receive exactly one wire.');
        break;
      case 'block':
        if (ins.length !== 1) errs.push(`The ${name} needs exactly one input wire (has ${ins.length}).`);
        if (outs.length !== 1) errs.push(`The ${name} needs exactly one output wire (has ${outs.length}).`);
        break;
      case 'summer':
        if (ins.length < 1) errs.push('An adder has no inputs.');
        if (outs.length !== 1) errs.push(`An adder needs exactly one output wire (has ${outs.length}).`);
        break;
      case 'takeoff':
        if (ins.length !== 1) errs.push(`A take-off point needs exactly one input wire (has ${ins.length}).`);
        if (outs.length < 1) errs.push('A take-off point has no outgoing wires.');
        break;
    }
  }
  if (errs.length) return errs;
  // connectivity
  const fwd = new Set<string>();
  const stack = [R[0].id];
  while (stack.length) {
    const x = stack.pop()!;
    if (fwd.has(x)) continue;
    fwd.add(x);
    for (const e of outEdges(d, x)) stack.push(e.to);
  }
  const back = new Set<string>();
  stack.push(C[0].id);
  while (stack.length) {
    const x = stack.pop()!;
    if (back.has(x)) continue;
    back.add(x);
    for (const e of inEdges(d, x)) stack.push(e.from);
  }
  for (const n of d.nodes) {
    if (!fwd.has(n.id)) errs.push(`${cap(describe(d, n.id))} is not reachable from R.`);
    else if (!back.has(n.id)) errs.push(`${cap(describe(d, n.id))} does not lead to C.`);
  }
  if (errs.length) return errs;
  try {
    transferFunction(d);
  } catch (e: any) {
    errs.push(e.message);
  }
  return errs;
}

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
