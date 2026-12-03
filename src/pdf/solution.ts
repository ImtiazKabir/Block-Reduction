/**
 * Worked-solution PDF built directly with jsPDF: all prose, captions,
 * formulas and diagram labels are real PDF text (selectable / searchable),
 * diagrams are vector graphics.
 */
import type { jsPDF as JsPDF } from 'jspdf';
import { Diagram, finalGain, isReduced } from '../model/graph';
import { Rational, toLatex, equals } from '../model/algebra';
import { transferFunction } from '../model/solve';
import { layout } from '../model/layout';
import { ruleById } from '../rules';
import { StepResult } from '../rules/types';
import { solve } from '../solver/auto';
import { fitMath } from './mathbox';
import { drawDiagram, diagramSize, Mark } from './diagram';

export interface SolStep {
  ruleId: number;
  result: StepResult;
  before: Diagram;
  after: Diagram;
  auto: boolean;
}

export interface Solution {
  title: string;
  original: Diagram;
  steps: SolStep[];
  final: Rational | null;
  answer: Rational | null;
  source: 'student' | 'computer';
}

export const ALGO = [
  'Check for blocks connected in series and simplify.',
  'Check for blocks connected in parallel and simplify.',
  'Check for blocks connected in a feedback loop and simplify.',
  'If a take-off point is in the way, shift it towards the right or left.',
  'If a summing point is in the way, shift it towards the right or left.',
  'Repeat until the diagram is a single block.',
];

/** A solution from the computer's class algorithm, starting at `original`. */
export function computerSolution(original: Diagram, title: string): Solution {
  const sol = solve(original);
  let before = original;
  const steps: SolStep[] = sol.steps.map((s) => {
    const after = layout(s.result.diagram, before);
    const st = { ruleId: s.move.rule.id, result: s.result, before, after, auto: true };
    before = after;
    return st;
  });
  return finish(title, original, steps, 'computer');
}

export function finish(title: string, original: Diagram, steps: SolStep[], source: Solution['source']): Solution {
  const last = steps.length ? steps[steps.length - 1].after : original;
  let answer: Rational | null = null;
  try {
    answer = transferFunction(original);
  } catch {
    /* leave null */
  }
  return { title, original, steps, final: isReduced(last) ? finalGain(last) : null, answer, source };
}

/* ------------------------------------------------------------------ */
/* layout primitives                                                   */
/* ------------------------------------------------------------------ */

const PW = 210, PH = 297, M = 16, CW = PW - 2 * M;
const PT = 25.4 / 72;
type RGB = [number, number, number];

/** Standard PDF fonts only cover WinAnsi; map the few other characters we use. */
export function winAnsi(s: string): string {
  return s
    .replace(/−/g, '–')
    .replace(/→/g, '->')
    .replace(/⇒/g, '=>')
    .replace(/∓/g, '-/+')
    .replace(/[✓✗]/g, '')
    .replace(/δ/g, 'delta')
    .replace(/[^\x00-\xFF‘’“”–—…•€™·]/g, '?');
}

interface Item {
  h: number;
  draw(pdf: JsPDF, x: number, y: number): void;
}

const capFirst = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

function text(
  pdf: JsPDF,
  s: string,
  o: { size?: number; style?: 'normal' | 'bold' | 'italic'; color?: RGB; width?: number; after?: number; font?: string } = {},
): Item {
  const size = o.size ?? 10.5;
  const font = o.font ?? 'helvetica';
  const style = o.style ?? 'normal';
  const width = o.width ?? CW;
  pdf.setFont(font, style);
  pdf.setFontSize(size);
  const lines: string[] = pdf.splitTextToSize(winAnsi(s), width);
  const lh = size * PT * 1.38;
  return {
    h: lines.length * lh + (o.after ?? 2),
    draw(pdf, x, y) {
      pdf.setFont(font, style);
      pdf.setFontSize(size);
      pdf.setTextColor(...(o.color ?? ([17, 17, 17] as RGB)));
      lines.forEach((ln, i) => pdf.text(ln, x, y + size * PT * 0.95 + i * lh));
      pdf.setTextColor(0, 0, 0);
    },
  };
}

function gap(h: number): Item {
  return { h, draw() {} };
}

function math(pdf: JsPDF, latex: string, o: { size?: number; width?: number; framed?: boolean; align?: 'center' | 'left' } = {}): Item {
  const width = o.width ?? CW;
  const box = fitMath(pdf, latex, o.size ?? 13, width - 10);
  const pad = o.framed ? 3.2 : 0.6;
  const h = box.h + box.d + 2 * pad;
  return {
    h: h + 2,
    draw(pdf, x, y) {
      if (o.framed) {
        pdf.setDrawColor(17, 17, 17);
        pdf.setLineWidth(0.45);
        pdf.roundedRect(x, y, width, h, 1.5, 1.5, 'S');
      }
      pdf.setDrawColor(17, 17, 17);
      pdf.setTextColor(17, 17, 17);
      const bx = o.align === 'left' ? x + 4 : x + (width - box.w) / 2;
      box.draw(pdf, bx, y + pad + box.h);
    },
  };
}

