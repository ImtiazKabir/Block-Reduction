import katex from 'katex';
import { useMemo } from 'react';
import { Rational, Tok, layoutOf } from '../model/algebra';
import { FONT, tokWidth } from '../model/geometry';

/** Inline tokens as SVG tspans with sub/superscripts. */
function spans(toks: Tok[]) {
  const out: JSX.Element[] = [];
  // Track the baseline offset in absolute user units: an "em" dy on a smaller
  // subscript tspan would be relative to *its* font size, so going back to the
  // baseline with the full-size em would leave every symbol a little higher.
  let off = 0;
  const go = (targetEm: number) => {
    const target = targetEm * FONT;
    const dy = target - off;
    off = target;
    return dy ? Number(dy.toFixed(2)) : undefined;
  };
  toks.forEach((t, i) => {
    switch (t.k) {
      case 'sym':
        if (t.base)
          out.push(
            <tspan key={`${i}b`} dy={go(0)} fontStyle="italic" fontSize="1em">
              {t.base}
            </tspan>,
          );
        if (t.sub)
          out.push(
            <tspan key={`${i}s`} dy={go(0.32)} fontSize="0.68em">
              {t.sub}
            </tspan>,
          );
        if (t.sup)
          out.push(
            <tspan key={`${i}p`} dy={go(t.sub ? -0.5 : -0.42)} fontSize="0.68em">
              {t.sup}
            </tspan>,
          );
        break;
      case 'num':
        out.push(
          <tspan key={i} dy={go(0)}>
            {t.v}
          </tspan>,
        );
        break;
      case 'op':
        out.push(
          <tspan key={i} dy={go(0)} style={{ whiteSpace: 'pre' }}>
            {i === 0 ? t.v : ` ${t.v} `}
          </tspan>,
        );
        break;
      case 'lp':
        out.push(
          <tspan key={i} dy={go(0)}>
            (
          </tspan>,
        );
        break;
      case 'rp':
        out.push(
          <tspan key={i} dy={go(0)}>
            )
          </tspan>,
        );
        break;
    }
  });
  return out;
}

export function MathSvg({ r, x, y }: { r: Rational; x: number; y: number }) {
  const L = layoutOf(r);
  if (!L.den)
    return (
      <text x={x} y={y} dy="0.35em" textAnchor="middle" fontSize={FONT} className="math">
        {spans(L.num)}
      </text>
    );
  const w = Math.max(tokWidth(L.num), tokWidth(L.den)) + 4;
  const sx = L.sign ? FONT * 0.4 : 0;
  return (
    <g className="math">
      {L.sign && (
        <text x={x - w / 2 - FONT * 0.1} y={y} dy="0.35em" textAnchor="middle" fontSize={FONT}>
          −
        </text>
      )}
      <text x={x + sx} y={y - FONT * 0.62} dy="0.1em" textAnchor="middle" fontSize={FONT}>
        {spans(L.num)}
      </text>
      <line x1={x + sx - w / 2} x2={x + sx + w / 2} y1={y} y2={y} className="fracbar" />
      <text x={x + sx} y={y + FONT * 0.62} dy="0.75em" textAnchor="middle" fontSize={FONT}>
        {spans(L.den)}
      </text>
    </g>
  );
}

export function Tex({ tex, display = false, className }: { tex: string; display?: boolean; className?: string }) {
  const html = useMemo(() => {
    try {
      return katex.renderToString(tex, { throwOnError: false, displayMode: display });
    } catch {
      return tex;
    }
  }, [tex, display]);
  return <span className={className} dangerouslySetInnerHTML={{ __html: html }} />;
}
