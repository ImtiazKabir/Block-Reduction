import { Diagram, serialize, deserialize, SavedDiagram } from '../model/graph';

const KEY = 'bdr.saves.v1';
const AUTO = 'bdr.autosave.v1';

export interface SaveEntry {
  name: string;
  savedAt: number;
  data: SavedDiagram;
}

function read<T>(k: string, fallback: T): T {
  try {
    const s = localStorage.getItem(k);
    return s ? (JSON.parse(s) as T) : fallback;
  } catch {
    return fallback;
  }
}
function write(k: string, v: unknown) {
  try {
    localStorage.setItem(k, JSON.stringify(v));
    return true;
  } catch {
    return false;
  }
}

export const listSaves = (): SaveEntry[] => read<SaveEntry[]>(KEY, []).sort((a, b) => b.savedAt - a.savedAt);

export function saveAs(name: string, d: Diagram): boolean {
  const all = listSaves().filter((s) => s.name !== name);
  all.push({ name, savedAt: Date.now(), data: serialize(d, name) });
  return write(KEY, all);
}

export function deleteSave(name: string) {
  write(KEY, listSaves().filter((s) => s.name !== name));
}

export function autosave(d: Diagram, name: string) {
  write(AUTO, { name, data: serialize(d, name) });
}

export function loadAutosave(): { d: Diagram; name: string } | null {
  const a = read<{ name: string; data: SavedDiagram } | null>(AUTO, null);
  if (!a) return null;
  try {
    return { d: deserialize(a.data), name: a.name };
  } catch {
    return null;
  }
}

function b64encode(s: string) {
  const bytes = new TextEncoder().encode(s);
  let bin = '';
  bytes.forEach((b) => (bin += String.fromCharCode(b)));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function b64decode(s: string) {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

export function shareUrl(d: Diagram, name: string): string {
  const data = serialize(d, name);
  const compact = { n: name, s: data.seq, N: data.nodes.map((x) => [x.id, x.kind[0], x.x, x.y, x.gain ?? '']), E: data.edges.map((e) => [e.id, e.from, e.to, e.sign ?? 0, ...(e.bend ? [e.bend.axis, Math.round(e.bend.v)] : [])]) };
  const url = new URL(window.location.href);
  url.hash = `d=${b64encode(JSON.stringify(compact))}`;
  return url.toString();
}

const KINDS: Record<string, string> = { i: 'input', o: 'output', b: 'block', s: 'summer', t: 'takeoff' };

export function readShareHash(): { d: Diagram; name: string } | null {
  const m = /^#d=([A-Za-z0-9_-]+)/.exec(window.location.hash);
  if (!m) return null;
  try {
    const c = JSON.parse(b64decode(m[1]));
    const data = {
      seq: c.s,
      nodes: c.N.map(([id, k, x, y, gain]: any[]) => ({ id, kind: KINDS[k], x, y, ...(k === 'b' ? { gain } : {}) })),
      edges: c.E.map(([id, from, to, sign, axis, v]: any[]) => ({ id, from, to, ...(sign ? { sign } : {}), ...(axis ? { bend: { axis, v } } : {}) })),
    };
    return { d: deserialize(data), name: c.n || 'Shared diagram' };
  } catch {
    return null;
  }
}

export function downloadJson(d: Diagram, name: string) {
  const blob = new Blob([JSON.stringify(serialize(d, name), null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${name.replace(/[^\w-]+/g, '_') || 'block-diagram'}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export async function readJsonFile(file: File): Promise<{ d: Diagram; name: string }> {
  const text = await file.text();
  const data = JSON.parse(text);
  return { d: deserialize(data), name: data.name || file.name.replace(/\.json$/i, '') };
}
