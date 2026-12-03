/**
 * Draws a block diagram into a jsPDF document as vector graphics, using the
 * same geometry (sizes, ports, orthogonal routing) as the on-screen canvas.
 * Block labels and +/− signs are real PDF text, so they stay selectable.
 */
import type { jsPDF } from 'jspdf';
import { Diagram, findNode, gainOf } from '../model/graph';
import { toLatex } from '../model/algebra';
import { bbox, edgePath, inPort, isFlipped, nodeSize, FONT, SUMMER_R } from '../model/geometry';
import { mathBox } from './mathbox';

export type Mark = 'hl' | 'new' | undefined;

type RGB = [number, number, number];
interface Theme {
  ink: RGB;
  wire: RGB;
  neg: RGB;
  hl: { stroke: RGB; fill: RGB; width: number; dash?: number[] };
  nw: { stroke: RGB; fill: RGB; width: number; dash?: number[] };
}

const COLOR: Theme = {
  ink: [29, 36, 51],
  wire: [42, 49, 64],
  neg: [220, 38, 38],
  hl: { stroke: [234, 122, 18], fill: [255, 241, 227], width: 3.2 },
  nw: { stroke: [22, 163, 74], fill: [230, 247, 236], width: 3.2 },
};
const BW: Theme = {
  ink: [0, 0, 0],
  wire: [0, 0, 0],
  neg: [0, 0, 0],
  hl: { stroke: [0, 0, 0], fill: [189, 189, 189], width: 4.2 },
  nw: { stroke: [0, 0, 0], fill: [255, 255, 255], width: 3.2, dash: [7, 3] },
};

const PT = 25.4 / 72;

/** Height (mm) the diagram will take when drawn `w` mm wide, capped at `maxH`. */
export function diagramSize(d: Diagram, w: number, maxH: number) {
  const bb = bbox(d, 30);
  const k = Math.min(w / bb.w, maxH / bb.h);
  return { k, w: bb.w * k, h: bb.h * k, bb };
}

export function drawDiagram(
  pdf: jsPDF,
  d: Diagram,
  x: number,
  y: number,
  w: number,
  maxH: number,
  marks: { nodes?: Record<string, Mark>; edges?: Record<string, Mark> } = {},
  bw = false,
): number {
  const T = bw ? BW : COLOR;
  const { k, w: dw, h: dh, bb } = diagramSize(d, w, maxH);
  const ox = x + (w - dw) / 2;
  const X = (px: number) => ox + (px - bb.x) * k;
  const Y = (py: number) => y + (py - bb.y) * k;
  const px = (v: number) => v * k; // diagram px → mm
  const ptOf = (vpx: number) => (vpx * k) / PT; // diagram px → font pt
  const style = (m: Mark) => (m === 'hl' ? T.hl : m === 'new' ? T.nw : null);
  const dash = (pattern?: number[]) => (pdf as any).setLineDashPattern(pattern ? pattern.map(px) : [], 0);

  // wires
  for (const e of d.edges) {
    let pts;
    try {
      pts = edgePath(d, e);
    } catch {
      continue;
    }
    const st = style(marks.edges?.[e.id]);
    pdf.setDrawColor(...(st ? st.stroke : T.wire));
    pdf.setFillColor(...(st ? st.stroke : T.wire));
    pdf.setLineWidth(px(st ? Math.max(2.6, st.width - 0.4) : 2));
    dash(st?.dash);
    const tgt = findNode(d, e.to);
    const arrow = tgt && tgt.kind !== 'takeoff';
    const n = pts.length;
    // stop the line short of the arrow tip so the head stays sharp
    const end = { ...pts[n - 1] };
    if (arrow) {
      const a = pts[n - 2], b = pts[n - 1];
      const L = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      end.x = b.x - ((b.x - a.x) / L) * 6;
      end.y = b.y - ((b.y - a.y) / L) * 6;
    }
    for (let i = 0; i + 1 < n; i++) {
      const p = pts[i], q = i + 1 === n - 1 ? end : pts[i + 1];
      pdf.line(X(p.x), Y(p.y), X(q.x), Y(q.y));
    }
    dash();
    if (arrow) {
      const a = pts[n - 2], b = pts[n - 1];
      const L = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const ux = (b.x - a.x) / L, uy = (b.y - a.y) / L;
      const bx = b.x - ux * 10, by = b.y - uy * 10;
      pdf.triangle(X(b.x), Y(b.y), X(bx - uy * 4.2), Y(by + ux * 4.2), X(bx + uy * 4.2), Y(by - ux * 4.2), 'F');
    }
    // adder signs
    if (tgt?.kind === 'summer') {
      const p = inPort(d, e);
      const sx = p.x - p.dx * 13 + p.dy * 11;
      const sy = p.y - p.dy * 13 - p.dx * 11;
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(ptOf(16));
      pdf.setTextColor(...(e.sign === -1 ? T.neg : T.ink));
      pdf.text(e.sign === -1 ? '–' : '+', X(sx), Y(sy), { align: 'center', baseline: 'middle' });
    }
  }

  // nodes
  for (const n of d.nodes) {
    const st = style(marks.nodes?.[n.id]);
    const stroke = st ? st.stroke : T.wire;
    pdf.setDrawColor(...stroke);
    pdf.setLineWidth(px(st ? st.width : 2));
    dash(st?.dash);
    const cx = X(n.x), cy = Y(n.y);
    switch (n.kind) {
      case 'block': {
        const { w: bw_, h } = nodeSize(n);
        pdf.setFillColor(...(st ? st.fill : ([255, 255, 255] as RGB)));
        pdf.roundedRect(X(n.x - bw_ / 2), Y(n.y - h / 2), px(bw_), px(h), px(5), px(5), 'FD');
        dash();
        pdf.setTextColor(...T.ink);
        pdf.setDrawColor(...T.ink);
        const box = mathBox(pdf, toLatex(gainOf(n)), ptOf(FONT));
        box.draw(pdf, cx - box.w / 2, cy + (box.h - box.d) / 2);
        void isFlipped;
        break;
      }
      case 'summer': {
        const r = px(SUMMER_R), q = r * 0.7071;
        pdf.setFillColor(...(st ? st.fill : ([255, 255, 255] as RGB)));
        pdf.circle(cx, cy, r, 'FD');
        dash();
        pdf.setLineWidth(px(1.3));
        pdf.line(cx - q, cy - q, cx + q, cy + q);
        pdf.line(cx - q, cy + q, cx + q, cy - q);
        break;
      }
      case 'takeoff':
        dash();
        if (st) {
          pdf.setFillColor(...st.fill);
          pdf.circle(cx, cy, px(10), 'FD');
        }
        pdf.setFillColor(...stroke);
        pdf.circle(cx, cy, px(4.5), 'F');
        break;
      case 'input':
      case 'output':
        dash();
        pdf.setFont('times', 'bolditalic');
        pdf.setFontSize(ptOf(20));
        pdf.setTextColor(...T.ink);
        pdf.text(n.kind === 'input' ? 'R' : 'C', X(n.x + (n.kind === 'input' ? -6 : 6)), cy, { align: 'center', baseline: 'middle' });
        break;
    }
  }
  dash();
  pdf.setTextColor(0, 0, 0);
  pdf.setDrawColor(0, 0, 0);
  return dh;
}
