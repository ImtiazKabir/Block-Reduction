import React, { useRef, useState } from 'react';
import { RULES } from '../rules';
import { Rule } from '../rules/types';
import { Tex } from './Math';
import { listSaves, deleteSave, SaveEntry } from './storage';

/* --------------------------- rules list --------------------------- */

export function RulesPanel(props: {
  selected: number | null;
  active: number | null;
  hinted: number | null;
  onSelect: (id: number) => void;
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
            <button className="rule-head" onClick={() => props.onSelect(r.id)} aria-expanded={open}>
              <span className="rule-num">{r.id}</span>
              <span className="rule-name">{r.name}</span>
            </button>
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

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="modal-back" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-label={title}>
        <div className="modal-head">
          <h3>{title}</h3>
          <button className="icon" onClick={onClose} aria-label="Close">
            ✕
          </button>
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
          <li>Pick a <b>preset</b>, or add blocks, adders and take-off points from the toolbar.</li>
          <li>
            Choose <b>Wire</b>, then drag from one element to another to connect them. Dragging from an element that already has an output, or
            from the middle of a wire, creates a take-off point automatically.
          </li>
          <li>Click a <b>+/−</b> sign next to an adder input to flip it. Double-click a block to rename it (G1, H2, K, 1/G …).</li>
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
