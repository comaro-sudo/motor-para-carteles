import { create } from 'zustand';
import { makeImage, makeText, newDoc, uid } from '../model/doc';
import { artboardFromPreset } from '../model/presets';
import type { Artboard, Asset, FlyerDoc, FlyerElement, ImageElement, TextElement } from '../model/types';

const HISTORY_LIMIT = 100;
const MERGE_WINDOW_MS = 1000;

interface DocState {
  doc: FlyerDoc;
  /** The primary selection (the Inspector edits this one); always the last of `selectedIds`. */
  selectedId: string | null;
  /** Every selected layer (shift-click, box select); moves, nudges and deletes apply to all of them. */
  selectedIds: string[];
  past: FlyerDoc[];
  future: FlyerDoc[];
  fileName: string | null;
  dirty: boolean;
  /** Consecutive edits with the same key inside MERGE_WINDOW_MS become one undo step. */
  lastMerge: { key: string; at: number } | null;

  apply: (next: FlyerDoc, mergeKey?: string) => void;
  undo: () => void;
  redo: () => void;
  /** Select one layer; with `additive` (shift-click) add it to / remove it from the selection. */
  select: (id: string | null, additive?: boolean) => void;
  selectMany: (ids: string[]) => void;
  /** Move several layers in one undo step (artboard fractions). */
  moveMany: (moves: { id: string; x: number; y: number }[]) => void;
  /** Delete every selected layer. */
  removeSelected: () => void;

  updateElement: (id: string, patch: Partial<TextElement> | Partial<ImageElement>, mergeKey?: string) => void;
  addText: (partial?: Partial<TextElement>) => void;
  addImage: (asset: Asset, partial?: Partial<ImageElement>) => void;
  removeElement: (id: string) => void;
  duplicateElement: (id: string) => void;
  moveElement: (id: string, delta: 1 | -1 | 'top' | 'bottom') => void;
  setPreset: (presetId: string) => void;
  updateArtboard: (patch: Partial<Artboard>, mergeKey?: string) => void;

  loadDoc: (doc: FlyerDoc, fileName: string | null) => void;
  markSaved: (fileName: string) => void;
}

/** After undo/redo: keep only the selected layers that still exist. */
const keepSelection = (doc: FlyerDoc, selectedId: string | null, ids: string[]) => {
  const alive = ids.filter((id) => doc.elements.some((e) => e.id === id));
  return { selectedIds: alive, selectedId: selectedId && alive.includes(selectedId) ? selectedId : (alive[alive.length - 1] ?? null) };
};

const mapEl = (doc: FlyerDoc, id: string, f: (el: FlyerElement) => FlyerElement): FlyerDoc => ({
  ...doc,
  elements: doc.elements.map((el) => (el.id === id ? f(el) : el)),
});

