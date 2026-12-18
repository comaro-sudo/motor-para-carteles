import { create } from 'zustand';
import { fontBytes, listFonts, type FontFaceInfo } from './backend';

export interface FontFamily {
  name: string;
  faces: FontFaceInfo[];
}

/** Used in the browser (no Tauri), where we can't enumerate local fonts. */
const WEB_FALLBACK = ['Arial', 'Arial Black', 'Courier New', 'Georgia', 'Impact', 'Times New Roman', 'Trebuchet MS', 'Verdana'];

interface FontStore {
  families: FontFamily[];
  status: 'idle' | 'loading' | 'ready' | 'error';
  error: string | null;
  /** Bumped whenever a family finishes loading, so text nodes re-measure. */
  version: number;
  init: () => Promise<void>;
}

const loading = new Map<string, Promise<void>>();

export const useFonts = create<FontStore>(() => ({
  families: [],
  status: 'idle',
  error: null,
  version: 0,
  init: () => {
    initPromise ??= doInit();
    return initPromise;
  },
}));

let initPromise: Promise<void> | null = null;

/** Resolves once the installed fonts are known (starts the scan if needed). */
export const whenFontsReady = () => useFonts.getState().init();

export interface BundledFace {
  family: string;
  style: string;
  weight: number;
  italic: boolean;
  file: string;
  license: string;
}

let bundled: BundledFace[] = [];
/** Fonts shipped with the app (public/fonts/fonts.json), for the licences screen. */
export const bundledFonts = () => bundled;

async function loadBundled(): Promise<BundledFace[]> {
  try {
    const r = await fetch('/fonts/fonts.json');
    return r.ok ? ((await r.json()).faces as BundledFace[]) : [];
  } catch {
    return [];
  }
}

async function doInit() {
  const set = useFonts.setState;
  set({ status: 'loading' });
  bundled = await loadBundled();
  // Shipped fonts come first and win over an installed family of the same name,
  // so a flyer looks the same on every PC (installer-plan.md §6).
  const shipped = new Map<string, FontFaceInfo[]>();
  bundled.forEach((b, i) => {
    const list = shipped.get(b.family) ?? [];
    list.push({ id: -1 - i, family: b.family, style: b.style, weight: b.weight, italic: b.italic, url: `/fonts/${b.file}` });
    shipped.set(b.family, list);
  });
  const withShipped = (system: FontFamily[]) => [
    ...[...shipped].map(([name, faces]) => ({ name, faces })),
    ...system.filter((f) => !shipped.has(f.name)),
  ];
  try {
    const faces = await listFonts();
    const byName = new Map<string, FontFaceInfo[]>();
    for (const f of faces) {
      const list = byName.get(f.family) ?? [];
      list.push(f);
      byName.set(f.family, list);
    }
    let families = [...byName].map(([name, faces]) => ({ name, faces }));
    if (families.length === 0) families = WEB_FALLBACK.map((name) => ({ name, faces: [] }));
    set({ families: withShipped(families), status: 'ready' });
  } catch (e) {
    set({ families: withShipped(WEB_FALLBACK.map((name) => ({ name, faces: [] }))), status: 'error', error: String(e) });
  }
}

/**
 * Registers every face of a family with the FontFace API, once.
 * Resolves when the faces are usable by canvas text.
 */
/** The loaded font files per family, kept so render workers can load the very same fonts (`fontSources`). */
const faceFiles = new Map<string, { family: string; weight: string; style: string; buf: ArrayBuffer }[]>();

/** The family's font files (loads the family first), as copies a worker can take. */
export async function fontSources(name: string): Promise<{ key: string; family: string; weight: string; style: string; buf: ArrayBuffer }[]> {
  await ensureFamily(name);
  return (faceFiles.get(name) ?? []).map((f) => ({ ...f, key: `${f.family}|${f.weight}|${f.style}`, buf: f.buf.slice(0) }));
}

export function ensureFamily(name: string): Promise<void> {
  const existing = loading.get(name);
  if (existing) return existing;
  const family = useFonts.getState().families.find((f) => f.name === name);
  if (!family || family.faces.length === 0) return Promise.resolve();

  const p = Promise.all(
    family.faces.map(async (face) => {
      try {
        const buf = face.url ? await (await fetch(face.url)).arrayBuffer() : await fontBytes(face.id);
        const ff = new FontFace(name, buf, {
          weight: String(face.weight),
          style: face.italic ? 'italic' : 'normal',
        });
        await ff.load();
        document.fonts.add(ff);
        const files = faceFiles.get(name) ?? [];
        files.push({ family: name, weight: String(face.weight), style: face.italic ? 'italic' : 'normal', buf });
        faceFiles.set(name, files);
      } catch (e) {
        console.warn(`Font face failed: ${name} ${face.style}`, e);
      }
    }),
  ).then(() => {
    useFonts.setState((s) => ({ version: s.version + 1 }));
  });
  loading.set(name, p);
  return p;
}

/** Weights available for a family (both styles), for the inspector. */
export function familyWeights(families: FontFamily[], name: string): number[] {
  const fam = families.find((f) => f.name === name);
  if (!fam || fam.faces.length === 0) return [400, 700];
  return [...new Set(fam.faces.map((f) => f.weight))].sort((a, b) => a - b);
}
