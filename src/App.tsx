import { useEffect, useMemo, useRef, useState } from 'react';
import { Diagram, Selection, emptySelection, node, findNode, isReduced, finalGain, cloneDiagram, deserialize } from './model/graph';
import { parseExpr, toExpr, toLatex, equals, Rational } from './model/algebra';
import { validate } from './model/validate';
import { transferFunction } from './model/solve';
import { layout } from './model/layout';
import { RULES, applyRule, ruleById } from './rules';
import { StepResult } from './rules/types';
import { nextMove, Move } from './solver/auto';
import { PRESETS } from './presets';
import { Canvas } from './ui/Canvas';
import { Anim, Cls, Frame, animTotal, frameAt, staticFrame } from './ui/animate';
import { Tex } from './ui/Math';
import { RulesPanel, AlgorithmBox, algoStep, SaveDialog, OpenDialog, HelpDialog, DemoDialog } from './ui/panels';
import { addPart, connect, splitEdge, deleteItems, moveNode } from './ui/editorOps';
import { saveAs, autosave, loadAutosave, readShareHash, shareUrl, downloadJson, readJsonFile } from './ui/storage';
import { Pt } from './model/geometry';
import { computerSolution, finish, downloadSolutionPdf, Solution } from './pdf/solution';

type Mode = 'build' | 'reduce';
interface Hist {
  d: Diagram;
  step?: { ruleId: number; result: StepResult; auto: boolean };
}
interface Msg {
  kind: 'info' | 'error' | 'success';
  text: string;
  notes?: string[];
}

const toggle = (arr: string[], id: string) => (arr.includes(id) ? arr.filter((x) => x !== id) : [...arr, id]);