export const useDoc = create<DocState>((set, get) => ({
  doc: newDoc(),
  selectedId: null,
  selectedIds: [],
  past: [],
  future: [],
  fileName: null,
  dirty: false,
  lastMerge: null,

  apply: (next, mergeKey) => {
    const { doc, past, lastMerge } = get();
    if (next === doc) return;
    const now = Date.now();
    const merge = !!mergeKey && lastMerge?.key === mergeKey && now - lastMerge.at < MERGE_WINDOW_MS;
    set({
      doc: next,
      past: merge ? past : [...past, doc].slice(-HISTORY_LIMIT),
      future: [],
      dirty: true,
      lastMerge: mergeKey ? { key: mergeKey, at: now } : null,
    });
  },

  undo: () => {
    const { past, doc, future, selectedId } = get();
    const prev = past[past.length - 1];
    if (!prev) return;
    set({
      doc: prev,
      past: past.slice(0, -1),
      future: [doc, ...future],
      dirty: true,
      lastMerge: null,
      ...keepSelection(prev, selectedId, get().selectedIds),
    });
  },

  redo: () => {
    const { past, doc, future, selectedId } = get();
    const next = future[0];
    if (!next) return;
    set({
      doc: next,
      past: [...past, doc],
      future: future.slice(1),
      dirty: true,
      lastMerge: null,
      ...keepSelection(next, selectedId, get().selectedIds),
    });
  },

  select: (id, additive = false) => {
    if (!additive || !id) return set({ selectedId: id, selectedIds: id ? [id] : [] });
    const ids = get().selectedIds.includes(id) ? get().selectedIds.filter((x) => x !== id) : [...get().selectedIds, id];
    set({ selectedIds: ids, selectedId: ids[ids.length - 1] ?? null });
  },

  selectMany: (ids) => set({ selectedIds: ids, selectedId: ids[ids.length - 1] ?? null }),

  moveMany: (moves) => {
    const { doc } = get();
    const by = new Map(moves.map((m) => [m.id, m]));
    if (!doc.elements.some((el) => { const m = by.get(el.id); return m && !el.locked && (Math.abs(el.x - m.x) > 1e-9 || Math.abs(el.y - m.y) > 1e-9); })) return;
    get().apply({ ...doc, elements: doc.elements.map((el) => (by.has(el.id) && !el.locked ? { ...el, x: by.get(el.id)!.x, y: by.get(el.id)!.y } : el)) });
  },

  removeSelected: () => {
    const { doc, selectedIds } = get();
    if (!selectedIds.length) return;
    get().apply({ ...doc, elements: doc.elements.filter((e) => !selectedIds.includes(e.id)) });
    set({ selectedId: null, selectedIds: [] });
  },

  updateElement: (id, patch, mergeKey) =>
    get().apply(mapEl(get().doc, id, (el) => ({ ...el, ...patch }) as FlyerElement), mergeKey),

  addText: (partial) => {
    const el = makeText(partial);
    const { doc } = get();
    get().apply({ ...doc, elements: [...doc.elements, el] });
    set({ selectedId: el.id, selectedIds: [el.id] });
  },

  addImage: (asset, partial) => {
    const el = makeImage(asset, partial);
    const { doc } = get();
    get().apply({ ...doc, assets: { ...doc.assets, [asset.id]: asset }, elements: [...doc.elements, el] });
    set({ selectedId: el.id, selectedIds: [el.id] });
  },

  removeElement: (id) => {
    const { doc, selectedId } = get();
    get().apply({ ...doc, elements: doc.elements.filter((e) => e.id !== id) });
    const ids = get().selectedIds.filter((x) => x !== id);
    set({ selectedIds: ids, selectedId: selectedId === id ? (ids[ids.length - 1] ?? null) : selectedId });
  },

  duplicateElement: (id) => {
    const { doc } = get();
    const idx = doc.elements.findIndex((e) => e.id === id);
    if (idx < 0) return;
    const src = doc.elements[idx];
    // The copy is a free element: it is not refreshed from the show info.
    const copy = { ...src, id: uid(), bind: undefined, name: `${src.name} copy`, x: src.x + 0.02, y: src.y + 0.02 };
    const elements = [...doc.elements];
    elements.splice(idx + 1, 0, copy);
    get().apply({ ...doc, elements });
    set({ selectedId: copy.id, selectedIds: [copy.id] });
  },

  moveElement: (id, delta) => {
    const { doc } = get();
    const idx = doc.elements.findIndex((e) => e.id === id);
    if (idx < 0) return;
    const last = doc.elements.length - 1;
    const to =
      delta === 'top' ? last : delta === 'bottom' ? 0 : Math.max(0, Math.min(last, idx + delta));
    if (to === idx) return;
    const elements = [...doc.elements];
    const [el] = elements.splice(idx, 1);
    elements.splice(to, 0, el);
    get().apply({ ...doc, elements });
  },

  setPreset: (presetId) => {
    const { doc } = get();
    if (doc.artboard.presetId === presetId) return;
    get().apply({ ...doc, artboard: artboardFromPreset(presetId, doc.artboard.background) });
  },

  updateArtboard: (patch, mergeKey) => {
    const { doc } = get();
    get().apply({ ...doc, artboard: { ...doc.artboard, ...patch } }, mergeKey);
  },

  loadDoc: (doc, fileName) =>
    set({ doc, fileName, selectedId: null, selectedIds: [], past: [], future: [], dirty: false, lastMerge: null }),

  markSaved: (fileName) => set({ fileName, dirty: false }),
}));

export const useSelected = () =>
  useDoc((s) => s.doc.elements.find((e) => e.id === s.selectedId) ?? null);
