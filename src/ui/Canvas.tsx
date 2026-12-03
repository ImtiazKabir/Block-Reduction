import React, { useMemo, useRef } from 'react';
import { Diagram } from '../model/graph';
import { bbox, edgePath, inPort, nodeSize, pathD, Pt, SUMMER_R } from '../model/geometry';
import { gainOf, findNode } from '../model/graph';
import { MathSvg } from './Math';
import { Frame, DrawNode, DrawEdge } from './animate';

export interface CanvasHandlers {
  onNodeDown?: (id: string, e: React.PointerEvent, p: Pt) => void;
  onEdgeDown?: (id: string, e: React.PointerEvent, p: Pt) => void;
  onBgDown?: (e: React.PointerEvent, p: Pt) => void;
  onMove?: (e: React.PointerEvent, p: Pt) => void;
  onUp?: (e: React.PointerEvent, p: Pt, nodeId: string | null) => void;
  onSignClick?: (edgeId: string) => void;
  onNodeDouble?: (id: string) => void;
}

interface Props extends CanvasHandlers {
  frame: Frame;
  mode: 'build' | 'reduce';
  wire?: { from: Pt; to: Pt } | null;
  minView?: { w: number; h: number };
}

function unionBox(ds: Diagram[]) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const d of ds) {
    const b = bbox(d, 50);
    x0 = Math.min(x0, b.x);
    y0 = Math.min(y0, b.y);
    x1 = Math.max(x1, b.x + b.w);
    y1 = Math.max(y1, b.y + b.h);
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

export function Canvas(props: Props) {
  const { frame, mode } = props;
  const svgRef = useRef<SVGSVGElement>(null);
  const boundsKey = frame.bounds.map((d) => d.nodes.map((n) => `${n.id}${n.x},${n.y}`).join('|')).join('#');
  const view = useMemo(() => {
    const b = unionBox(frame.bounds);
    const min = props.minView;
    if (min) {
      const w = Math.max(b.w, min.w), h = Math.max(b.h, min.h);
      return { x: Math.min(b.x, 0), y: Math.min(b.y, 0), w: Math.max(w, b.x + b.w - Math.min(b.x, 0)), h: Math.max(h, b.y + b.h - Math.min(b.y, 0)) };
    }
    return b;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [boundsKey, props.minView?.w, props.minView?.h]);

  const toSvg = (e: React.PointerEvent | React.MouseEvent): Pt => {
    const svg = svgRef.current!;
    const m = svg.getScreenCTM();
    if (!m) return { x: 0, y: 0 };
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    return { x: p.x, y: p.y };
  };

  const nodeAt = (e: React.PointerEvent): string | null => {
    const el = document.elementFromPoint(e.clientX, e.clientY) as Element | null;
    const g = el?.closest('[data-node]');
    return g ? g.getAttribute('data-node') : null;
  };

  return (
    <svg
      ref={svgRef}
      className={`canvas ${mode}`}
      viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`}
      preserveAspectRatio="xMidYMid meet"
      onPointerDown={(e) => {
        if (e.target === svgRef.current || (e.target as Element).classList.contains('bg')) props.onBgDown?.(e, toSvg(e));
      }}
      onPointerMove={(e) => props.onMove?.(e, toSvg(e))}
      onPointerUp={(e) => props.onUp?.(e, toSvg(e), nodeAt(e))}
    >
      <defs>
        <marker id="arrow" viewBox="0 0 10 10" refX="9.5" refY="5" markerWidth="9" markerHeight="9" orient="auto-start-reverse" markerUnits="userSpaceOnUse">
          <path d="M0,1 L10,5 L0,9 z" className="arrowhead" />
        </marker>
        <pattern id="grid" width="20" height="20" patternUnits="userSpaceOnUse">
          <circle cx="1" cy="1" r="1" className="griddot" />
        </pattern>
      </defs>
      {mode === 'build' && <rect className="bg" x={view.x} y={view.y} width={view.w} height={view.h} fill="url(#grid)" />}
      {frame.edges.map((de) => (
        <EdgeView key={de.key} {...props} de={de} mode={mode} toSvg={toSvg} />
      ))}
      {frame.nodes.map((dn) => (
        <NodeView key={dn.node.id} {...props} dn={dn} toSvg={toSvg} />
      ))}
      {props.wire && (
        <line className="wire-preview" x1={props.wire.from.x} y1={props.wire.from.y} x2={props.wire.to.x} y2={props.wire.to.y} />
      )}
    </svg>
  );
}

function EdgeView({ de, mode, onEdgeDown, onSignClick, toSvg }: { de: DrawEdge; mode: string; toSvg: (e: any) => Pt } & CanvasHandlers) {
  const { edge: e, ctx } = de;
  let pts: Pt[];
  try {
    pts = edgePath(ctx, e);
  } catch {
    return null;
  }
  const d = pathD(pts);
  const tgt = findNode(ctx, e.to);
  const arrow = tgt && tgt.kind !== 'takeoff';
  let sign: JSX.Element | null = null;
  if (tgt?.kind === 'summer') {
    const p = inPort(ctx, e);
    const bx = p.x - p.dx * 13 + p.dy * 11;
    const by = p.y - p.dy * 13 - p.dx * 11;
    sign = (
      <text
        className={`sign ${e.sign === -1 ? 'neg' : 'pos'} ${mode === 'build' ? 'clickable' : ''}`}
        x={bx}
        y={by}
        dy="0.35em"
        textAnchor="middle"
        onPointerDown={(ev) => {
          if (mode === 'build' && onSignClick) {
            ev.stopPropagation();
            onSignClick(e.id);
          }
        }}
      >
        {e.sign === -1 ? '−' : '+'}
      </text>
    );
  }
  return (
    <g className={`edge ${de.cls}`} opacity={de.opacity} onPointerDown={(ev) => onEdgeDown?.(e.id, ev, toSvg(ev))}>
      <path className="hit" d={d} />
      <path className="wire" d={d} markerEnd={arrow ? 'url(#arrow)' : undefined} />
      {sign}
    </g>
  );
}

function NodeView({ dn, onNodeDown, onNodeDouble, toSvg }: { dn: DrawNode; toSvg: (e: any) => Pt } & CanvasHandlers) {
  const n = dn.node;
  const { w, h } = nodeSize(n);
  const tf = dn.scale !== 1 ? `translate(${n.x} ${n.y}) scale(${dn.scale}) translate(${-n.x} ${-n.y})` : undefined;
  let body: JSX.Element;
  switch (n.kind) {
    case 'block':
      body = (
        <>
          <rect className="shape" x={n.x - w / 2} y={n.y - h / 2} width={w} height={h} rx={5} />
          <MathSvg r={gainOf(n)} x={n.x} y={n.y} />
        </>
      );
      break;
    case 'summer': {
      const r = SUMMER_R, k = r * 0.7071;
      body = (
        <>
          <circle className="shape" cx={n.x} cy={n.y} r={r} />
          <line className="cross" x1={n.x - k} y1={n.y - k} x2={n.x + k} y2={n.y + k} />
          <line className="cross" x1={n.x - k} y1={n.y + k} x2={n.x + k} y2={n.y - k} />
        </>
      );
      break;
    }
    case 'takeoff':
      body = (
        <>
          <circle className="halo" cx={n.x} cy={n.y} r={11} />
          <circle className="dot" cx={n.x} cy={n.y} r={4.5} />
        </>
      );
      break;
    case 'input':
      body = (
        <>
          <circle className="halo" cx={n.x} cy={n.y} r={15} />
          <TerminalLabel text={n.label ?? 'R'} x={n.x - 6} y={n.y} />
        </>
      );
      break;
    case 'output':
      body = (
        <>
          <circle className="halo" cx={n.x} cy={n.y} r={15} />
          <TerminalLabel text={n.label ?? 'C'} x={n.x + 6} y={n.y} />
        </>
      );
      break;
  }
  return (
    <g
      data-node={n.id}
      className={`node ${n.kind} ${dn.cls}`}
      opacity={dn.opacity}
      transform={tf}
      onPointerDown={(e) => {
        e.stopPropagation();
        onNodeDown?.(n.id, e, toSvg(e));
      }}
      onDoubleClick={() => onNodeDouble?.(n.id)}
    >
      {body}
    </g>
  );
}

/** "R", "C", or a subscripted name such as R2 / C1. */
function TerminalLabel({ text, x, y }: { text: string; x: number; y: number }) {
  const m = /^([A-Za-z]+)(\d*)$/.exec(text);
  return (
    <text className="terminal" x={x} y={y} dy="0.35em" textAnchor="middle">
      {m ? m[1] : text}
      {m && m[2] && (
        <tspan dy="0.3em" fontSize="0.65em">
          {m[2]}
        </tspan>
      )}
    </text>
  );
}