function figure(d: Diagram, maxH: number, caption: string, marks: { nodes?: Record<string, Mark>; edges?: Record<string, Mark> }, bw: boolean, pdf: JsPDF, width = CW): Item {
  const sz = diagramSize(d, width - 4, maxH);
  const cap = text(pdf, caption, { size: 8.5, color: [90, 90, 90], width, after: 0 });
  const frameH = sz.h + 4;
  return {
    h: frameH + cap.h + 3,
    draw(pdf, x, y) {
      pdf.setDrawColor(215, 215, 215);
      pdf.setLineWidth(0.25);
      pdf.roundedRect(x, y, width, frameH, 1.5, 1.5, 'S');
      drawDiagram(pdf, d, x + 2, y + 2, width - 4, maxH, marks, bw);
      // centred caption
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(8.5);
      pdf.setTextColor(90, 90, 90);
      pdf.text(winAnsi(caption), x + width / 2, y + frameH + 3.6, { align: 'center', maxWidth: width });
      pdf.setTextColor(0, 0, 0);
    },
  };
}

/** Grey "working" panel with an accent bar. */
function panel(items: Item[], width: number, bw: boolean): Item {
  const pad = 2.4;
  const h = items.reduce((a, b) => a + b.h, 0) + 2 * pad;
  return {
    h: h + 2,
    draw(pdf, x, y) {
      pdf.setFillColor(246, 247, 249);
      pdf.rect(x, y, width, h, 'F');
      pdf.setFillColor(...((bw ? [0, 0, 0] : [37, 99, 235]) as RGB));
      pdf.rect(x, y, 0.9, h, 'F');
      let cy = y + pad;
      for (const it of items) {
        it.draw(pdf, x + pad + 1.5, cy);
        cy += it.h;
      }
    },
  };
}

function row(left: Item, right: Item, lw: number, gapW: number): Item {
  return {
    h: Math.max(left.h, right.h),
    draw(pdf, x, y) {
      left.draw(pdf, x, y);
      right.draw(pdf, x + lw + gapW, y);
    },
  };
}

function rule(): Item {
  return {
    h: 4,
    draw(pdf, x, y) {
      pdf.setDrawColor(200, 200, 200);
      pdf.setLineWidth(0.3);
      pdf.line(x, y + 1, x + CW, y + 1);
    },
  };
}

const marksOf = (ids: string[], m: Mark) => Object.fromEntries(ids.map((id) => [id, m])) as Record<string, Mark>;

/* ------------------------------------------------------------------ */
/* document                                                            */
/* ------------------------------------------------------------------ */

