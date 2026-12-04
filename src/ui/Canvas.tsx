/**
 * Interactive diagram canvas.
 *
 *  - Pan: drag empty space (left button) or drag with the middle button.
 *  - Zoom: mouse wheel (around the cursor) or the +/−/Fit buttons.
 *  - Left button: click selects; drag moves a part or a wire segment.
 *  - Double-click a block: rename it in place.
 *  - Right button (build mode): drag from a part — or from the middle of a
 *    wire — to another part to draw a wire.
 *
 * The view never changes on its own except when `fitKey` changes.
 */
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Diagram, DEdge, gainOf, findNode } from '../model/graph';
import { bbox, edgePath, inPort, nodeSize, nearestOnEdge, pathD, Pt, SUMMER_R } from '../model/geometry';
import { toExpr } from '../model/algebra';
import { MathSvg } from './Math';
import { Frame, DrawNode, DrawEdge } from './animate';

export type WireSource = { node: string } | { edge: string; at: Pt };

export interface CanvasProps {
  frame: Frame;
  mode: 'build' | 'reduce';
  /** change this to re-fit the view to the diagram */
  fitKey: string | number;
  /** largest zoom used when fitting (default 1.6) */
  maxFit?: number;
  /** false while an animation plays */
  interactive?: boolean;
  /** build mode: right-drag (or left-drag in wire mode) draws wires */
  allowWire?: boolean;
  wireMode?: boolean;
  onNodeClick?: (id: string, shift: boolean) => void;
  onEdgeClick?: (id: string, shift: boolean) => void;
  onBgClick?: () => void;
  onDragStart?: () => void;
  onNodeDrag?: (id: string, p: Pt) => void;
  onEdgeBend?: (id: string, bend: NonNullable<DEdge['bend']>) => void;
  onDragEnd?: () => void;
  onWire?: (src: WireSource, target: string) => void;
  onSignClick?: (edgeId: string) => void;
  /** return an error message, or null when the new name was accepted */
  onRename?: (id: string, text: string) => string | null;
  /** receives the centre of the visible area (where new parts are placed) */
  centerRef?: React.MutableRefObject<Pt | null>;
}

interface View {
  cx: number;
  cy: number;
  k: number; // screen px per diagram unit
}

type Gesture =
  | { kind: 'pan'; sx: number; sy: number; v: View; moved: boolean }
  | { kind: 'node'; id: string; sx: number; sy: number; off: Pt; dragging: boolean; shift: boolean }
  | { kind: 'edge'; id: string; sx: number; sy: number; axis: 'x' | 'y'; dragging: boolean; shift: boolean }
  | { kind: 'wire'; src: WireSource; from: Pt; to: Pt };

const DRAG_PX = 4;

function unionBox(ds: Diagram[]) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const d of ds) {
    const b = bbox(d, 40);
    x0 = Math.min(x0, b.x);
    y0 = Math.min(y0, b.y);
    x1 = Math.max(x1, b.x + b.w);
    y1 = Math.max(y1, b.y + b.h);
  }
  if (!isFinite(x0)) return { x: 0, y: 0, w: 800, h: 400 };
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

