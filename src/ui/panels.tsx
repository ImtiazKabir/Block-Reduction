import React, { useEffect, useMemo, useRef, useState } from 'react';
import { RULES, applyRule } from '../rules';
import { demoFor } from '../rules/demos';
import { layout } from '../model/layout';
import { Canvas } from './Canvas';
import { Anim, animTotal, frameAt, staticFrame } from './animate';
import { Rule } from '../rules/types';
import { Tex } from './Math';
import { listSaves, deleteSave, SaveEntry } from './storage';

/* --------------------------- rules list --------------------------- */

export function RulesPanel(props: {
  selected: number | null;
  active: number | null;
  hinted: number | null;
  onSelect: (id: number) => void;
  onDemo: (id: number) => void;
  onApply: () => void;
  canApply: boolean;
}) {
  const group = (title: string, rules: Rule[]) => (
    <div className="rule-group">
      <h4>{title}</h4>
      {rules.map((r) => {
        const open = props.selected === r.id;
        return (
          <div
            key={r.id}
            className={`rule ${open ? 'open' : ''} ${props.active === r.id ? 'active' : ''} ${props.hinted === r.id ? 'hinted' : ''}`}
          >
            <div className="rule-head">
              <button className="rule-title" onClick={() => props.onSelect(r.id)} aria-expanded={open}>
                <span className="rule-num">{r.id}</span>
                <span className="rule-name">{r.name}</span>
              </button>
              <button className="demo-btn" onClick={() => props.onDemo(r.id)} title={`Watch a short animation of rule ${r.id}`} aria-label={`Demo of rule ${r.id}`}>
                ▶ Demo
              </button>
            </div>
            {open && (
              <div className="rule-body">
                <p>{r.statement}</p>
                <div className="rule-formula">
                  <Tex tex={r.formula} />
                </div>
                <p className="rule-select">👉 {r.select}</p>
                <button className="primary" disabled={!props.canApply} onClick={props.onApply}>
                  Apply rule {r.id}
                </button>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
  const byId = (ids: number[]) => ids.map((i) => RULES.find((r) => r.id === i)!);
  return (
    <div className="rules-panel">
      {group('Reduction rules', byId([1, 2, 3]))}
      {group('Shifting & rearranging', byId([4, 5, 6, 7, 8, 9, 10]))}
    </div>
  );
}

/* ------------------------ class algorithm ------------------------- */

export const ALGO = [
  'Check for blocks connected in series and simplify.',
  'Check for blocks connected in parallel and simplify.',
  'Check for blocks connected in a feedback loop and simplify.',
  'If a take-off point is in the way, shift it towards the right or left.',
  'If a summing point is in the way, shift it towards the right or left.',
  'Repeat until the diagram is a single block.',
];

export function algoStep(ruleId: number | null): number | null {
  if (ruleId == null) return null;
  if (ruleId === 2) return 0;
  if (ruleId === 3) return 1;
  if (ruleId === 1) return 2;
  if (ruleId >= 4 && ruleId <= 7) return 3;
  return 4;
}

export function AlgorithmBox({ current, done }: { current: number | null; done: boolean }) {
  return (
    <ol className="algo">
      {ALGO.map((s, i) => (
        <li key={i} className={(done ? i === 5 : current === i) ? 'on' : ''}>
          {s}
        </li>
      ))}
    </ol>
  );
}

/* ----------------------------- modal ------------------------------ */

export function Modal({
  title,
  onClose,
  children,
  wide,
  boxRef,
  actions,
  full,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  wide?: boolean;
  boxRef?: React.Ref<HTMLDivElement>;
  actions?: React.ReactNode;
  full?: boolean;
}) {
  useEffect(() => {
    // in full screen, Esc belongs to the browser (it leaves full screen first)
    const k = (e: KeyboardEvent) => e.key === 'Escape' && !document.fullscreenElement && !document.querySelector('.modal.full') && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="modal-back" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={boxRef} className={`modal ${wide ? 'wide' : ''} ${full ? 'full' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head">
          <h3>{title}</h3>
          <div className="row">
            {actions}
            <button className="icon" onClick={onClose} aria-label="Close">
              ✕
            </button>
          </div>
        </div>
        {children}
      </div>
    </div>
  );
}

export function SaveDialog({ initial, onSave, onClose }: { initial: string; onSave: (name: string) => void; onClose: () => void }) {
  const [name, setName] = useState(initial);
  const exists = listSaves().some((s) => s.name === name.trim());
  return (
    <Modal title="Save circuit" onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) onSave(name.trim());
        }}
      >
        <label className="field">
          Name
          <input autoFocus value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
        </label>
        {exists && <p className="muted">A circuit with this name exists and will be replaced.</p>}
        <p className="muted">Saved in this browser. Use “Export file” to keep a copy or move it to another computer.</p>
        <div className="row end">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={!name.trim()}>
            Save
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function OpenDialog({
  onOpen,
  onImport,
  onClose,
}: {
  onOpen: (s: SaveEntry) => void;
  onImport: (f: File) => void;
  onClose: () => void;
}) {
  const [saves, setSaves] = useState(listSaves());
  const fileRef = useRef<HTMLInputElement>(null);
  return (
    <Modal title="Open circuit" onClose={onClose}>
      {saves.length === 0 ? (
        <p className="muted">No saved circuits in this browser yet.</p>
      ) : (
        <ul className="save-list">
          {saves.map((s) => (
            <li key={s.name}>
              <button className="save-open" onClick={() => onOpen(s)}>
                <strong>{s.name}</strong>
                <span className="muted">{new Date(s.savedAt).toLocaleString()}</span>
              </button>
              <button
                className="icon danger"
                aria-label={`Delete ${s.name}`}
                onClick={() => {
                  if (confirm(`Delete “${s.name}”? This cannot be undone.`)) {
                    deleteSave(s.name);
                    setSaves(listSaves());
                  }
                }}
              >
                🗑
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="row between">
        <button onClick={() => fileRef.current?.click()}>Import .json file…</button>
        <input
          ref={fileRef}
          type="file"
          accept=".json,application/json"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) onImport(f);
            e.target.value = '';
          }}
        />
        <button onClick={onClose}>Close</button>
      </div>
    </Modal>
  );
}

export function HelpDialog({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="How to use" onClose={onClose}>
      <div className="help">
        <h4>Build</h4>
        <ul>
          <li>Pick a <b>preset</b>, or add blocks, adders and take-off points from the toolbar (they appear in the middle of the view).</li>
          <li>
            <b>Left-drag</b> a part to move it, or a wire to reposition that wire. <b>Right-drag</b> from one part to another to connect them.
            Right-dragging from an element that already has an output, or from the middle of a wire, creates a take-off point automatically.
          </li>
          <li>Drop a new take-off point, block or adder <b>onto a wire</b> to insert it: the incoming side becomes its input, the outgoing side its output.</li>
          <li><b>Double-click</b> a block to rename it (G1, H2, K, 1/G …). Click a <b>+/−</b> sign next to an adder input to flip it.</li>
          <li><b>Mouse wheel</b> zooms, dragging empty space pans, and <b>Fit</b> shows the whole diagram. <b>Tidy layout</b> arranges it neatly.</li>
          <li>Press <b>Start reduction</b> when the diagram is complete.</li>
        </ul>
        <h4>Reduce</h4>
        <ul>
          <li>Pick a rule on the left, click the components it acts on, then press <b>Apply</b>.</li>
          <li>If the rule doesn’t fit, you’ll get an explanation of why.</li>
          <li>
            <b>Hint</b> highlights the next step of the class algorithm. <b>Auto step</b> performs it, <b>Auto play</b> runs to the end.
          </li>
          <li>Click any step in the list to go back to it. Undo/redo works too.</li>
          <li>
            You can drag parts and wires here too. With <b>Auto-tidy</b> on (header), each step is shown as it is and then tidied, one part at a time.
            With it off, the diagram stays as you arranged it; use <b>Tidy now</b> any time.
          </li>
        </ul>
        <h4>Display</h4>
        <ul>
          <li>
            <b>◐ B&amp;W</b> switches the diagram to black &amp; white. Highlights then use line styles instead of colour: thick outline = selected, extra-thick grey = in
            action, dashed = newly created, dotted = hint.
          </li>
        </ul>
        <h4>Keyboard</h4>
        <ul>
          <li>
            <kbd>Delete</kbd> removes the selection (build mode) · <kbd>Ctrl</kbd>+<kbd>Z</kbd> undo · <kbd>Esc</kbd> clears the selection
          </li>
        </ul>
      </div>
    </Modal>
  );
}

/* --------------------------- rule demo ---------------------------- */

const INTRO = 1100, HL = 1100, MORPH = 1500, SETTLE = 900, HOLD = 1800;
const CYCLE = INTRO + HL + MORPH + SETTLE + HOLD;
const PHASES: [string, number][] = [
  ['Before', INTRO],
  ['Rule in action', HL],
  ['Transforming', MORPH],
  ['Result', SETTLE + HOLD],
];
/** The moment shown when a phase is picked by hand. */
const PHASE_AT = [0, INTRO + HL * 0.6, INTRO + HL + MORPH * 0.5, INTRO + HL + MORPH + SETTLE];

export function DemoDialog({ ruleId, onClose }: { ruleId: number; onClose: () => void }) {
  const rule = RULES.find((r) => r.id === ruleId)!;
  const data = useMemo(() => {
    const demo = demoFor(ruleId);
    const out = applyRule(rule, demo.diagram, demo.sel);
    if (!out.ok) return null;
    const after = demo.arrange ? demo.arrange(out.result.diagram) : layout(out.result.diagram, demo.diagram);
    return { before: demo.diagram, after, result: out.result };
  }, [ruleId, rule]);

  const startRef = useRef(performance.now());
  const [elapsed, setElapsed] = useState(0);
  const [paused, setPaused] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  // real full screen when the browser allows it, otherwise fill the window
  const [native, setNative] = useState(false);
  const [filled, setFilled] = useState(false);
  const full = native || filled;

  useEffect(() => {
    const on = () => setNative(!!boxRef.current && document.fullscreenElement === boxRef.current);
    document.addEventListener('fullscreenchange', on);
    return () => {
      document.removeEventListener('fullscreenchange', on);
      if (document.fullscreenElement === boxRef.current) document.exitFullscreen().catch(() => {});
    };
  }, []);
  const toggleFull = () => {
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
      return;
    }
    if (filled) {
      setFilled(false);
      return;
    }
    const box = boxRef.current;
    if (!box?.requestFullscreen) return setFilled(true);
    // some embedded browsers accept the request but never go full screen
    const check = () => document.fullscreenElement !== box && setFilled(true);
    box.requestFullscreen().then(() => setTimeout(check, 400), () => setFilled(true));
    setTimeout(check, 1200);
  };
  const showPhase = (i: number) => {
    setPaused(true);
    setElapsed(PHASE_AT[i]);
  };
  const togglePlay = () => {
    if (paused) {
      startRef.current = performance.now() - elapsed;
      setPaused(false);
    } else setPaused(true);
  };

  useEffect(() => {
    if (paused) return;
    let raf = 0;
    const tick = () => {
      setElapsed((performance.now() - startRef.current) % CYCLE);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [paused]);

  // keys for presenting: F full screen, Space play/pause, ← → previous/next stage
  const keys = useRef({ toggleFull, togglePlay, showPhase, elapsed, filled });
  keys.current = { toggleFull, togglePlay, showPhase, elapsed, filled };
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      const K = keys.current;
      let a = 0;
      const cur = PHASES.findIndex(([, d]) => (a += d) > K.elapsed);
      if (e.key === 'Escape' && K.filled) K.toggleFull();
      else if (e.key === 'f' || e.key === 'F') K.toggleFull();
      else if (e.key === ' ') K.togglePlay();
      else if (e.key === 'ArrowRight') K.showPhase(Math.min(PHASES.length - 1, cur + 1));
      else if (e.key === 'ArrowLeft') K.showPhase(Math.max(0, cur - 1));
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, []);

  if (!data) return null;
  const anim: Anim = { from: data.before, to: data.after, result: data.result, ruleId, start: INTRO, hl: HL, morph: MORPH, settle: SETTLE };
  const frame =
    elapsed < INTRO ? staticFrame(data.before) : elapsed < INTRO + animTotal(anim) ? frameAt(anim, elapsed) : staticFrame(data.after);
  // keep the view steady across the whole loop
  frame.bounds = [data.before, data.after];

  let acc = 0;
  const phase = PHASES.findIndex(([, d]) => (acc += d) > elapsed);

  return (
    <Modal
      title={`Rule ${rule.id}: ${rule.name}`}
      onClose={onClose}
      wide
      boxRef={boxRef}
      full={full}
      actions={
        <button className="icon" onClick={toggleFull} title={full ? 'Exit full screen (Esc)' : 'Full screen (F)'} aria-label={full ? 'Exit full screen' : 'Full screen'}>
          {full ? '⤡' : '⤢'}
        </button>
      }
    >
      <p className="demo-statement">{rule.statement}</p>
      <div className="demo-phases" aria-live="polite">
        {PHASES.map(([label], i) => (
          <button key={label} className={i === phase ? 'on' : ''} onClick={() => showPhase(i)} title="Show this stage and pause">
            {label}
          </button>
        ))}
      </div>
      <div className="demo-canvas">
        <Canvas frame={frame} mode="reduce" fitKey={ruleId} interactive={false} maxFit={full ? 3 : 1.6} />
      </div>
      <div className={`demo-explain ${phase >= 2 ? 'show' : ''}`}>
        <p>{data.result.explanation}</p>
        {data.result.latex && <Tex tex={data.result.latex} display />}
      </div>
      <div className="row between">
        <span className="rule-formula demo-formula">
          <Tex tex={rule.formula} />
        </span>
        <div className="row">
          <button onClick={togglePlay} title="Play / pause (Space)">
            {paused ? '▶ Play' : '❚❚ Pause'}
          </button>
          <button
            onClick={() => {
              startRef.current = performance.now();
              setElapsed(0);
              setPaused(false);
            }}
          >
            ⟲ Replay
          </button>
          <button className="primary" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </Modal>
  );
}
