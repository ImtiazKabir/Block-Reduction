/**
 * Builds a printable worked solution (question → each transformation with
 * diagrams and symbolic working → final answer) and downloads it as a PDF.
 * The document is rendered off-screen with the app's own diagram renderer,
 * then each section is rasterised at high resolution and paginated on A4.
 */
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { Diagram, finalGain, isReduced } from '../model/graph';
import { Rational, toLatex, equals } from '../model/algebra';
import { transferFunction } from '../model/solve';
import { layout } from '../model/layout';
import { ruleById } from '../rules';
import { StepResult } from '../rules/types';
import { solve } from '../solver/auto';
import { Canvas } from './Canvas';
import { Cls, staticFrame } from './animate';
import { Tex } from './Math';
import { ALGO } from './panels';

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

/** A solution from the computer's class algorithm, starting at `original`. */
export function computerSolution(original: Diagram, title: string): Solution {
  const sol = solve(original);
  let before = original;
  const steps: SolStep[] = sol.steps.map((s) => {
    const after = layout(s.result.diagram);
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
/* document                                                            */
/* ------------------------------------------------------------------ */

const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const styles = (ids: string[], cls: Cls) => Object.fromEntries(ids.map((id) => [id, cls])) as Record<string, Cls>;

function Fig({ d, nodes, edges, caption, small }: { d: Diagram; nodes?: Record<string, Cls>; edges?: Record<string, Cls>; caption?: string; small?: boolean }) {
  return (
    <figure className={`pdf-fig ${small ? 'small' : ''}`}>
      <Canvas frame={staticFrame(d, { nodes, edges })} mode="reduce" />
      {caption && <figcaption>{caption}</figcaption>}
    </figure>
  );
}

function SolutionDoc({ s, date }: { s: Solution; date: string }) {
  return (
    <div className="pdf-doc">
      <section className="pdf-block">
        <header className="pdf-title">
          <h1>Block Diagram Reduction — Worked Solution</h1>
          <p>
            {s.title} · {date}
          </p>
        </header>
        <h2>Question</h2>
        <p>
          Using block diagram reduction, find the overall transfer function <Tex tex="\dfrac{C}{R}" /> of the system below, and hence its impulse response.
        </p>
        <Fig d={s.original} caption="Figure 1: Given block diagram (input R, output C)." />
      </section>

      <section className="pdf-block">
        <h2>Method</h2>
        <p>The diagram is simplified with the standard transformation rules, following the reduction algorithm:</p>
        <ol className="pdf-algo">
          {ALGO.map((a, i) => (
            <li key={i}>{a}</li>
          ))}
        </ol>
        <p className="pdf-legend">
          In the figures, the components a rule acts on are <span className="k-hl">highlighted</span> and the components it creates are{' '}
          <span className="k-new">outlined</span>.
          {s.source === 'student' ? ' The steps below are the ones chosen by the student.' : ' The steps below were chosen by the automatic solver.'}
        </p>
      </section>

      {s.steps.map((st, i) => {
        const rule = ruleById(st.ruleId);
        const r = st.result;
        return (
          <section className="pdf-block pdf-step" key={i}>
            <h3>
              Step {i + 1}: Rule {rule.id}, {rule.name}
            </h3>
            <p className="pdf-rule">{rule.statement}</p>
            <Fig
              d={st.before}
              nodes={styles(r.involved.nodes, 'hl')}
              edges={styles(r.involved.edges, 'hl')}
              caption={`Before step ${i + 1}: the components in action are highlighted.`}
            />
            <div className="pdf-row">
              <div className="pdf-work">
                <p>{cap(r.explanation.replace(/^Rule \d+( \([^)]*\))?: /, ''))}</p>
                {r.notes.length > 0 && (
                  <ul className="pdf-notes">
                    {r.notes.map((n, k) => (
                      <li key={k}>{n}</li>
                    ))}
                  </ul>
                )}
              </div>
              <Fig d={st.after} nodes={styles(r.created, 'new')} caption={`After step ${i + 1}.`} small />
            </div>
            {r.latex && (
              <div className="pdf-math">
                <Tex tex={r.latex} display />
              </div>
            )}
          </section>
        );
      })}

      <section className="pdf-block pdf-final">
        <h2>Result</h2>
        {s.final ? (
          <>
            <p>
              After {s.steps.length} step{s.steps.length === 1 ? '' : 's'} the diagram is a single block between R and C, so the overall transfer function is
            </p>
            <div className="pdf-answer">
              <Tex tex={`\\dfrac{C}{R} = ${toLatex(s.final)}`} display />
            </div>
            <h3>Impulse response</h3>
            <p>
              For a unit impulse input <Tex tex="r(t) = \delta(t)" />, the Laplace transform is <Tex tex="R = 1" />, so the impulse response in the
              transform domain is the transfer function itself:
            </p>
            <div className="pdf-answer">
              <Tex tex={`C = \\dfrac{C}{R}\\cdot 1 = ${toLatex(s.final)}`} display />
            </div>
            <p className="pdf-small">
              The time-domain impulse response is <Tex tex="c(t) = \mathcal{L}^{-1}\{C\}" />, which follows once each block G, H, … is replaced by its
              transfer function in s.
            </p>
            {s.answer && (
              <p className={equals(s.answer, s.final) ? 'pdf-ok' : 'pdf-bad'}>
                {equals(s.answer, s.final)
                  ? '✓ Check: this agrees with the transfer function computed independently by solving the signal equations of the original diagram.'
                  : '✗ Check: this does NOT agree with the transfer function of the original diagram.'}
              </p>
            )}
          </>
        ) : (
          <>
            <p>The reduction was not completed. The expected transfer function of the original diagram is:</p>
            {s.answer && (
              <div className="pdf-answer">
                <Tex tex={`\\dfrac{C}{R} = ${toLatex(s.answer)}`} display />
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* PDF export                                                          */
/* ------------------------------------------------------------------ */

export async function downloadSolutionPdf(
  s: Solution,
  opts: { bw: boolean; onProgress?: (msg: string) => void },
) {
  const [{ jsPDF }, html2canvasMod] = await Promise.all([import('jspdf'), import('html2canvas')]);
  const html2canvas = html2canvasMod.default;

  const host = document.createElement('div');
  host.className = `pdf-host ${opts.bw ? 'bw' : ''}`;
  document.body.appendChild(host);
  const root = createRoot(host);
  try {
    const date = new Date().toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
    flushSync(() => root.render(<SolutionDoc s={s} date={date} />));
    await (document as any).fonts?.ready;
    await new Promise((r) => setTimeout(r, 60));

    const pdf = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
    const PW = 210, PH = 297, M = 14;
    const CW = PW - 2 * M;
    let y = M;
    const blocks = [...host.querySelectorAll<HTMLElement>('.pdf-block')];
    for (let i = 0; i < blocks.length; i++) {
      opts.onProgress?.(`Rendering section ${i + 1} of ${blocks.length}…`);
      const canvas = await html2canvas(blocks[i], { scale: 2.5, backgroundColor: '#ffffff', logging: false });
      let w = CW;
      let h = (canvas.height / canvas.width) * w;
      if (h > PH - 2 * M) {
        h = PH - 2 * M;
        w = (canvas.width / canvas.height) * h;
      }
      if (y + h > PH - M && y > M) {
        pdf.addPage();
        y = M;
      }
      pdf.addImage(canvas.toDataURL('image/jpeg', 0.92), 'JPEG', M + (CW - w) / 2, y, w, h);
      y += h + 4;
    }
    const pages = pdf.getNumberOfPages();
    for (let p = 1; p <= pages; p++) {
      pdf.setPage(p);
      pdf.setFontSize(8);
      pdf.setTextColor(120);
      pdf.text(`${s.title.replace(/[^\x20-\x7E]/g, '-')} - page ${p} of ${pages}`, PW / 2, PH - 6, { align: 'center' });
    }
    pdf.save(`${s.title.replace(/[^\w-]+/g, '_').replace(/^_+|_+$/g, '') || 'block-diagram'}-solution.pdf`);
  } finally {
    root.unmount();
    host.remove();
  }
}