export default function App() {
  const initial = useMemo(() => {
    const shared = readShareHash();
    if (shared) {
      history.replaceState(null, '', window.location.pathname + window.location.search);
      return { ...shared, fromShare: true };
    }
    const a = loadAutosave();
    if (a) return { ...a, fromShare: false };
    return { d: PRESETS[0].build(), name: PRESETS[0].name, fromShare: false };
  }, []);

  const [mode, setMode] = useState<Mode>('build');
  const [draft, setDraftState] = useState<Diagram>(initial.d);
  const draftRef = useRef<Diagram>(initial.d);
  const setDraft = (d: Diagram) => {
    draftRef.current = d;
    setDraftState(d);
  };
  const [name, setName] = useState(initial.name);
  const [past, setPast] = useState<Diagram[]>([]);
  const [tool, setTool] = useState<'select' | 'wire'>('select');
  const [bsel, setBsel] = useState<Selection>(emptySelection());
  const [wire, setWireState] = useState<{ from: string; p0: Pt; p: Pt } | null>(null);
  const wireRef = useRef<{ from: string; p0: Pt; p: Pt } | null>(null);
  const setWire = (w: { from: string; p0: Pt; p: Pt } | null) => {
    wireRef.current = w;
    setWireState(w);
  };
  const dragRef = useRef<{ id: string; off: Pt; moved: boolean; base: Diagram } | null>(null);
  const [buildMsg, setBuildMsg] = useState<Msg | null>(initial.fromShare ? { kind: 'info', text: `Loaded shared circuit “${initial.name}”.` } : null);
  const [gainText, setGainText] = useState('');
  const gainRef = useRef<HTMLInputElement>(null);

  const [hist, setHist] = useState<Hist[]>([]);
  const [pos, setPos] = useState(0);
  const [ruleId, setRuleId] = useState<number | null>(null);
  const [rsel, setRsel] = useState<Selection>(emptySelection());
  const [msg, setMsg] = useState<Msg | null>(null);
  const [anim, setAnim] = useState<Anim | null>(null);
  const [now, setNow] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [hint, setHint] = useState<Move | null>(null);
  const [relayout, setRelayout] = useState(true);
  const [showAnswer, setShowAnswer] = useState(false);
  const [modal, setModal] = useState<null | 'open' | 'save' | 'help'>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [demoRule, setDemoRule] = useState<number | null>(null);
  const [bw, setBw] = useState<boolean>(() => {
    try {
      return localStorage.getItem('bdr.bw') === '1';
    } catch {
      return false;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem('bdr.bw', bw ? '1' : '0');
    } catch {
      /* ignore */
    }
  }, [bw]);

  const current = hist[pos]?.d ?? draft;

  /* --------------------------- autosave --------------------------- */
  useEffect(() => {
    const t = setTimeout(() => autosave(draft, name), 400);
    return () => clearTimeout(t);
  }, [draft, name]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2500);
    return () => clearTimeout(t);
  }, [toast]);

  /* ------------------------- build helpers ------------------------ */
  const commit = (d: Diagram) => {
    const prev = draftRef.current;
    setPast((p) => [...p.slice(-80), prev]);
    setDraft(d);
  };

  const undoBuild = () => {
    setPast((p) => {
      if (!p.length) return p;
      setDraft(p[p.length - 1]);
      setBsel(emptySelection());
      return p.slice(0, -1);
    });
  };

  const selectedBlock = bsel.nodes.length === 1 && bsel.edges.length === 0 ? findNode(draft, bsel.nodes[0]) : undefined;
  const selectedEdge = bsel.edges.length === 1 && bsel.nodes.length === 0 ? draft.edges.find((e) => e.id === bsel.edges[0]) : undefined;

  useEffect(() => {
    if (selectedBlock?.kind === 'block') setGainText(toExpr(selectedBlock.gain!));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedBlock?.id, selectedBlock?.gain]);

  const applyGain = () => {
    if (!selectedBlock || selectedBlock.kind !== 'block') return;
    try {
      const g = parseExpr(gainText);
      if (equals(g, selectedBlock.gain!)) return;
      const d = cloneDiagram(draft);
      node(d, selectedBlock.id).gain = g;
      commit(d);
      setBuildMsg(null);
    } catch (e: any) {
      setBuildMsg({ kind: 'error', text: `Gain “${gainText}”: ${e.message}` });
    }
  };

  const addAt = (kind: 'block' | 'summer' | 'takeoff') => {
    const xs = draft.nodes.map((n) => n.x), ys = draft.nodes.map((n) => n.y);
    const at = { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: Math.max(...ys) + 80 };
    const { d, id } = addPart(draft, kind, at);
    commit(d);
    setBsel({ nodes: [id], edges: [] });
    setTool('select');
  };

  const deleteSel = () => {
    if (!bsel.nodes.length && !bsel.edges.length) return;
    commit(deleteItems(draft, bsel.nodes, bsel.edges));
    setBsel(emptySelection());
  };

  const loadDraft = (d: Diagram, n: string, thenReduce = false) => {
    setPast((p) => [...p, draft]);
    setDraft(d);
    setName(n);
    setBsel(emptySelection());
    setBuildMsg(null);
    if (thenReduce) startReduce(d);
    else setMode('build');
  };

  /* --------------------------- reduction -------------------------- */
  const startReduce = (d: Diagram = draft) => {
    const errs = validate(d);
    if (errs.length) {
      setMode('build');
      setBuildMsg({ kind: 'error', text: 'The diagram is not ready to reduce:', notes: errs });
      return;
    }
    setHist([{ d }]);
    setPos(0);
    setRsel(emptySelection());
    setRuleId(null);
    setHint(null);
    setAnim(null);
    setPlaying(false);
    setShowAnswer(false);
    setMsg({ kind: 'info', text: 'Choose a rule on the left, click the components it applies to, then press Apply. Or press Hint / Auto step.' });
    setMode('reduce');
  };

  const answer: Rational | null = useMemo(() => {
    if (!hist.length) return null;
    try {
      return transferFunction(hist[0].d);
    } catch {
      return null;
    }
  }, [hist[0]?.d]);

  const reduced = mode === 'reduce' && isReduced(current);

  const finishAnim = () => setAnim(null);

  const doMove = (rid: number, sel: Selection, auto: boolean): boolean => {
    if (anim) return false;
    const rule = ruleById(rid);
    const out = applyRule(rule, current, sel);
    if (!out.ok) {
      setMsg({ kind: 'error', text: out.reason });
      setPlaying(false);
      return false;
    }
    const r = out.result;
    const next = relayout ? layout(r.diagram, current) : r.diagram;
    setHist((h) => [...h.slice(0, pos + 1), { d: next, step: { ruleId: rid, result: r, auto } }]);
    setPos(pos + 1);
    setRsel(emptySelection());
    setHint(null);
    setRuleId(rid);
    const k = 1 / speed;
    setAnim({ from: current, to: next, result: r, ruleId: rid, start: performance.now(), hl: 800 * k, morph: 1200 * k, settle: 700 * k });
    setMsg({ kind: 'success', text: r.explanation, notes: r.notes });
    return true;
  };

  // animation clock
  useEffect(() => {
    if (!anim) return;
    let raf = 0;
    const tick = () => {
      const t = performance.now();
      setNow(t);
      if (t - anim.start >= animTotal(anim)) finishAnim();
      else raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [anim]);

  const autoStep = (): boolean => {
    if (reduced) {
      setPlaying(false);
      return false;
    }
    const m = nextMove(current);
    if (!m) {
      setMsg({ kind: 'error', text: 'The automatic solver could not find a further step from here (try undoing a few steps).' });
      setPlaying(false);
      return false;
    }
    return doMove(m.rule.id, m.sel, true);
  };

  // auto play loop
  useEffect(() => {
    if (!playing || anim || mode !== 'reduce') return;
    if (reduced) {
      setPlaying(false);
      return;
    }
    const t = setTimeout(() => autoStep(), 250 / speed);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, anim, pos, mode]);

  const showHint = () => {
    const m = nextMove(current);
    if (!m) {
      setMsg({ kind: 'info', text: reduced ? 'Already reduced to a single block.' : 'No hint available from here.' });
      return;
    }
    setHint(m);
    setRuleId(m.rule.id);
    setRsel(m.sel);
    setMsg({
      kind: 'info',
      text: `Hint (algorithm step ${algoStep(m.rule.id)! + 1}): use Rule ${m.rule.id}, ${m.rule.name.toLowerCase()}, on the highlighted components. Press Apply to do it.`,
    });
  };

  const jumpTo = (i: number) => {
    if (anim) setAnim(null);
    setPlaying(false);
    setPos(i);
    setRsel(emptySelection());
    setHint(null);
    const st = hist[i]?.step;
    setMsg(st ? { kind: 'info', text: st.result.explanation, notes: st.result.notes } : { kind: 'info', text: 'Original diagram.' });
  };

  /* ---------------------------- keyboard -------------------------- */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || modal || demoRule) return;
      if (e.key === 'Escape') {
        setBsel(emptySelection());
        setRsel(emptySelection());
        setWire(null);
      }
      if (mode === 'build') {
        if (e.key === 'Delete' || e.key === 'Backspace') {
          e.preventDefault();
          deleteSel();
        }
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
          e.preventDefault();
          undoBuild();
        }
        if (e.key === 'w') setTool((t) => (t === 'wire' ? 'select' : 'wire'));
      } else {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
          e.preventDefault();
          if (pos > 0) jumpTo(pos - 1);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  /* ----------------------------- frames --------------------------- */
  const frame: Frame = useMemo(() => {
    if (mode === 'build') {
      const nodes: Record<string, Cls> = {};
      const edges: Record<string, Cls> = {};
      bsel.nodes.forEach((id) => (nodes[id] = 'sel'));
      bsel.edges.forEach((id) => (edges[id] = 'sel'));
      if (wire) nodes[wire.from] = 'sel';
      return staticFrame(draft, { nodes, edges });
    }
    if (anim) return frameAt(anim, now);
    const nodes: Record<string, Cls> = {};
    const edges: Record<string, Cls> = {};
    if (hint) {
      hint.sel.nodes.forEach((id) => (nodes[id] = 'hint'));
      hint.sel.edges.forEach((id) => (edges[id] = 'hint'));
    }
    rsel.nodes.forEach((id) => (nodes[id] = nodes[id] === 'hint' ? 'hint' : 'sel'));
    rsel.edges.forEach((id) => (edges[id] = edges[id] === 'hint' ? 'hint' : 'sel'));
    return staticFrame(current, { nodes, edges });
  }, [mode, draft, bsel, wire, anim, now, hint, rsel, current]);

  /* ------------------------ canvas handlers ----------------------- */
  const capture = (e: React.PointerEvent) => {
    try {
      ((e.currentTarget as SVGElement).ownerSVGElement ?? (e.currentTarget as Element)).setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
  };

  const buildHandlers = {
    onNodeDown: (id: string, e: React.PointerEvent, p: Pt) => {
      const n = node(draft, id);
      if (tool === 'wire') {
        capture(e);
        if (n.kind === 'output') {
          setBuildMsg({ kind: 'error', text: 'C is the output; start the wire from the element that feeds it.' });
          return;
        }
        setWire({ from: id, p0: { x: n.x, y: n.y }, p });
        return;
      }
      if (e.shiftKey) setBsel((s) => ({ ...s, nodes: toggle(s.nodes, id) }));
      else if (!bsel.nodes.includes(id)) setBsel({ nodes: [id], edges: [] });
      dragRef.current = { id, off: { x: p.x - n.x, y: p.y - n.y }, moved: false, base: draft };
    },
    onEdgeDown: (id: string, e: React.PointerEvent, p: Pt) => {
      e.stopPropagation();
      if (tool === 'wire') {
        capture(e);
        const { d, id: t } = splitEdge(draft, id, p);
        commit(d);
        const tn = node(d, t);
        setWire({ from: t, p0: { x: tn.x, y: tn.y }, p });
        return;
      }
      if (e.shiftKey) setBsel((s) => ({ ...s, edges: toggle(s.edges, id) }));
      else setBsel({ nodes: [], edges: [id] });
    },
    onBgDown: () => {
      setBsel(emptySelection());
    },
    onMove: (_e: React.PointerEvent, p: Pt) => {
      const dr = dragRef.current;
      if (dr) {
        const target = { x: p.x - dr.off.x, y: p.y - dr.off.y };
        const n = findNode(draft, dr.id);
        if (!n) return;
        if (!dr.moved && Math.hypot(target.x - n.x, target.y - n.y) < 4) return;
        dr.moved = true;
        setDraft(moveNode(draft, dr.id, target));
      } else if (wireRef.current) setWire({ ...wireRef.current, p });
    },
    onUp: (_e: React.PointerEvent, _p: Pt, nodeId: string | null) => {
      const dr = dragRef.current;
      if (dr) {
        if (dr.moved) setPast((ps) => [...ps.slice(-80), dr.base]);
        dragRef.current = null;
      }
      const w = wireRef.current;
      if (w) {
        if (nodeId && nodeId !== w.from) {
          const r = connect(draftRef.current, w.from, nodeId);
          if ('error' in r) setBuildMsg({ kind: 'error', text: r.error });
          else {
            commit(r.d);
            setBuildMsg(null);
          }
        }
        setWire(null);
      }
    },
    onSignClick: (edgeId: string) => {
      const d = cloneDiagram(draft);
      const e = d.edges.find((x) => x.id === edgeId)!;
      e.sign = e.sign === -1 ? 1 : -1;
      commit(d);
    },
    onNodeDouble: (id: string) => {
      if (node(draft, id).kind === 'block') {
        setBsel({ nodes: [id], edges: [] });
        setTimeout(() => gainRef.current?.select(), 30);
      }
    },
  };

  const reduceHandlers = {
    onNodeDown: (id: string) => {
      if (anim) return;
      setHint(null);
      const n = node(current, id);
      if (n.kind === 'input' || n.kind === 'output') return;
      setRsel((s) => ({ ...s, nodes: toggle(s.nodes, id) }));
    },
    onEdgeDown: (id: string, e: React.PointerEvent) => {
      e.stopPropagation();
      if (anim) return;
      setHint(null);
      setRsel((s) => ({ ...s, edges: toggle(s.edges, id) }));
    },
    onBgDown: () => {
      setRsel(emptySelection());
      setHint(null);
    },
  };

  const validation = useMemo(() => (mode === 'build' ? validate(draft) : []), [draft, mode]);

  /* ------------------------------ files --------------------------- */
  const onShare = async () => {
    const url = shareUrl(draft, name);
    try {
      await navigator.clipboard.writeText(url);
      setToast('Share link copied to clipboard');
    } catch {
      prompt('Copy this link:', url);
    }
  };

  /** The student's own completed path if there is one, otherwise the computer's. */
  const makeSolution = (): Solution | null => {
    if (mode === 'reduce' && hist.length) {
      const last = hist[hist.length - 1].d;
      if (hist.length > 1 && isReduced(last)) {
        const steps = hist.slice(1).map((h, i) => ({ ...h.step!, before: hist[i].d, after: h.d }));
        return finish(name, hist[0].d, steps, steps.some((x) => !x.auto) ? 'student' : 'computer');
      }
      return computerSolution(hist[0].d, name);
    }
    const errs = validate(draft);
    if (errs.length) {
      setBuildMsg({ kind: 'error', text: 'Finish the diagram before downloading a solution:', notes: errs });
      return null;
    }
    return computerSolution(draft, name);
  };

  const onSolutionPdf = async () => {
    if (pdfBusy) return;
    const sol = makeSolution();
    if (!sol) return;
    setPdfBusy(true);
    setToast('Preparing solution PDF…');
    try {
      await downloadSolutionPdf(sol, { bw });
      setToast('Solution PDF downloaded');
    } catch (e: any) {
      setToast(`Could not create the PDF: ${e.message}`);
    } finally {
      setPdfBusy(false);
    }
  };

  const activeRule = anim?.ruleId ?? null;
  const curAlgo = anim ? algoStep(anim.ruleId) : hint ? algoStep(hint.rule.id) : null;
  const steps = hist.slice(1);
  const fg = reduced ? finalGain(current) : null;

  return (
    <div className={`app ${mode} ${bw ? 'bw' : ''}`}>
      <header className="top">
        <div className="brand">
          <svg viewBox="0 0 40 24" className="logo" aria-hidden>
            <rect x="1" y="5" width="14" height="14" rx="2" />
            <path d="M15 12h8" />
            <circle cx="29" cy="12" r="6" />
            <path d="M35 12h4" />
          </svg>
          <div>
            <h1>Block Diagram Reduction</h1>
            <span className="muted">{name}</span>
          </div>
        </div>
        <nav className="tabs" role="tablist">
          <button role="tab" aria-selected={mode === 'build'} className={mode === 'build' ? 'on' : ''} onClick={() => { setPlaying(false); setAnim(null); setMode('build'); }}>
            1 · Build
          </button>
          <button role="tab" aria-selected={mode === 'reduce'} className={mode === 'reduce' ? 'on' : ''} onClick={() => (mode === 'reduce' ? null : startReduce())}>
            2 · Reduce
          </button>
        </nav>
        <div className="top-actions">
          <select
            aria-label="Load a preset"
            value=""
            onChange={(e) => {
              const p = PRESETS.find((x) => x.key === e.target.value);
              if (p) loadDraft(p.build(), p.name, true);
            }}
          >
            <option value="">Presets…</option>
            {(['Basic', 'Intermediate', 'Advanced'] as const).map((lvl) => (
              <optgroup key={lvl} label={lvl}>
                {PRESETS.filter((p) => p.level === lvl).map((p) => (
                  <option key={p.key} value={p.key}>
                    {p.name}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
          <button onClick={() => setModal('save')}>Save</button>
          <button onClick={() => setModal('open')}>Open</button>
          <button onClick={() => downloadJson(draft, name)} title="Download the circuit as a .json file">
            Export file
          </button>
          <button onClick={onSolutionPdf} disabled={pdfBusy} title="Download a worked solution as a PDF (your own steps if you finished the reduction, otherwise the computer's)">
            {pdfBusy ? 'Preparing…' : '📄 Solution PDF'}
          </button>
          <button onClick={onShare} title="Copy a link containing this circuit">
            Share link
          </button>
          <button
            className={bw ? 'on' : ''}
            aria-pressed={bw}
            onClick={() => setBw(!bw)}
            title="Show the diagram in black & white (greyscale) — good for projectors and printing"
          >
            {bw ? '◐ B&W on' : '◐ B&W'}
          </button>
          <button className="icon" onClick={() => setModal('help')} aria-label="Help">
            ?
          </button>
        </div>
      </header>

      {mode === 'build' ? (
        <main className="layout">
          <aside className="side left">
            <section>
              <h3>Add components</h3>
              <div className="palette">
                <button onClick={() => addAt('block')}>
                  <span className="pi pi-block" /> Block
                </button>
                <button onClick={() => addAt('summer')}>
                  <span className="pi pi-sum" /> Adder
                </button>
                <button onClick={() => addAt('takeoff')}>
                  <span className="pi pi-dot" /> Take-off
                </button>
              </div>
              <h3>Tool</h3>
              <div className="seg">
                <button className={tool === 'select' ? 'on' : ''} onClick={() => setTool('select')}>
                  Move / select
                </button>
                <button className={tool === 'wire' ? 'on' : ''} onClick={() => setTool('wire')}>
                  Wire (W)
                </button>
              </div>
              <p className="muted small">
                {tool === 'wire'
                  ? 'Drag from an element (or from the middle of a wire) to the element it should feed.'
                  : 'Drag to move. Shift-click to select several. Double-click a block to rename it.'}
              </p>
            </section>
            <section>
              <h3>Selection</h3>
              {selectedBlock?.kind === 'block' ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    applyGain();
                  }}
                >
                  <label className="field">
                    Block gain
                    <input ref={gainRef} value={gainText} onChange={(e) => setGainText(e.target.value)} onBlur={applyGain} spellCheck={false} />
                  </label>
                  <p className="muted small">Capital letters with optional numbers: G, G1, H2, K. Expressions like 2G or 1/H also work.</p>
                </form>
              ) : selectedEdge && findNode(draft, selectedEdge.to)?.kind === 'summer' ? (
                <div className="field">
                  Sign at the adder
                  <div className="seg">
                    {([1, -1] as const).map((s) => (
                      <button
                        key={s}
                        className={(selectedEdge.sign ?? 1) === s ? 'on' : ''}
                        onClick={() => {
                          const d = cloneDiagram(draft);
                          d.edges.find((x) => x.id === selectedEdge.id)!.sign = s;
                          commit(d);
                        }}
                      >
                        {s === 1 ? '+ plus' : '− minus'}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <p className="muted small">{bsel.nodes.length + bsel.edges.length ? `${bsel.nodes.length + bsel.edges.length} item(s) selected.` : 'Nothing selected.'}</p>
              )}
              <div className="row wrap">
                <button disabled={!bsel.nodes.length && !bsel.edges.length} onClick={deleteSel}>
                  Delete
                </button>
                <button disabled={!past.length} onClick={undoBuild}>
                  Undo
                </button>
                <button onClick={() => commit(layout(draft))}>Tidy layout</button>
                <button
                  onClick={() => {
                    if (confirm('Clear the whole diagram?')) {
                      commit({ seq: draft.seq, nodes: draft.nodes.filter((n) => n.kind === 'input' || n.kind === 'output'), edges: [] });
                      setName('Untitled circuit');
                    }
                  }}
                >
                  Clear
                </button>
              </div>
            </section>
          </aside>
          <section className="stage">
            <div className="stage-bar">
              {buildMsg ? (
                <div className={`msg ${buildMsg.kind}`}>
                  {buildMsg.text}
                  {buildMsg.notes && (
                    <ul>
                      {buildMsg.notes.map((n, i) => (
                        <li key={i}>{n}</li>
                      ))}
                    </ul>
                  )}
                </div>
              ) : validation.length ? (
                <div className="msg info">
                  Still to do: {validation[0]}
                  {validation.length > 1 ? ` (+${validation.length - 1} more)` : ''}
                </div>
              ) : (
                <div className="msg success">The diagram is complete. Press “Start reduction”.</div>
              )}
            </div>
            <Canvas frame={frame} mode="build" {...buildHandlers} wire={wire ? { from: wire.p0, to: wire.p } : null} minView={{ w: 560, h: 300 }} />
            <div className="stage-foot">
              <button className="primary big" onClick={() => startReduce()}>
                Start reduction ▶
              </button>
            </div>
          </section>
        </main>
      ) : (
        <main className="layout">
          <aside className="side left">
            <RulesPanel
              selected={ruleId}
              active={activeRule}
              hinted={hint?.rule.id ?? null}
              onSelect={(id) => setRuleId(ruleId === id ? null : id)}
              onDemo={(id) => {
                setPlaying(false);
                setDemoRule(id);
              }}
              onApply={() => ruleId && doMove(ruleId, rsel, false)}
              canApply={!!ruleId && !anim && !reduced}
            />
          </aside>
          <section className="stage">
            <div className="stage-bar">
              {msg && (
                <div className={`msg ${msg.kind}`} aria-live="polite">
                  {msg.text}
                  {msg.notes && msg.notes.length > 0 && (
                    <ul>
                      {msg.notes.map((n, i) => (
                        <li key={i}>{n}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
              {hist[pos]?.step?.result.latex && !reduced && (
                <div className="step-formula">
                  <Tex tex={hist[pos].step!.result.latex!} />
                </div>
              )}
            </div>
            <Canvas frame={frame} mode="reduce" {...reduceHandlers} />
            <div className="legend" aria-hidden>
              <span><i className="l-sel" /> selected</span>
              <span><i className="l-hl" /> in action</span>
              <span><i className="l-new" /> newly created</span>
              <span><i className="l-hint" /> hint</span>
            </div>
            <div className="stage-foot">
              <span className="muted small">
                {ruleId ? `Rule ${ruleId}: ${RULES.find((r) => r.id === ruleId)!.select}` : 'Pick a rule on the left.'}{' '}
                {rsel.nodes.length + rsel.edges.length > 0 && `(${rsel.nodes.length + rsel.edges.length} selected)`}
              </span>
              <div className="row">
                <button disabled={!rsel.nodes.length && !rsel.edges.length} onClick={() => setRsel(emptySelection())}>
                  Clear selection
                </button>
                <button className="primary" disabled={!ruleId || !!anim || reduced} onClick={() => ruleId && doMove(ruleId, rsel, false)}>
                  Apply {ruleId ? `rule ${ruleId}` : 'rule'}
                </button>
              </div>
            </div>
          </section>
          <aside className="side right">
            <section>
              <h3>Computer</h3>
              <div className="row wrap">
                <button disabled={!!anim || reduced} onClick={showHint}>
                  💡 Hint
                </button>
                <button disabled={!!anim || reduced} onClick={() => autoStep()}>
                  Auto step
                </button>
                <button className={playing ? 'on' : 'primary'} disabled={reduced && !playing} onClick={() => setPlaying(!playing)}>
                  {playing ? '❚❚ Pause' : '▶ Auto play'}
                </button>
              </div>
              <label className="field inline">
                Speed
                <input type="range" min={0.25} max={3} step={0.25} value={speed} onChange={(e) => setSpeed(parseFloat(e.target.value))} />
                <span className="muted">{speed}×</span>
              </label>
              <label className="check">
                <input type="checkbox" checked={relayout} onChange={(e) => setRelayout(e.target.checked)} /> Re-arrange the layout after each step
              </label>
            </section>
            <section>
              <h3>Algorithm (from class)</h3>
              <AlgorithmBox current={curAlgo} done={reduced} />
            </section>
            <section className="steps">
              <div className="row between">
                <h3>Steps</h3>
                <div className="row">
                  <button className="icon" disabled={pos === 0} onClick={() => jumpTo(pos - 1)} title="Undo step" aria-label="Undo step">
                    ↶
                  </button>
                  <button className="icon" disabled={pos >= hist.length - 1} onClick={() => jumpTo(pos + 1)} title="Redo step" aria-label="Redo step">
                    ↷
                  </button>
                  <button className="icon" disabled={pos === 0} onClick={() => jumpTo(0)} title="Restart" aria-label="Restart">
                    ⟲
                  </button>
                </div>
              </div>
              <ol className="step-list">
                <li className={pos === 0 ? 'on' : ''} onClick={() => jumpTo(0)}>
                  <span className="badge">0</span> Original diagram
                </li>
                {steps.map((h, i) => (
                  <li key={i} className={`${pos === i + 1 ? 'on' : ''} ${i + 1 > pos ? 'future' : ''}`} onClick={() => jumpTo(i + 1)}>
                    <span className="badge">{i + 1}</span>
                    <span>
                      <b>Rule {h.step!.ruleId}</b> · {ruleById(h.step!.ruleId).short}
                      {h.step!.auto && <span className="tag">auto</span>}
                    </span>
                  </li>
                ))}
              </ol>
            </section>
            <section className={`result ${reduced ? 'done' : ''}`}>
              <h3>Result</h3>
              {reduced && fg ? (
                <>
                  <div className="tf">
                    <Tex tex={`\\dfrac{C}{R} = ${toLatex(fg)}`} display />
                  </div>
                  {answer &&
                    (equals(answer, fg) ? (
                      <p className="ok">✓ Reduced to a single block in {pos} step{pos === 1 ? '' : 's'}. Matches the transfer function computed independently.</p>
                    ) : (
                      <p className="bad">✗ This does not match the independently computed transfer function.</p>
                    ))}
                  <button className="primary" disabled={pdfBusy} onClick={onSolutionPdf}>
                    📄 Download worked solution (PDF)
                  </button>
                </>
              ) : (
                <>
                  <p className="muted small">Keep reducing until only one block remains between R and C.</p>
                  <button onClick={() => setShowAnswer(!showAnswer)}>{showAnswer ? 'Hide' : 'Show'} expected answer</button>
                  {showAnswer && answer && (
                    <div className="tf">
                      <Tex tex={`\\dfrac{C}{R} = ${toLatex(answer)}`} display />
                    </div>
                  )}
                </>
              )}
            </section>
          </aside>
        </main>
      )}

      {modal === 'save' && (
        <SaveDialog
          initial={name}
          onClose={() => setModal(null)}
          onSave={(n) => {
            if (saveAs(n, draft)) {
              setName(n);
              setToast(`Saved “${n}”`);
            } else setToast('Could not save (browser storage unavailable)');
            setModal(null);
          }}
        />
      )}
      {modal === 'open' && (
        <OpenDialog
          onClose={() => setModal(null)}
          onOpen={(s) => {
            try {
              loadDraft(deserialize(s.data), s.name);
              setModal(null);
              setToast(`Opened “${s.name}”`);
            } catch (e: any) {
              setToast(`Could not open: ${e.message}`);
            }
          }}
          onImport={async (f) => {
            try {
              const r = await readJsonFile(f);
              loadDraft(r.d, r.name);
              setModal(null);
              setToast(`Imported “${r.name}”`);
            } catch (e: any) {
              setToast(`Import failed: ${e.message}`);
            }
          }}
        />
      )}
      {modal === 'help' && <HelpDialog onClose={() => setModal(null)} />}
      {demoRule != null && <DemoDialog ruleId={demoRule} onClose={() => setDemoRule(null)} />}
      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
