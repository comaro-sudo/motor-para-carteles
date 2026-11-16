import { create } from 'zustand';
import { makeImage, makeText, newDoc, uid } from '../model/doc';
import { artboardFromPreset } from '../model/presets';
import type { Artboard, Asset, FlyerDoc, FlyerElement, ImageElement, TextElement } from '../model/types';

const HISTORY_LIMIT = 100;
const MERGE_WINDOW_MS = 1000;

interface DocState {
  doc: FlyerDoc;
  selectedId: string | null;
  past: FlyerDoc[];
  future: FlyerDoc[];
  fileName: string | null;
  dirty: boolean;
  /** Consecutive edits with the same key inside MERGE_WINDOW_MS become one undo step. */
  lastMerge: { key: string; at: number } | null;

  apply: (next: FlyerDoc, mergeKey?: string) => void;
  undo: () => void;
  redo: () => void;
  select: (id: string | null) => void;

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

const mapEl = (doc: FlyerDoc, id: string, f: (el: FlyerElement) => FlyerElement): FlyerDoc => ({
  ...doc,
  elements: doc.elements.map((el) => (el.id === id ? f(el) : el)),
});

export const useDoc = create<DocState>((set, get) => ({
  doc: newDoc(),
  selectedId: null,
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
      selectedId: prev.elements.some((e) => e.id === selectedId) ? selectedId : null,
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
      selectedId: next.elements.some((e) => e.id === selectedId) ? selectedId : null,
    });
  },

  select: (id) => set({ selectedId: id }),

  updateElement: (id, patch, mergeKey) =>
    get().apply(mapEl(get().doc, id, (el) => ({ ...el, ...patch }) as FlyerElement), mergeKey),

  addText: (partial) => {
    const el = makeText(partial);
    const { doc } = get();
    get().apply({ ...doc, elements: [...doc.elements, el] });
    set({ selectedId: el.id });
  },

  addImage: (asset, partial) => {
    const el = makeImage(asset, partial);
    const { doc } = get();
    get().apply({ ...doc, assets: { ...doc.assets, [asset.id]: asset }, elements: [...doc.elements, el] });
    set({ selectedId: el.id });
  },

  removeElement: (id) => {
    const { doc, selectedId } = get();
    get().apply({ ...doc, elements: doc.elements.filter((e) => e.id !== id) });
    if (selectedId === id) set({ selectedId: null });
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
    set({ selectedId: copy.id });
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
    set({ doc, fileName, selectedId: null, past: [], future: [], dirty: false, lastMerge: null }),

  markSaved: (fileName) => set({ fileName, dirty: false }),
}));

export const useSelected = () =>
  useDoc((s) => s.doc.elements.find((e) => e.id === s.selectedId) ?? null);