export function buildSolutionPdf(JsPDFCtor: typeof JsPDF, s: Solution, opts: { bw: boolean; date?: string }): JsPDF {
  const pdf = new JsPDFCtor({ unit: 'mm', format: 'a4', compress: true });
  pdf.setProperties({ title: `${s.title} - worked solution`, subject: 'Block diagram reduction', creator: 'Block Diagram Reduction Trainer' });
  const bw = opts.bw;
  const date = opts.date ?? new Date().toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
  const sections: Item[][] = [];

  // title + question
  sections.push([
    text(pdf, 'Block Diagram Reduction — Worked Solution', { size: 18, style: 'bold', after: 0.5 }),
    text(pdf, `${s.title} · ${date}`, { size: 10, color: [85, 85, 85], after: 1 }),
    {
      h: 4,
      draw(pdf, x, y) {
        pdf.setDrawColor(17, 17, 17);
        pdf.setLineWidth(0.6);
        pdf.line(x, y + 1, x + CW, y + 1);
      },
    },
    text(pdf, 'Question', { size: 13, style: 'bold', after: 1 }),
    text(pdf, 'Using block diagram reduction, find the overall transfer function C/R of the system shown below, and hence its impulse response.', {
      after: 2,
    }),
    figure(s.original, 92, 'Figure 1: Given block diagram (input R, output C).', {}, bw, pdf),
  ]);

  // method
  sections.push([
    text(pdf, 'Method', { size: 13, style: 'bold', after: 1 }),
    text(pdf, 'The diagram is simplified with the standard transformation rules, following the reduction algorithm:', { after: 1 }),
    ...ALGO.map((a, i) => text(pdf, `${i + 1}.  ${a}`, { width: CW - 6, after: 0.4 })).map((it) => ({ ...it, draw: (p: JsPDF, x: number, y: number) => it.draw(p, x + 4, y) })),
    gap(1.5),
    text(
      pdf,
      (bw
        ? 'In the figures, the components a rule acts on are shaded grey with a thick outline, and the components it creates have a dashed outline.'
        : 'In the figures, the components a rule acts on are highlighted in orange, and the components it creates are outlined in green.') +
        (s.source === 'student' ? ' The steps below are the ones chosen by the student.' : ' The steps below were chosen by the automatic solver.'),
      { size: 9.5, color: [70, 70, 70] },
    ),
  ]);

  // steps
  const LW = CW * 0.54, GW = 4, RW = CW - LW - GW;
  s.steps.forEach((st, i) => {
    const r = ruleById(st.ruleId);
    const res = st.result;
    const explanation = capFirst(res.explanation.replace(/^Rule \d+( \([^)]*\))?: /, ''));
    const work: Item[] = [text(pdf, explanation, { size: 10, width: LW - 8, after: 1 })];
    res.notes.forEach((n) => work.push(text(pdf, `•  ${n}`, { size: 8.8, color: [70, 70, 70], width: LW - 8, after: 0.5 })));
    const sec: Item[] = [
      rule(),
      text(pdf, `Step ${i + 1}: Rule ${r.id}, ${r.name}`, { size: 12, style: 'bold', after: 0.8 }),
      text(pdf, r.statement, { size: 8.5, style: 'italic', color: [70, 70, 70], after: 1 }),
      figure(st.before, 38, `Before step ${i + 1}: the components in action are ${bw ? 'shaded' : 'highlighted'}.`, {
        nodes: marksOf(res.involved.nodes, 'hl'),
        edges: marksOf(res.involved.edges, 'hl'),
      }, bw, pdf),
      gap(1),
      row(panel(work, LW, bw), figure(st.after, 29, `After step ${i + 1}.`, { nodes: marksOf(res.created, 'new') }, bw, pdf, RW), LW, GW),
    ];
    if (res.latex) sec.push(gap(0.5), panel([math(pdf, res.latex, { size: 11.5, width: CW - 10 })], CW, bw));
    sections.push(sec);
  });

  // result
  const fin: Item[] = [rule(), text(pdf, 'Result', { size: 13, style: 'bold', after: 1 })];
  if (s.final) {
    fin.push(
      text(pdf, `After ${s.steps.length} step${s.steps.length === 1 ? '' : 's'} the diagram is a single block between R and C, so the overall transfer function is`, { after: 1.5 }),
      math(pdf, `\\dfrac{C}{R} = ${toLatex(s.final)}`, { size: 15, framed: true }),
      gap(2),
      text(pdf, 'Impulse response', { size: 12, style: 'bold', after: 1 }),
      text(
        pdf,
        'For a unit impulse input r(t) (the Dirac delta), the Laplace transform of the input is R(s) = 1, so the impulse response in the transform domain is the transfer function itself:',
        { after: 1.5 },
      ),
      math(pdf, `C = \\dfrac{C}{R}\\cdot 1 = ${toLatex(s.final)}`, { size: 15, framed: true }),
      gap(1),
      text(pdf, 'The time-domain impulse response c(t) is the inverse Laplace transform of this expression, once each block G, H, … is replaced by its transfer function in s.', {
        size: 9.5,
        color: [70, 70, 70],
        after: 2,
      }),
    );
    if (s.answer) {
      const okk = equals(s.answer, s.final);
      fin.push(
        text(
          pdf,
          okk
            ? 'Check: this agrees with the transfer function computed independently by solving the signal equations of the original diagram.'
            : 'Check: this does NOT agree with the transfer function of the original diagram.',
          { style: 'bold', size: 10, color: bw ? [0, 0, 0] : okk ? [21, 128, 61] : [185, 28, 28] },
        ),
      );
    }
  } else {
    fin.push(text(pdf, 'The reduction was not completed. The expected transfer function of the original diagram is:', { after: 1.5 }));
    if (s.answer) fin.push(math(pdf, `\\dfrac{C}{R} = ${toLatex(s.answer)}`, { size: 15, framed: true }));
  }
  sections.push(fin);

  // flow sections onto pages, keeping each section together when it fits
  const bottom = PH - 12; // footer sits at PH - 7
  let y = M;
  sections.forEach((sec, si) => {
    const h = sec.reduce((a, b) => a + b.h, 0);
    if (si > 0 && y + h > bottom && h <= bottom - M) {
      pdf.addPage();
      y = M;
    }
    for (const it of sec) {
      if (y + it.h > bottom && y > M) {
        pdf.addPage();
        y = M;
      }
      it.draw(pdf, M, y);
      y += it.h;
    }
    y += 3;
  });

  const pages = pdf.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    pdf.setPage(p);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8);
    pdf.setTextColor(120, 120, 120);
    pdf.text(`${winAnsi(s.title)} — page ${p} of ${pages}`, PW / 2, PH - 7, { align: 'center' });
  }
  pdf.setTextColor(0, 0, 0);
  return pdf;
}

export function solutionFileName(s: Solution) {
  return `${s.title.replace(/[^\w-]+/g, '_').replace(/^_+|_+$/g, '') || 'block-diagram'}-solution.pdf`;
}

/** Browser entry point: build and download. */
export async function downloadSolutionPdf(s: Solution, opts: { bw: boolean }) {
  const { jsPDF } = await import('jspdf');
  const pdf = buildSolutionPdf(jsPDF, s, opts);
  pdf.save(solutionFileName(s));
}
