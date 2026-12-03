import { describe, it, expect } from 'vitest';
import { jsPDF } from 'jspdf';
import { writeFileSync, mkdirSync } from 'node:fs';
import { PRESETS } from '../src/presets';
import { buildSolutionPdf, computerSolution, solutionFileName } from '../src/pdf/solution';

const OUT = process.env.PDF_OUT; // set to write sample files for inspection

describe('solution PDF', () => {
  for (const p of PRESETS) {
    it(`builds for ${p.name}`, () => {
      const sol = computerSolution(p.build(), p.name);
      const pdf = buildSolutionPdf(jsPDF, sol, { bw: false, date: '3 December 2026' });
      const bytes = pdf.output('arraybuffer');
      expect(bytes.byteLength).toBeGreaterThan(5000);
      expect(pdf.getNumberOfPages()).toBeGreaterThan(0);
      if (OUT) {
        mkdirSync(OUT, { recursive: true });
        writeFileSync(`${OUT}/${solutionFileName(sol)}`, Buffer.from(bytes));
        const bwPdf = buildSolutionPdf(jsPDF, sol, { bw: true, date: '3 December 2026' });
        writeFileSync(`${OUT}/bw-${solutionFileName(sol)}`, Buffer.from(bwPdf.output('arraybuffer')));
      }
    });
  }
});