export function Canvas(props: CanvasProps) {
  const { frame, mode } = props;
  const interactive = props.interactive !== false;
  const wrapRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [size, setSize] = useState({ w: 800, h: 400 });
  const [view, setView] = useState<View>({ cx: 400, cy: 200, k: 1 });
  const viewRef = useRef(view);
  viewRef.current = view;
  if (props.centerRef) props.centerRef.current = { x: view.cx, y: view.cy };
  const g = useRef<Gesture | null>(null);
  const [wire, setWire] = useState<{ from: Pt; to: Pt } | null>(null);
  const [panning, setPanning] = useState(false);
  const lastClick = useRef<{ id: string; t: number } | null>(null);
  const [editing, setEditing] = useState<{ id: string; text: string; error?: string } | null>(null);
  const frameRef = useRef(frame);
  frameRef.current = frame;

  /* ------------------------------ sizing ------------------------------ */
  useLayoutEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth || 800, h: el.clientHeight || 400 }));
    ro.observe(el);
    setSize({ w: el.clientWidth || 800, h: el.clientHeight || 400 });
    return () => ro.disconnect();
  }, []);

  const fit = () => {
    const b = unionBox(frameRef.current.bounds);
    const k = Math.max(0.15, Math.min(props.maxFit ?? 1.6, Math.min(size.w / b.w, size.h / b.h)));
    setView({ cx: b.x + b.w / 2, cy: b.y + b.h / 2, k });
  };
  // Fit when asked (fitKey) and, until the user pans or zooms, whenever the
  // canvas changes size (the first measurement arrives after mounting).
  const userMoved = useRef(false);
  const fittedKey = useRef<string | number | null>(null);
  useEffect(() => {
    if (fittedKey.current !== props.fitKey) {
      fittedKey.current = props.fitKey;
      userMoved.current = false;
    } else if (userMoved.current) return;
    fit();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.fitKey, props.maxFit, size.w, size.h]);

  /* --------------------------- coordinates ---------------------------- */
  const vb = { x: view.cx - size.w / 2 / view.k, y: view.cy - size.h / 2 / view.k, w: size.w / view.k, h: size.h / view.k };
  const toWorld = (clientX: number, clientY: number): Pt => {
    const r = svgRef.current!.getBoundingClientRect();
    const v = viewRef.current;
    return { x: v.cx + (clientX - r.left - r.width / 2) / v.k, y: v.cy + (clientY - r.top - r.height / 2) / v.k };
  };
  const toScreen = (p: Pt) => ({ x: (p.x - vb.x) * view.k, y: (p.y - vb.y) * view.k });

  const zoomAt = (factor: number, clientX?: number, clientY?: number) => {
    userMoved.current = true;
    setView((v) => {
      const k = Math.max(0.15, Math.min(4, v.k * factor));
      if (clientX === undefined || !svgRef.current) return { ...v, k };
      const r = svgRef.current.getBoundingClientRect();
      const ox = clientX - r.left - r.width / 2, oy = clientY! - r.top - r.height / 2;
      const wx = v.cx + ox / v.k, wy = v.cy + oy / v.k; // world point under the cursor stays put
      return { cx: wx - ox / k, cy: wy - oy / k, k };
    });
  };

  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      zoomAt(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0018)), e.clientX, e.clientY);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  /* ----------------------------- gestures ----------------------------- */
  const targetOf = (el: Element | null) => {
    const sign = el?.closest('[data-sign]');
    if (sign) return { sign: sign.getAttribute('data-sign')! };
    const n = el?.closest('[data-node]');
    if (n) return { node: n.getAttribute('data-node')! };
    const e = el?.closest('[data-edge]');
    if (e) return { edge: e.getAttribute('data-edge')! };
    return {};
  };
  const nodeUnder = (clientX: number, clientY: number): string | null => {
    const el = document.elementFromPoint(clientX, clientY);
    const n = el?.closest('[data-node]');
    return n ? n.getAttribute('data-node') : null;
  };
  const edgeCtx = (id: string) => frameRef.current.edges.find((x) => x.edge.id === id);
  const nodeCtx = (id: string) => frameRef.current.nodes.find((x) => x.node.id === id);

  const onPointerDown = (e: React.PointerEvent) => {
    if (editing) return;
    const t = targetOf(e.target as Element);
    const p = toWorld(e.clientX, e.clientY);
    const capture = () => {
      try {
        svgRef.current!.setPointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
    };
    // middle button, or left button on empty space: pan
    if (e.button === 1 || (e.button === 0 && !t.node && !t.edge && !t.sign)) {
      e.preventDefault();
      g.current = { kind: 'pan', sx: e.clientX, sy: e.clientY, v: viewRef.current, moved: false };
      setPanning(true);
      capture();
      return;
    }
    if (!interactive) return;
    if (t.sign && e.button === 0) {
      if (mode === 'build') props.onSignClick?.(t.sign);
      return;
    }
    const wantsWire = props.allowWire && (e.button === 2 || (e.button === 0 && props.wireMode));
    if (wantsWire) {
      e.preventDefault();
      if (t.node) {
        const n = nodeCtx(t.node)?.node;
        if (!n || n.kind === 'output') return;
        g.current = { kind: 'wire', src: { node: t.node }, from: { x: n.x, y: n.y }, to: p };
      } else if (t.edge) {
        const de = edgeCtx(t.edge);
        const at = de ? nearestOnEdge(de.ctx, de.edge, p).pt : p;
        g.current = { kind: 'wire', src: { edge: t.edge, at }, from: at, to: p };
      } else return;
      setWire({ from: (g.current as any).from, to: p });
      capture();
      return;
    }
    if (e.button !== 0) return;
    if (t.node) {
      const n = nodeCtx(t.node)?.node;
      if (!n) return;
      g.current = { kind: 'node', id: t.node, sx: e.clientX, sy: e.clientY, off: { x: p.x - n.x, y: p.y - n.y }, dragging: false, shift: e.shiftKey };
      capture();
    } else if (t.edge) {
      const de = edgeCtx(t.edge);
      const axis = de ? nearestOnEdge(de.ctx, de.edge, p).axis : 'y';
      g.current = { kind: 'edge', id: t.edge, sx: e.clientX, sy: e.clientY, axis, dragging: false, shift: e.shiftKey };
      capture();
    }
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const gs = g.current;
    if (!gs) return;
    if (gs.kind === 'pan') {
      const dx = e.clientX - gs.sx, dy = e.clientY - gs.sy;
      if (Math.hypot(dx, dy) > DRAG_PX) gs.moved = userMoved.current = true;
      setView({ ...gs.v, cx: gs.v.cx - dx / gs.v.k, cy: gs.v.cy - dy / gs.v.k });
      return;
    }
    const p = toWorld(e.clientX, e.clientY);
    if (gs.kind === 'wire') {
      gs.to = p;
      setWire({ from: gs.from, to: p });
      return;
    }
    if (!gs.dragging) {
      if (Math.hypot(e.clientX - gs.sx, e.clientY - gs.sy) < DRAG_PX) return;
      gs.dragging = true;
      props.onDragStart?.();
    }
    if (gs.kind === 'node') props.onNodeDrag?.(gs.id, { x: p.x - gs.off.x, y: p.y - gs.off.y });
    else props.onEdgeBend?.(gs.id, { axis: gs.axis, v: gs.axis === 'x' ? p.x : p.y });
  };

  const onPointerUp = (e: React.PointerEvent) => {
    const gs = g.current;
    g.current = null;
    setPanning(false);
    if (!gs) return;
    if (gs.kind === 'pan') {
      if (!gs.moved && e.button === 0) props.onBgClick?.();
      return;
    }
    if (gs.kind === 'wire') {
      setWire(null);
      const target = nodeUnder(e.clientX, e.clientY);
      if (target && !('node' in gs.src && gs.src.node === target)) props.onWire?.(gs.src, target);
      return;
    }
    if (gs.dragging) {
      props.onDragEnd?.();
      return;
    }
    if (gs.kind === 'node') {
      // our own double-click detection (pointer capture retargets native dblclick)
      const now = performance.now();
      const lc = lastClick.current;
      if (lc && lc.id === gs.id && now - lc.t < 380) {
        lastClick.current = null;
        const n = nodeCtx(gs.id)?.node;
        if (n?.kind === 'block' && props.onRename) setEditing({ id: n.id, text: toExpr(gainOf(n)) });
        return;
      }
      lastClick.current = { id: gs.id, t: now };
      props.onNodeClick?.(gs.id, gs.shift);
    } else props.onEdgeClick?.(gs.id, gs.shift);
  };

  /* ------------------------------ render ------------------------------ */
  const editNode = editing ? frame.nodes.find((x) => x.node.id === editing.id)?.node : undefined;
  const commitEdit = () => {
    if (!editing) return;
    const err = props.onRename?.(editing.id, editing.text) ?? null;
    if (err) setEditing({ ...editing, error: err });
    else setEditing(null);
  };

  return (
    <div ref={wrapRef} className={`canvas-wrap ${mode}`}>
      <svg
        ref={svgRef}
        className={`canvas ${mode} ${panning ? 'panning' : ''} ${props.wireMode ? 'wiremode' : ''}`}
        viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => {
          g.current = null;
          setWire(null);
          setPanning(false);
        }}
        onContextMenu={(e) => e.preventDefault()}
      >
        <defs>
          <marker id="arrow" viewBox="0 0 10 10" refX="9.5" refY="5" markerWidth="9" markerHeight="9" orient="auto-start-reverse" markerUnits="userSpaceOnUse">
            <path d="M0,1 L10,5 L0,9 z" className="arrowhead" />
          </marker>
          <pattern id="grid" width="20" height="20" patternUnits="userSpaceOnUse">
            <circle cx="1" cy="1" r="1" className="griddot" />
          </pattern>
        </defs>
        {mode === 'build' && <rect className="bg" x={vb.x} y={vb.y} width={vb.w} height={vb.h} fill="url(#grid)" />}
        {frame.edges.map((de) => (
          <EdgeView key={de.key} de={de} mode={mode} />
        ))}
        {frame.nodes.map((dn) => (
          <NodeView key={dn.node.id} dn={dn} />
        ))}
        {wire && <line className="wire-preview" x1={wire.from.x} y1={wire.from.y} x2={wire.to.x} y2={wire.to.y} />}
      </svg>

      {editing && editNode && (
        <div
          className="rename"
          style={{
            left: toScreen(editNode).x,
            top: toScreen(editNode).y,
            width: Math.max(110, nodeSize(editNode).w * view.k + 30),
          }}
        >
          <input
            autoFocus
            value={editing.text}
            spellCheck={false}
            aria-label="Block name"
            onChange={(e) => setEditing({ ...editing, text: e.target.value, error: undefined })}
            onFocus={(e) => e.currentTarget.select()}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commitEdit();
              if (e.key === 'Escape') setEditing(null);
              e.stopPropagation();
            }}
            onBlur={commitEdit}
          />
          {editing.error && <div className="rename-err">{editing.error}</div>}
        </div>
      )}

      <div className="zoom-ctl" onPointerDown={(e) => e.stopPropagation()}>
        <button className="icon" title="Zoom out" aria-label="Zoom out" onClick={() => zoomAt(1 / 1.25)}>
          −
        </button>
        <span className="zoom-pct">{Math.round(view.k * 100)}%</span>
        <button className="icon" title="Zoom in" aria-label="Zoom in" onClick={() => zoomAt(1.25)}>
          +
        </button>
        <button className="fit" title="Fit the whole diagram in view" onClick={fit}>
          Fit
        </button>
      </div>
    </div>
  );
}

function EdgeView({ de, mode }: { de: DrawEdge; mode: string }) {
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
        data-sign={e.id}
        className={`sign ${e.sign === -1 ? 'neg' : 'pos'} ${mode === 'build' ? 'clickable' : ''}`}
        x={bx}
        y={by}
        dy="0.35em"
        textAnchor="middle"
      >
        {e.sign === -1 ? '−' : '+'}
      </text>
    );
  }
  return (
    <g data-edge={e.id} className={`edge ${de.cls}`} opacity={de.opacity}>
      <path className="hit" d={d} />
      <path className="wire" d={d} markerEnd={arrow ? 'url(#arrow)' : undefined} />
      {sign}
    </g>
  );
}

function NodeView({ dn }: { dn: DrawNode }) {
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
    <g data-node={n.id} className={`node ${n.kind} ${dn.cls}`} opacity={dn.opacity} transform={tf}>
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
