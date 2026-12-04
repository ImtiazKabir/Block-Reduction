import { useEffect, useMemo, useRef, useState } from 'react';
import { Diagram, Selection, emptySelection, node, findNode, isReduced, finalGain, cloneDiagram, deserialize } from './model/graph';
import { parseExpr, toExpr, toLatex, equals, Rational } from './model/algebra';
import { validate } from './model/validate';
import { transferFunction } from './model/solve';
import { tidy } from './model/layout';
import { RULES, applyRule, ruleById } from './rules';
import { StepResult } from './rules/types';
import { nextMove, Move } from './solver/auto';
import { PRESETS } from './presets';
import { Canvas, WireSource } from './ui/Canvas';
import { Anim, Cls, Frame, animTotal, animPhase, frameAt, staticFrame, makeTidyPlan } from './ui/animate';
import { Tex } from './ui/Math';
import { RulesPanel, AlgorithmBox, algoStep, SaveDialog, OpenDialog, HelpDialog, DemoDialog } from './ui/panels';
import { addPart, connect, splitEdge, deleteItems, moveNodes, setBend, edgeUnder, spliceInto } from './ui/editorOps';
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
  const [wireMode, setWireMode] = useState(false); // touch screens: left-drag draws wires
  const [bsel, setBsel] = useState<Selection>(emptySelection());
  const dragRef = useRef<{ base: Diagram; node?: string } | null>(null);
  const [dropEdge, setDropEdge] = useState<string | null>(null);
  const [fitKey, setFitKey] = useState(0);
  const viewCenter = useRef<Pt | null>(null);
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
  const [autoTidy, setAutoTidy] = useState<boolean>(() => {
    try {
      return localStorage.getItem('bdr.tidy') === '1';
    } catch {
      return false;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem('bdr.tidy', autoTidy ? '1' : '0');
    } catch {
      /* ignore */
    }
  }, [autoTidy]);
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
    const at = viewCenter.current ?? { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: Math.max(...ys) + 80 };
    const { d, id } = addPart(draft, kind, at);
    commit(d);
    setBsel({ nodes: [id], edges: [] });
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
    setAnim(null);
    setFitKey((k) => k + 1);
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
    setFitKey((k) => k + 1);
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
    const k = 1 / speed;
    // the rule's direct result is shown first; tidying (if on) is a separate, gradual phase
    const plan = autoTidy ? makeTidyPlan(r.diagram, tidy(r.diagram, current), 420 * k, 450 * k) : undefined;
    const next = plan ? plan.final : r.diagram;
    setHist((h) => [...h.slice(0, pos + 1), { d: next, step: { ruleId: rid, result: r, auto } }]);
    setPos(pos + 1);
    setRsel(emptySelection());
    setHint(null);
    setRuleId(rid);
    setAnim({ from: current, to: r.diagram, result: r, ruleId: rid, start: performance.now(), hl: 800 * k, morph: 1200 * k, settle: 700 * k, tidy: plan });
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

  /** Tidy the diagram on screen, moving one part at a time. */
  const tidyNow = () => {
    if (anim) return;
    const base = mode === 'build' ? draft : current;
    const k = 1 / speed;
    const plan = makeTidyPlan(base, tidy(base, base), 420 * k, 0);
    if (!plan) {
      setToast('Already tidy');
      return;
    }
    if (mode === 'build') commit(plan.final);
    else setHist((h) => h.map((x, i) => (i === pos ? { ...x, d: plan.final } : x)));
    setAnim({ from: base, to: base, ruleId: 0, start: performance.now(), hl: 0, morph: 0, settle: 0, tidy: plan });
  };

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
    if (anim) return frameAt(anim, now);
    if (mode === 'build') {
      const nodes: Record<string, Cls> = {};
      const edges: Record<string, Cls> = {};
      bsel.nodes.forEach((id) => (nodes[id] = 'sel'));
      bsel.edges.forEach((id) => (edges[id] = 'sel'));
      if (dropEdge) edges[dropEdge] = 'new';
      return staticFrame(draft, { nodes, edges });
    }
    const nodes: Record<string, Cls> = {};
    const edges: Record<string, Cls> = {};
    if (hint) {
      hint.sel.nodes.forEach((id) => (nodes[id] = 'hint'));
      hint.sel.edges.forEach((id) => (edges[id] = 'hint'));
    }
    rsel.nodes.forEach((id) => (nodes[id] = nodes[id] === 'hint' ? 'hint' : 'sel'));
    rsel.edges.forEach((id) => (edges[id] = edges[id] === 'hint' ? 'hint' : 'sel'));
    return staticFrame(current, { nodes, edges });
  }, [mode, draft, bsel, dropEdge, anim, now, hint, rsel, current]);

  /* ------------------------ canvas handlers ----------------------- */
  const buildHandlers = {
    onNodeClick: (id: string, shift: boolean) => {
      if (shift) setBsel((s) => ({ ...s, nodes: toggle(s.nodes, id) }));
      else setBsel({ nodes: [id], edges: [] });
    },
    onEdgeClick: (id: string, shift: boolean) => {
      if (shift) setBsel((s) => ({ ...s, edges: toggle(s.edges, id) }));
      else setBsel({ nodes: [], edges: [id] });
    },
    onBgClick: () => setBsel(emptySelection()),
    onDragStart: () => {
      dragRef.current = { base: draftRef.current };
    },
    onNodeDrag: (id: string, p: Pt) => {
      const ids = bsel.nodes.includes(id) ? bsel.nodes : [id];
      if (!bsel.nodes.includes(id)) setBsel({ nodes: [id], edges: [] });
      const d = moveNodes(draftRef.current, ids, id, p);
      setDraft(d);
      if (dragRef.current) dragRef.current.node = ids.length === 1 ? id : undefined;
      setDropEdge(ids.length === 1 ? edgeUnder(d, id) : null);
    },
    onEdgeBend: (id: string, bend: NonNullable<Diagram['edges'][number]['bend']>) => {
      setDraft(setBend(draftRef.current, id, bend));
      setBsel({ nodes: [], edges: [id] });
    },
    onDragEnd: () => {
      const dr = dragRef.current;
      dragRef.current = null;
      if (!dr) return;
      setPast((ps) => [...ps.slice(-80), dr.base]);
      if (dr.node && dropEdge) {
        setDraft(spliceInto(draftRef.current, dr.node, dropEdge));
        setBuildMsg({ kind: 'info', text: 'Inserted into the wire: the incoming side is its input, the outgoing side its output.' });
      }
      setDropEdge(null);
    },
    onWire: (src: WireSource, target: string) => {
      let base = draftRef.current;
      let from: string;
      if ('node' in src) from = src.node;
      else {
        const sp = splitEdge(base, src.edge, src.at);
        base = sp.d;
        from = sp.id;
      }
      const r = connect(base, from, target);
      if ('error' in r) setBuildMsg({ kind: 'error', text: r.error });
      else {
        commit(r.d);
        setBuildMsg(null);
      }
    },
    onSignClick: (edgeId: string) => {
      const d = cloneDiagram(draft);
      const e = d.edges.find((x) => x.id === edgeId)!;
      e.sign = e.sign === -1 ? 1 : -1;
      commit(d);
    },
    onRename: (id: string, text: string): string | null => {
      try {
        const g = parseExpr(text);
        const d = cloneDiagram(draftRef.current);
        node(d, id).gain = g;
        commit(d);
        setBsel({ nodes: [id], edges: [] });
        return null;
      } catch (e: any) {
        return e.message;
      }
    },
  };

  const updateCurrent = (f: (d: Diagram) => Diagram) => setHist((h) => h.map((x, i) => (i === pos ? { ...x, d: f(x.d) } : x)));

  const reduceHandlers = {
    onNodeClick: (id: string) => {
      setHint(null);
      const n = node(current, id);
      if (n.kind === 'input' || n.kind === 'output') return;
      setRsel((s) => ({ ...s, nodes: toggle(s.nodes, id) }));
    },
    onEdgeClick: (id: string) => {
      setHint(null);
      setRsel((s) => ({ ...s, edges: toggle(s.edges, id) }));
    },
    onBgClick: () => {
      setRsel(emptySelection());
      setHint(null);
    },
    // students may rearrange the diagram themselves (positions only)
    onNodeDrag: (id: string, p: Pt) => updateCurrent((d) => moveNodes(d, [id], id, p)),
    onEdgeBend: (id: string, bend: NonNullable<Diagram['edges'][number]['bend']>) => updateCurrent((d) => setBend(d, id, bend)),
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

  const activeRule = anim?.ruleId || null;
  const curAlgo = anim?.ruleId ? algoStep(anim.ruleId) : hint ? algoStep(hint.rule.id) : null;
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
          <label className="check tidy-check" title="After each reduction step, rearrange the diagram into a neat textbook layout (shown as a separate, gradual animation)">
            <input type="checkbox" checked={autoTidy} onChange={(e) => setAutoTidy(e.target.checked)} /> Auto-tidy
          </label>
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
              <h3>Mouse</h3>
              <ul className="mouse-help">
                <li><b>Left-drag</b> a part or a wire to move it</li>
                <li><b>Right-drag</b> from a part (or a wire) to another part to connect</li>
                <li><b>Double-click</b> a block to rename it</li>
                <li><b>Drop</b> a new part onto a wire to insert it</li>
                <li><b>Wheel</b> to zoom · drag empty space to pan</li>
              </ul>
              <label className="check" title="For touch screens: left-drag draws wires instead of moving">
                <input type="checkbox" checked={wireMode} onChange={(e) => setWireMode(e.target.checked)} /> Wire mode (touch screens)
              </label>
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
                <button onClick={tidyNow} disabled={!!anim} title="Rearrange into a neat textbook layout, one part at a time">
                  Tidy layout
                </button>
                <button
                  onClick={() => {
                    if (confirm('Clear the whole diagram?')) {
                      commit({ seq: draft.seq, nodes: draft.nodes.filter((n) => n.kind === 'input' || n.kind === 'output'), edges: [] });
                      setName('Untitled circuit');
                      setFitKey((k) => k + 1);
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
            <Canvas
              frame={frame}
              mode="build"
              fitKey={`b${fitKey}`}
              interactive={!anim}
              allowWire
              wireMode={wireMode}
              centerRef={viewCenter}
              {...buildHandlers}
            />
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
              {anim && animPhase(anim, now).phase === 'tidy' ? (
                <div className="msg info" aria-live="polite">
                  Tidying the layout — moving one part at a time…
                </div>
              ) : msg && (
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
            <Canvas frame={frame} mode="reduce" fitKey={`r${fitKey}`} interactive={!anim} {...reduceHandlers} />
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
              <div className="row wrap tidy-row">
                <button disabled={!!anim} onClick={tidyNow} title="Rearrange into a neat textbook layout, one part at a time">
                  ✨ Tidy now
                </button>
                <span className="muted small">
                  {autoTidy ? 'Auto-tidy is on: each step is tidied after it is shown.' : 'Auto-tidy is off: drag parts and wires to arrange the diagram yourself.'}
                </span>
              </div>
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
