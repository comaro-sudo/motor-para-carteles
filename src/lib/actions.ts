/**
 * App-level commands shared by the toolbar, gallery, dialogs and shortcuts.
 * Orchestrates the project store (variants), the editor (docStore), the
 * generator (model/generator.ts), rendering and the backend.
 */
import { outputsAtOnce, pngOf, thumbOf } from '../canvas/output';
import { mapLimit } from './faces';
import { assetFileName, makeAsset, newDoc, parseProject, serializeProject, uid, usedAssetIds } from '../model/doc';
import { resolveFontPairs, type FontPair } from '../model/fontPairs';
import { applyLocks, autoVariations, avoidCoveredFaces, comunicadoRecipes, resyncComunicadoSlides, faceDropReason, kitFromRecipe, kitLocks, photoOnLayout, runsheetRecipes, setTimesRecipes, type StyleLocks, batchOptions, firstBatch, buildFlyer, deriveRecipe, planRecipes, type BuildEnv } from '../model/generator';
import { bandInEventName } from '../model/eventInfo';
import { parseComunicado } from '../model/comunicado';
import { applyShowToDoc, headlineOf, isSpanish, localeFor } from '../model/showLayout';
import { runningOrderRows, runningOrderText, setTimeRows } from '../model/setTimes';
import type { Crop, Asset, FlyerDoc, Recipe, ShowInfo, Style, Variant } from '../model/types';
import { wasmParseProject, wasmSerializeProject } from './modelWasm';
import { useDoc } from '../store/docStore';
import { initialProject, useProject, type HeldBack } from '../store/projectStore';
import { labelFaces } from '../model/faceLabels';
import { ensureFaceIds, recordFaceLabels, refreshIdentities } from './faceLearning';
import { useUi } from '../store/uiStore';
import { blobToDataUrl, clearAssets, dataUrlToBlob, getBlob, hasPixels, importImageFiles, rebuildMirrorPixels, registerBlob, relinkAsset } from './assets';
import { holdBackFor, mirroredFaces, mirroredFacesH } from '../model/mirror';
import { LOW_RES, photoResolution } from '../model/photoMetrics';
import { maskFor, subjectFor } from './subject';
import { headsFor, instrumentsFor } from './pose';
import { mayBeCrowd, moveHeads } from '../model/heads';
import { moveInstruments } from '../model/instruments';
import { qrSvg } from '../model/qr';
import { printPdf } from '../model/pdf';
import { saveBrandKit } from './brandKits';
import * as backend from './backend';
import { rustAb } from './rustAb';
import { ensureFamily, familyWeights, useFonts, whenFontsReady } from './fonts';
import { measureText } from './measure';
import { canvasToBlob, get2d, makeCanvas } from './canvas2d';

export const BATCH_SIZE = 24;

/** Seed for a new batch. Tests can pin it (window.__flyerSeed) so a run is reproducible. */
const newSeed = () => (globalThis as { __flyerSeed?: number }).__flyerSeed ?? Date.now() % 2 ** 31;
export const MORE_SIZE = 12;
export const SIMILAR_SIZE = 8;

type Notify = (msg: string, kind?: 'ok' | 'error') => void;
let notify: Notify = (m) => console.log(m);
export const setNotifier = (fn: Notify) => (notify = fn);

async function run(label: string, fn: () => Promise<void>) {
  try {
    await fn();
  } catch (e) {
    console.error(e);
    notify(`${label} failed: ${e instanceof Error ? e.message : String(e)}`, 'error');
  } finally {
    useProject.getState().set({ busy: null });
  }
}

const busy = (msg: string) => useProject.getState().set({ busy: msg });

// --- Environment for the generator ----------------------------------------------------

export async function buildEnv(): Promise<BuildEnv> {
  await whenFontsReady();
  const families = useFonts.getState().families;
  const fontPairs: FontPair[] = resolveFontPairs(
    families.map((f) => ({ name: f.name, weights: f.faces.length ? familyWeights(families, f.name) : [] })),
  );
  // Make sure every family the generator may use is loaded before measuring text.
  await Promise.all(fontPairs.flatMap((p) => [ensureFamily(p.display.family), ensureFamily(p.meta.family), ...(p.note ? [ensureFamily(p.note.family)] : [])]));
  await document.fonts.ready;
  const { presetId, show } = useProject.getState();
  return { presetId, fontPairs, measure: measureText, locale: localeFor(show, navigator.language) };
}

const newVariant = (recipe: Recipe | null, doc: FlyerDoc): Variant => ({
  id: uid(),
  recipe,
  doc,
  starred: false,
  rejected: false,
  edited: false,
});

/** Renders thumbnails one after another (keeps the UI responsive). */
// --- Thumbnails: a background queue (batch-plan.md part B) ------------------------------------
// The gallery is usable as soon as the layouts are built (0.3 s for 588 flyers); thumbnails stream
// in, in batch order, and are committed to the store in small groups (one re-render per group).
const thumbQueue: string[] = [];
const thumbGen = new Map<string, number>();
let pending: Record<string, string> = {};
let pumping: Promise<void> | null = null;

function flushThumbs() {
  if (!Object.keys(pending).length) return;
  const add = pending;
  pending = {};
  useProject.setState((s) => ({ thumbs: { ...s.thumbs, ...add } }));
}

async function ensureThumbAssets(docs: FlyerDoc[]) {
  const needed = new Set<string>();
  for (const doc of docs) {
    for (const el of doc.elements) {
      if (el.type === 'image') {
        needed.add(el.assetId);
        if (el.cutout) needed.add(el.cutout.maskId);
      }
    }
  }
  await Promise.all(
    [...needed].map(async (id) => {
      const blob = getBlob(id);
      if (!blob || blob.type === 'image/svg+xml') return;
      try {
        await backend.thumbCacheAsset(id, blob);
      } catch {
        /* missing or undecodable asset: falls back cleanly */
      }
    }),
  );
}

async function pumpThumbs() {
  let last = performance.now();
  while (thumbQueue.length) {
    if (backend.inTauri && rustAb.nativeThumbs) {
      // Pop a chunk of up to 24 flyers and render them in parallel on Rust's rayon pool.
      const batch: { id: string; gen: number | undefined; doc: FlyerDoc }[] = [];
      while (thumbQueue.length && batch.length < 24) {
        const id = thumbQueue.shift()!;
        const gen = thumbGen.get(id);
        const v = useProject.getState().variants.find((x) => x.id === id);
        if (v) batch.push({ id, gen, doc: v.doc });
      }
      if (!batch.length) continue;
      try {
        await ensureThumbAssets(batch.map((b) => b.doc));
        const urls = await backend.renderThumbsBatchNative(batch.map((b) => b.doc), 320);
        for (let i = 0; i < batch.length; i++) {
          const item = batch[i];
          if (thumbGen.get(item.id) !== item.gen) continue;
          const url = urls[i];
          if (url) {
            pending[item.id] = url;
          } else {
            // Flyer uses arc text or tape: render just this card with Konva.
            try {
              const konvaUrl = await thumbOf(item.doc);
              if (thumbGen.get(item.id) === item.gen) pending[item.id] = konvaUrl;
            } catch (e) {
              console.warn('thumbnail fallback failed', e);
            }
          }
        }
        flushThumbs();
        last = performance.now();
        continue;
      } catch (e) {
        console.warn('native thumbnail batch failed, falling back to Konva', e);
        for (const item of batch) {
          if (thumbGen.get(item.id) !== item.gen) continue;
          try {
            const url = await thumbOf(item.doc);
            if (thumbGen.get(item.id) === item.gen) pending[item.id] = url;
          } catch (err) {
            console.warn('thumbnail failed', err);
          }
        }
        flushThumbs();
        last = performance.now();
        continue;
      }
    }
    // One after another on the page; with render workers, a steady few at a time (in batch order).
    const next = async () => {
      while (thumbQueue.length) {
        const id = thumbQueue.shift()!;
        const gen = thumbGen.get(id);
        const v = useProject.getState().variants.find((x) => x.id === id);
        if (!v) continue;
        try {
          const url = await thumbOf(v.doc);
          if (thumbGen.get(id) === gen) pending[id] = url; // not re-queued since (doc unchanged)
        } catch (e) {
          console.warn('thumbnail failed', e);
        }
        if (performance.now() - last > 120) {
          flushThumbs();
          last = performance.now();
        }
      }
    };
    await Promise.all(Array.from({ length: outputsAtOnce() }, next));
  }
  flushThumbs();
}

/** Queues thumbnails for these flyers (re-renders if already there). Resolves when the queue is empty. */
function refreshThumbs(ids: string[]): Promise<void> {
  for (const id of ids) {
    thumbGen.set(id, (thumbGen.get(id) ?? 0) + 1);
    const at = thumbQueue.indexOf(id);
    if (at >= 0) thumbQueue.splice(at, 1);
    thumbQueue.push(id);
  }
  pumping ??= pumpThumbs().finally(() => (pumping = null));
  return pumping;
}

/** Resolves when every queued thumbnail is done (tests, export). */
export const thumbsIdle = () => pumping ?? Promise.resolve();

/** Creates `count` new variants from recipes and adds them (after `afterId`, or at the end). */
/**
 * Builds the recipes into flyers and adds them. `skipCutFaces`: batches drop a flyer whose photo crop
 * cuts off a band member (that photo doesn't fit that layout; user 2026-11-24). Flyers the user asked
 * for one by one (variations, a dragged photo) are kept.
 */
async function addGenerated(recipes: Recipe[], afterId?: string, opts: { skipCutFaces?: boolean; holdBack?: boolean } = {}) {
  const env = await buildEnv();
  const { show, assets } = useProject.getState();
  const t0 = performance.now();
  const built = recipes.map((r) => newVariant(r, buildFlyer(r, show, assets, env)));
  // Batches leave out flyers that would lose a band member (cut off, an unseen member under poster text,
  // a zoomed-in extra over a face; `faceDropReason`). The first batch HOLDS them back instead and asks the
  // user to mark the band's faces (band-faces-plan.md §3.3b); photos whose faces the user already set are
  // trusted and their failing flyers dropped, and so are faceless strips of photos the engine is sure about
  // (`holdBackFor`). Later batches drop them and leave the photo to "Check faces".
  let fresh = built;
  if (opts.skipCutFaces) {
    const held: HeldBack[] = [];
    fresh = built.filter((v) => {
      const reason = faceDropReason(v.recipe, v.doc, env.measure);
      if (!reason) return true;
      const photoId = v.recipe?.photoId;
      if (opts.holdBack && v.recipe && photoId && holdBackFor(reason, assets[photoId])) held.push({ recipe: v.recipe, photoId, reason });
      return false;
    });
    if (held.length) useProject.setState((s) => ({ heldBack: [...s.heldBack, ...held], heldBackDismissed: false }));
  }
  const t1 = performance.now();
  useProject.setState((s) => {
    const list = [...s.variants];
    const at = afterId ? list.findIndex((v) => v.id === afterId) + 1 : list.length;
    list.splice(at > 0 ? at : list.length, 0, ...fresh);
    return { variants: list, dirty: true };
  });
  // Thumbnails render in the background; the timing entry is completed when they are done.
  const timing = { flyers: fresh.length, build: t1 - t0, thumbs: 0 };
  batchTimings.push(timing);
  void refreshThumbs(fresh.map((v) => v.id)).then(() => (timing.thumbs = performance.now() - t1));
  return fresh;
}

/**
 * Second colour versions in sampled batches ("Generate more", "More like this"): on unless the Versions
 * switch is off, or a brand kit or a colour lock fixes the colours (user 2026-12-12).
 */
function secondColourOn(): boolean {
  const { show, locks } = useProject.getState();
  return batchOptions(show).secondColour !== false && !show.brandKit && !locks.colors;
}

/**
 * Fingerprints for every pool photo that has faces but none yet (new imports, older projects), in the face
 * workers, without blocking anything. Only `analysis.faceIds` is merged back, so edits made meanwhile stay.
 */
let backfilling: Promise<void> | null = null;
export function backfillFaceIds(): Promise<void> {
  backfilling ??= (async () => {
    try {
      const { show, assets } = useProject.getState();
      const missing = show.photoIds.filter((id) => assets[id]?.analysis?.faces?.length && !assets[id]?.analysis?.faceIds?.length);
      for (const id of missing) {
        const made = (await ensureFaceIds(useProject.getState().assets, [id]))[id]?.analysis?.faceIds;
        if (!made?.length) continue;
        useProject.setState((s) => {
          const a = s.assets[id];
          return a?.analysis ? { assets: { ...s.assets, [id]: { ...a, analysis: { ...a.analysis, faceIds: made } } } } : {};
        });
      }
      refreshIdentities(useProject.getState().assets);
    } finally {
      backfilling = null;
    }
  })();
  return backfilling;
}

/** Time spent per generated batch (ms): building the layouts vs rendering thumbnails (batch-plan.md part B). */
export const batchTimings: { flyers: number; build: number; thumbs: number }[] = [];
/** Time before the first batch (ms): making `_mirrors` companions, loading fonts. */
export const prepTimings = { mirrors: 0, env: 0 };

// --- Editor ⇄ gallery ----------------------------------------------------------------------

/** Copies editor changes back into the variant being edited. */
function syncEditor() {
  const p = useProject.getState();
  if (p.view !== 'editor' || !p.editingId) return;
  const d = useDoc.getState();
  if (d.past.length === 0 && !d.dirty) return;
  p.patchVariant(p.editingId, { doc: d.doc, edited: true });
  useProject.setState((s) => ({ assets: { ...s.assets, ...d.doc.assets } }));
  useDoc.setState({ dirty: false, past: [], future: [] });
}

/**
 * Asks yes/no. In the desktop app the dialog plugin makes `window.confirm` asynchronous (it returns a
 * Promise, which is always "truthy"), so the answer must be awaited (found 2026-11-22: the close guard,
 * "Remove photo" and "Discard unsaved changes?" never actually asked on the desktop).
 */
export async function ask(message: string): Promise<boolean> {
  return !!(await Promise.resolve(window.confirm(message) as boolean | Promise<boolean>));
}

const confirmDiscard = async () => (!useProject.getState().dirty && !useDoc.getState().dirty) || (await ask('Discard unsaved changes?'));

// --- Show details ------------------------------------------------------------------------------

/** Rebuilds every variant for new show info: untouched ones fully, edited ones only their bound text. */
async function rebuildAll(env: BuildEnv) {
  const { show, assets, variants } = useProject.getState();
  const firstPhoto = show.photoIds[0] ?? '';
  const next = variants.map((v): Variant => {
    if (v.recipe && !v.edited) return { ...v, doc: buildFlyer(v.recipe, show, assets, env) };
    const recipe: Recipe = v.recipe ?? planRecipes({ show, assets, fontPairs: env.fontPairs, count: 1, seed: 1, existing: [], lock: { templateId: 'poster', photoId: firstPhoto } })[0];
    const generated = recipe ? buildFlyer(recipe, show, assets, env).elements : [];
    return { ...v, doc: applyShowToDoc({ ...v.doc, assets }, show, generated, false) };
  });
  // A changed statement can need more or fewer carousel slides: complete or trim the comunicado sets.
  const { add, drop } = resyncComunicadoSlides(next, show, assets, env);
  let list = next.filter((v) => !drop.includes(v.id));
  const lastAdded = new Map<string, string>();
  for (const a of add) {
    const v = newVariant(a.recipe, buildFlyer(a.recipe, show, assets, env));
    const at = list.findIndex((x) => x.id === (lastAdded.get(a.after) ?? a.after)) + 1 || list.length;
    list = [...list.slice(0, at), v, ...list.slice(at)];
    lastAdded.set(a.after, v.id);
  }
  useProject.setState({ variants: list, dirty: true });
  void refreshThumbs(list.map((v) => v.id));
}

/**
 * Every photo that is too square for the tall frames gets its `<name>_mirrors` companion
 * (model/mirror.ts) before flyers are built. Existing companions whose pixels are gone are rebuilt.
 */
/**
 * Subject masks for photos that lack one (on by default; Show details can turn it off). Most were
 * started in the background when the photos were added (lib/subject.ts), so this mostly waits for
 * the last few. Generating waits for them, so the flyers are the same every time.
 */
async function ensureSubjects() {
  const { show, assets } = useProject.getState();
  if (show.findSubject === false) return;
  const todo = show.photoIds.filter((id) => assets[id] && !assets[id].analysis?.subject && hasPixels(id) && assets[id].mime !== 'image/svg+xml');
  if (!todo.length) return;
  let done = 0;
  busy(`Finding the band in the photos (0 of ${todo.length})…`);
  const results = await Promise.all(
    todo.map((id) =>
      subjectFor(id).then((g) => {
        done++;
        busy(`Finding the band in the photos (${done} of ${todo.length})…`);
        return [id, g] as const;
      }),
    ),
  );
  const next = { ...useProject.getState().assets };
  for (const [id, subject] of results) if (subject && next[id]) next[id] = { ...next[id], analysis: { ...next[id].analysis!, subject } };
  useProject.setState({ assets: next });
}

/**
 * Member heads from the pose model (lib/pose.ts) for photos that lack them, with "Find the band" (same setting
 * as the masks). Started in the background when the photos were added; generating waits for them, so the
 * flyers are the same every time. The `_mirrors` copies get the heads moved like their faces.
 */
async function ensureHeads() {
  const { show, assets } = useProject.getState();
  if (show.findSubject === false) return;
  const todo = show.photoIds.filter((id) => assets[id] && !assets[id].analysis?.heads && !assets[id].mirrorOf && hasPixels(id) && assets[id].mime !== 'image/svg+xml');
  if (!todo.length) return;
  let done = 0;
  busy(`Finding the band members' heads (0 of ${todo.length})…`);
  const results = await Promise.all(
    todo.map((id) =>
      headsFor(id).then((h) => {
        done++;
        busy(`Finding the band members' heads (${done} of ${todo.length})…`);
        return [id, h] as const;
      }),
    ),
  );
  const next = { ...useProject.getState().assets };
  for (const [id, heads] of results) {
    const a = next[id];
    if (!heads || !a?.analysis) continue;
    next[id] = { ...a, analysis: { ...a.analysis, heads } };
    const m = a.mirrorId ? next[a.mirrorId] : undefined;
    if (m?.analysis && !a.analysis.facesManual) next[m.id] = { ...m, analysis: { ...m.analysis, heads: moveHeads(heads, mirroredFaces) } };
    const mh = a.mirrorHId ? next[a.mirrorHId] : undefined;
    if (mh?.analysis && !a.analysis.facesManual) next[mh.id] = { ...mh, analysis: { ...mh.analysis, heads: moveHeads(heads, mirroredFacesH) } };
  }
  useProject.setState({ assets: next });
}

/**
 * Instruments (lib/pose.ts `instrumentsFor`; model/instruments.ts) for photos that lack them, with "Find the
 * band", after the heads, and only on photos with enough people for the crowd rule (`mayBeCrowd`): the model
 * takes about 2 s a photo in a web worker. Awaited before flyers are built. With the heads'
 * hands they say who plays (crowd photos). The `_mirrors` copies get them moved like their faces.
 */
async function ensureInstruments() {
  const { show, assets } = useProject.getState();
  if (show.findSubject === false) return;
  const todo = show.photoIds.filter((id) => assets[id] && !assets[id].analysis?.instruments && !assets[id].mirrorOf && mayBeCrowd(assets[id]) && hasPixels(id) && assets[id].mime !== 'image/svg+xml');
  if (!todo.length) return;
  let done = 0;
  busy(`Looking for instruments (0 of ${todo.length})…`);
  const results = await Promise.all(
    todo.map((id) =>
      instrumentsFor(id).then((list) => {
        done++;
        busy(`Looking for instruments (${done} of ${todo.length})…`);
        return [id, list] as const;
      }),
    ),
  );
  const next = { ...useProject.getState().assets };
  for (const [id, instruments] of results) {
    const a = next[id];
    if (!instruments || !a?.analysis) continue;
    next[id] = { ...a, analysis: { ...a.analysis, instruments } };
    const m = a.mirrorId ? next[a.mirrorId] : undefined;
    if (m?.analysis) next[m.id] = { ...m, analysis: { ...m.analysis, instruments: moveInstruments(instruments, mirroredFaces) } };
    const mh = a.mirrorHId ? next[a.mirrorHId] : undefined;
    if (mh?.analysis) next[mh.id] = { ...mh, analysis: { ...mh.analysis, instruments: moveInstruments(instruments, mirroredFacesH) } };
  }
  useProject.setState({ assets: next });
}

/**
 * Cut-out masks (background removal) as small grey PNG assets linked from each photo (`cutoutId`), so
 * the cut-out layout works offline and after reopening. Uses this session's masks; photos from older
 * projects run the model once more (WebGPU ≈ 0.2–0.3 s a photo).
 */
export async function ensureCutouts() {
  const { show, assets } = useProject.getState();
  if (show.findSubject === false) return;
  const has = (id: string) => !!assets[id].cutoutId && !!assets[assets[id].cutoutId!];
  const todo = show.photoIds.filter((id) => assets[id] && !has(id) && hasPixels(id) && assets[id].mime !== 'image/svg+xml');
  if (!todo.length) return;
  const made = await Promise.all(
    todo.map(async (id) => {
      const png = await cutoutPng(id);
      if (!png) return null;
      const { blob, side } = png;
      const photo = useProject.getState().assets[id];
      const asset = makeAsset({ name: `${photo.name}_cutout`, width: side, height: side, mime: 'image/png', cutoutOf: id });
      registerBlob(asset.id, blob);
      return [id, asset] as const;
    }),
  );
  const next = { ...useProject.getState().assets };
  for (const m of made) {
    if (!m || !next[m[0]]) continue;
    next[m[1].id] = m[1];
    next[m[0]] = { ...next[m[0]], cutoutId: m[1].id };
  }
  useProject.setState({ assets: next });
}

async function ensureMirrors(_minAspect = 0) {
  // Virtual 3×3 mirroring (docs/plans/mirror/mirror-3x3-plan.md) renders mirrored edges directly from the
  // original photo at full resolution — no new `_mirrors` / `_mirrors_h` blobs need to be baked.
  // Only repair existing legacy companions from older `.flyer` projects if their pixels are missing.
  const { show, assets } = useProject.getState();
  for (const id of show.photoIds) {
    const photo = assets[id];
    if (!photo || !hasPixels(id)) continue;
    for (const mid of [photo.mirrorId, photo.mirrorHId]) {
      const existing = mid ? assets[mid] : undefined;
      if (existing && !hasPixels(existing.id)) await rebuildMirrorPixels(existing, photo);
    }
  }
}

/** A photo's cut-out mask as a small grey PNG, or null when there is none. */
async function cutoutPng(photoId: string): Promise<{ blob: Blob; side: number } | null> {
  const mask = await maskFor(photoId);
  if (!mask) return null;
  const side = Math.round(Math.sqrt(mask.length));
  const c = makeCanvas(side, side);
  const img = new ImageData(side, side);
  for (let i = 0; i < mask.length; i++) {
    const v = mask[i];
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v;
    img.data[i * 4 + 3] = 255;
  }
  get2d(c).putImageData(img, 0, 0);
  return { blob: await canvasToBlob(c, 'image/png'), side };
}

/**
 * Cut-out masks that lost their pixels are made again from their photo, in the background. They are never
 * "missing photos": Relink used to count them, kept its banner for them, and could take a square photo for one
 * (its match by shape), 2026-12-18.
 */
async function restoreCutouts(): Promise<void> {
  const lost = Object.values(useProject.getState().assets).filter((a) => a.cutoutOf && !hasPixels(a.id) && hasPixels(a.cutoutOf));
  const back = new Set<string>();
  await Promise.all(
    lost.map(async (a) => {
      const png = await cutoutPng(a.cutoutOf!).catch(() => null);
      // Another project may have been opened meanwhile.
      if (!png || !useProject.getState().assets[a.id]) return;
      registerBlob(a.id, png.blob);
      back.add(a.id);
    }),
  );
  const uses = useProject.getState().variants.filter((v) => v.doc.elements.some((e) => e.type === 'image' && e.cutout && back.has(e.cutout.maskId)));
  if (uses.length) void refreshThumbs(uses.map((v) => v.id));
}

/** `_mirrors` assets that lost their pixels but whose original is there: rebuilt instead of reported missing. */
async function repairMirrors(missing: string[]): Promise<string[]> {
  const { assets } = useProject.getState();
  const still: string[] = [];
  for (const id of missing) {
    const a = assets[id];
    const original = a?.mirrorOf ? assets[a.mirrorOf] : undefined;
    if (a && original && hasPixels(original.id) && (await rebuildMirrorPixels(a, original))) continue;
    still.push(id);
  }
  return still;
}

export const actions = {
  /** Show details dialog submitted. */
  applyShow: (show: ShowInfo, newAssets: Asset[], mode: 'create' | 'edit') =>
    run('Show details', async () => {
      syncEditor();
      const assets = { ...useProject.getState().assets };
      for (const a of newAssets) assets[a.id] = a;
      useProject.setState({ show, assets, dirty: true });
      await ensureSubjects();
      await ensureHeads();
      await ensureInstruments();
      await ensureCutouts();
      const tm = performance.now();
      await ensureMirrors();
      prepTimings.mirrors = performance.now() - tm;
      const generatedCount = useProject.getState().variants.filter((v) => v.recipe).length;
      if (mode === 'create' || generatedCount === 0) {
        busy(`Generating every photo in every layout…`);
        useProject.setState({ view: 'gallery', editingId: null, thumbs: {}, variants: useProject.getState().variants.filter((v) => v.edited) });
        const te = performance.now();
        const env = await buildEnv();
        prepTimings.env = performance.now() - te;
        // First batch: every photo in every layout that fits the show.
        // When the event name already has the band's name ("BRAILLE y amigos"), also make every flyer without the band name.
        // Every flyer also comes in the other look: B&W ones in colour, the others in B&W.
        // Which versions: the show dialog's "Versions" switches (all on by default).
        const o = batchOptions(show);
        const withoutBand = o.noBand && bandInEventName(show);
        refreshIdentities(useProject.getState().assets);
        const recipes = firstBatch(show, useProject.getState().assets, env.fontPairs, newSeed());
        const layouts = new Set(recipes.map((r) => r.templateId)).size;
        const how = `${show.photoIds.length} photos × ${layouts} layouts${withoutBand ? ' × with/without band name' : ''}${o.twins ? ' × colour/B&W' : ''}${o.dark ? ' + dark versions' : ''}${o.grain !== false ? ' (grain posters)' : ' (clean posters)'}`;
        busy(`Rendering ${recipes.length} flyers (${how})…`);
        useProject.setState({ heldBack: [], heldBackDismissed: false });
        const added = await addGenerated(recipes, undefined, { skipCutFaces: true, holdBack: true });
        const held = useProject.getState().heldBack.length;
        notify(`Generated ${added.length} flyers: ${how}${held ? `; ${held} held back until you check the band's faces` : ''}`);
        // Face fingerprints in the background (face-learning-plan.md §2.1), after the flyers are up.
        void backfillFaceIds();
      } else {
        busy('Updating flyers…');
        await rebuildAll(await buildEnv());
        const { view, editingId, variants } = useProject.getState();
        if (view === 'editor' && editingId) {
          const v = variants.find((x) => x.id === editingId);
          if (v) useDoc.getState().loadDoc(v.doc, null);
        }
        notify('Flyers updated');
      }
    }),

  generateMore: () =>
    run('Generate', async () => {
      const { show, assets, variants } = useProject.getState();
      if (!show.photoIds.length) {
        useUi.getState().openShowDialog('edit');
        return;
      }
      busy(`Generating ${MORE_SIZE} more…`);
      await ensureCutouts();
      await ensureMirrors();
      const env = await buildEnv();
      const existing = variants.flatMap((v) => (v.recipe ? [v.recipe] : []));
      const recipes = planRecipes({ show, assets, fontPairs: env.fontPairs, count: MORE_SIZE, seed: newSeed(), existing, secondColour: secondColourOn() });
      // A flyer that can't clear a face becomes another layout of the same photo (plan P4).
      // The show's brand kit, then the lock chips (look / fonts / colours the user pinned) on top.
      const locked = applyLocks(applyLocks(recipes, kitLocks(show.brandKit)), useProject.getState().locks);
      await addGenerated(avoidCoveredFaces(locked, { show, assets, fontPairs: env.fontPairs, existing }, env, 'photo'), undefined, { skipCutFaces: true });
    }),

  /** Half keep template + photo (new style), half keep only the template. */
  moreLikeThis: (id: string) =>
    run('More like this', async () => {
      const { show, assets, variants } = useProject.getState();
      const src = variants.find((v) => v.id === id);
      if (!src?.recipe) return;
      busy('Generating similar…');
      await ensureCutouts();
      await ensureMirrors();
      const env = await buildEnv();
      const existing = variants.flatMap((v) => (v.recipe ? [v.recipe] : []));
      const half = SIMILAR_SIZE / 2;
      const seed = newSeed();
      const second = secondColourOn();
      const a = planRecipes({ show, assets, fontPairs: env.fontPairs, count: half, seed, existing, lock: { templateId: src.recipe.templateId, photoId: src.recipe.photoId }, secondColour: second });
      const b = planRecipes({ show, assets, fontPairs: env.fontPairs, count: half, seed: seed + 1, existing: [...existing, ...a], lock: { templateId: src.recipe.templateId }, secondColour: second });
      // The layout is what "like this" keeps: a flyer that can't clear a face takes another photo (plan P4).
      const { locks } = useProject.getState();
      await addGenerated(applyLocks(applyLocks([...a, ...avoidCoveredFaces(b, { show, assets, fontPairs: env.fontPairs, existing: [...existing, ...a] }, env, 'template')], kitLocks(show.brandKit)), locks), id, { skipCutFaces: true });
    }),

  /**
   * Set-times images for fans (set-times-plan.md): every backdrop for the best photos, or, from a flyer,
   * in that flyer's photo, fonts, colours and format (next to it, for a carousel). Needs start times.
   */
  makeSetTimes: (fromId?: string) =>
    run('Set times', async () => {
      const { show, assets, variants } = useProject.getState();
      if (setTimeRows(show).length < 2) {
        notify('Add the start times first: Show details → Lineup → Set times (or paste the running order).', 'error');
        useUi.getState().openShowDialog('edit');
        return;
      }
      busy('Making set-times images…');
      await ensureMirrors();
      const env = await buildEnv();
      const from = fromId ? (variants.find((v) => v.id === fromId)?.recipe ?? undefined) : undefined;
      const existing = variants.flatMap((v) => (v.recipe ? [v.recipe] : []));
      const recipes = setTimesRecipes({ show, assets, fontPairs: env.fontPairs, seed: newSeed(), from, existing });
      if (!recipes.length) return notify('These set-times images are already in the gallery');
      const added = await addGenerated(recipes, fromId);
      notify(`${added.length} set-times image${added.length === 1 ? '' : 's'}${from ? " in this flyer's look, next to it" : ' (plain / photo on top)'}`);
    }),

  /**
   * Comunicado images (band statements; comunicado-plan.md): plain / photo / split for the best photos, or, from a
   * flyer, in that flyer's photo, fonts and colours. A long text gets 2–3 carousel slides. Needs the text in Show details.
   */
  makeComunicado: (fromId?: string) =>
    run('Comunicado', async () => {
      const { show, assets, variants } = useProject.getState();
      if (!parseComunicado(show.comunicado ?? '').paragraphs.length) {
        notify('Write the statement first: Show details → Comunicado (or add comunicado.md to the source folder).', 'error');
        useUi.getState().openShowDialog('edit');
        return;
      }
      busy('Making comunicado images…');
      await ensureMirrors();
      const env = await buildEnv();
      const from = fromId ? (variants.find((v) => v.id === fromId)?.recipe ?? undefined) : undefined;
      const existing = variants.flatMap((v) => (v.recipe ? [v.recipe] : []));
      const recipes = comunicadoRecipes({ show, assets, env, seed: newSeed(), from, existing });
      if (!recipes.length) return notify('These comunicado images are already in the gallery');
      const added = await addGenerated(recipes, fromId);
      notify(`${added.length} comunicado image${added.length === 1 ? '' : 's'}${from ? " in this flyer's look, next to it" : ''}`);
    }),

  /**
   * Running-order images for the bands ("ITINERARIO"; band-schedule-plan.md): Dark stage + Backstage paper.
   * Replaces untouched earlier ones of the same style if present.
   */
  makeRunsheet: () =>
    run('Running order', async () => {
      const { show, assets, variants } = useProject.getState();
      if (!runningOrderRows(show).length) {
        notify('Add set times first: Show details → Lineup → Set times (or paste the running order).', 'error');
        useUi.getState().openShowDialog('edit');
        return;
      }
      busy('Making running order for the bands…');
      const env = await buildEnv();
      const recipes = runsheetRecipes(show, assets, env.fontPairs);
      if (!recipes.length) return;
      let next = [...variants];
      const thumbIds: string[] = [];
      let updated = 0;
      const toPrepend: Variant[] = [];
      for (const recipe of recipes) {
        const doc = buildFlyer(recipe, show, assets, env);
        const existing = next.find((v) => v.recipe?.templateId === 'runsheet' && v.recipe.style.backdrop === recipe.style.backdrop && !v.edited && !v.rejected);
        if (existing) {
          next = next.map((v) => (v.id === existing.id ? { ...v, recipe, doc } : v));
          thumbIds.push(existing.id);
          updated++;
        } else {
          const id = uid();
          toPrepend.push({ id, recipe, doc, starred: false, rejected: false, edited: false });
          thumbIds.push(id);
        }
      }
      next = [...toPrepend, ...next];
      useProject.setState({ variants: next, dirty: true });
      await refreshThumbs(thumbIds);
      notify(updated === recipes.length ? 'Itinerarios para las bandas actualizados' : 'Itinerarios para las bandas creados (Black + Colour)');
    }),

  /** Creates a copy of `variantId` with another photo from the pool, inserted right next to it. */
  swapPhoto: (variantId: string, photoId: string) =>
    run('Swap photo', async () => {
      const { variants } = useProject.getState();
      const target = variants.find((v) => v.id === variantId)?.recipe;
      if (!target || target.photoId === photoId) return;
      const r: Recipe = { ...target, photoId };
      busy('Swapping photo…');
      await ensureCutouts();
      await ensureMirrors();
      await addGenerated([r], variantId);
      notify('New copy with the chosen photo (next to this card)');
    }),

  /** Copies the bands' running order as plain text for pasting into WhatsApp. */
  copyRunsheetText: async (): Promise<string> => {
    const text = runningOrderText(useProject.getState().show);
    if (!text) {
      notify('No running order times to copy.', 'error');
      return '';
    }
    try {
      await navigator.clipboard.writeText(text);
      notify('Itinerario copiado como texto (listo para WhatsApp)');
    } catch {
      notify('Could not access clipboard.', 'error');
    }
    return text;
  },

  /** Gallery drag: the target card's layout and style with the dragged card's photo, inserted next to the target. */
  dropPhotoOn: (sourceId: string, targetId: string) =>
    run('Photo on layout', async () => {
      const { variants } = useProject.getState();
      const src = variants.find((v) => v.id === sourceId)?.recipe;
      const target = variants.find((v) => v.id === targetId)?.recipe;
      if (!src || !target) return;
      const r = photoOnLayout(src, target);
      if (!r) return notify('That flyer already uses this photo');
      busy('Putting the photo in this layout…');
      await ensureCutouts();
      await ensureMirrors();
      await addGenerated([r], targetId);
      notify('New flyer: this layout with the dragged photo (next to it)');
    }),

  /** ◐ → Save as brand kit: this flyer's fonts, colours and layout under a name (kept on this PC). */
  saveBrandKit: (id: string, name: string) => {
    const v = useProject.getState().variants.find((x) => x.id === id);
    if (!v?.recipe || !name.trim()) return;
    const kit = kitFromRecipe(name, v.recipe, useProject.getState().show.tickets);
    saveBrandKit(kit);
    notify(`Brand kit "${kit.name}" saved. Pick it in Show details for any show.`);
  },

  /** Lock (or unlock) one style choice of a flyer for the next "Generate more" / "More like this". */
  toggleLock: (axis: 'treatment' | 'fontPairId' | 'colors', id?: string) => {
    const { locks, variants } = useProject.getState();
    const st = id ? variants.find((v) => v.id === id)?.recipe?.style : undefined;
    const next: StyleLocks = { ...locks };
    if (!st) delete next[axis];
    else if (axis === 'treatment') next.treatment = st.treatment;
    else if (axis === 'fontPairId') next.fontPairId = st.fontPairId;
    else next.colors = { bg: st.bg, fg: st.fg, accent: st.accent, duotone: st.duotone };
    useProject.setState({ locks: next });
  },

  /**
   * Faces corrected by hand (editor "Mark faces"): the photo's face list is replaced and marked manual,
   * its `_mirrors` companion follows, and every untouched flyer is laid out again (the open one too).
   */
  setFaces: (assetId: string, faces: Crop[], others?: Crop[]) =>
    run('Faces', async () => {
      syncEditor();
      const { assets } = useProject.getState();
      const a = assets[assetId];
      if (!a?.analysis) return;
      const sorted = [...faces].sort((p, q) => q.w * q.h - p.w * p.h);
      // `others` (Faces dialog): crowd / poster faces, kept so mirrors still hide their copies.
      const otherFaces = others ?? a.analysis.otherFaces;
      // Learning (face-learning-plan.md §5.1): what the detector found (kept from the first change) vs what
      // the user saved, as labelled examples in the project and in this PC's learned list.
      const detected = a.analysis.detectedFaces ?? (a.analysis.facesManual ? [...(a.analysis.faces ?? []), ...(a.analysis.otherFaces ?? [])] : (a.analysis.faces ?? []));
      const faceLabels = labelFaces(a, detected, sorted, otherFaces ?? []);
      recordFaceLabels(a.analysis.hash ?? a.id, faceLabels);
      const analysis = {
        ...a.analysis,
        faces: sorted,
        facesManual: true,
        detectedFaces: detected,
        faceLabels,
        ...(otherFaces?.length ? { otherFaces } : { otherFaces: undefined }),
      };
      const next = { ...assets, [assetId]: { ...a, analysis } };
      const m = a.mirrorId ? next[a.mirrorId] : undefined;
      // The user's faces are exactly the members: the copies drop their pose-model heads too (model/heads.ts).
      if (m?.analysis) next[m.id] = { ...m, analysis: { ...m.analysis, faces: mirroredFaces(sorted), heads: undefined } };
      const mh = a.mirrorHId ? next[a.mirrorHId] : undefined;
      if (mh?.analysis) next[mh.id] = { ...mh, analysis: { ...mh.analysis, faces: mirroredFacesH(sorted), heads: undefined } };
      // Fingerprints for faces drawn by hand, then this show's known people (face-learning-plan.md §2.1).
      const withIds = await ensureFaceIds(next, [assetId]);
      useProject.setState({ assets: withIds, dirty: true });
      refreshIdentities(withIds);
      busy('Updating flyers…');
      await rebuildAll(await buildEnv());
      const { view, editingId, variants } = useProject.getState();
      if (view === 'editor' && editingId) {
        const v = variants.find((x) => x.id === editingId);
        if (v) useDoc.getState().loadDoc({ ...v.doc, assets: useProject.getState().assets }, null);
      }
      // Flyers of this photo held back for a face reason: rebuilt with the user's faces; the ones that
      // now keep every member join the gallery next to the photo's other flyers, the rest are dropped.
      const held = useProject.getState().heldBack.filter((h) => h.photoId === assetId);
      let back = 0;
      if (held.length) {
        useProject.setState((s) => ({ heldBack: s.heldBack.filter((h) => h.photoId !== assetId) }));
        const list = useProject.getState().variants;
        const lastOfPhoto = [...list].reverse().find((v) => v.recipe?.photoId === assetId)?.id;
        back = (await addGenerated(held.map((h) => h.recipe), lastOfPhoto, { skipCutFaces: true })).length;
      }
      notify(
        `${sorted.length} band face${sorted.length === 1 ? '' : 's'} on this photo; flyers updated` +
          (held.length ? `; ${back} of ${held.length} held-back flyers added` : ''),
      );
    }),

  /** Opens the Faces dialog on these photos, one after another (band-faces-plan.md §3.2). */
  openFaces: (photoIds: string[]) => {
    const ids = [...new Set(photoIds)].filter((id) => useProject.getState().assets[id]);
    if (ids.length) useProject.setState({ facesQueue: ids });
  },

  /** "Check faces" on the held-back flyers: the Faces dialog on every photo that has some. */
  checkHeldBack: () => actions.openFaces(useProject.getState().heldBack.map((h) => h.photoId)),

  /** "Skip them": the held-back flyers stay out; a small "Check faces" chip keeps the way back open. */
  skipHeldBack: () => useProject.setState({ heldBackDismissed: true }),

  /** Keep the photo in the pool but make no new flyers from it (or use it again). */
  setPhotoUsed: (photoId: string, used: boolean) => {
    const { show } = useProject.getState();
    const unused = new Set(show.unusedPhotoIds ?? []);
    if (used) unused.delete(photoId);
    else unused.add(photoId);
    useProject.setState({ show: { ...show, unusedPhotoIds: [...unused] }, dirty: true });
    notify(used ? 'Photo used again for new flyers' : 'Photo not used for new flyers; its flyers are dimmed');
  },

  /** Removes a photo from the pool and rejects its untouched flyers; starred or edited ones stay. */
  removePhoto: async (photoId: string) => {
    const { show, variants, assets } = useProject.getState();
    const mine = variants.filter((v) => v.recipe?.photoId === photoId);
    const kept = mine.filter((v) => v.starred || v.edited);
    const name = assets[photoId]?.name ?? 'this photo';
    const msg = `Remove “${name}” from the photos and reject its ${mine.length - kept.length} flyer(s)?` + (kept.length ? ` ${kept.length} starred or edited flyer(s) stay.` : '');
    if (!(await ask(msg))) return;
    useProject.setState({
      show: { ...show, photoIds: show.photoIds.filter((id) => id !== photoId), unusedPhotoIds: (show.unusedPhotoIds ?? []).filter((id) => id !== photoId) },
      variants: variants.map((v) => (v.recipe?.photoId === photoId && !v.starred && !v.edited ? { ...v, rejected: true } : v)),
      dirty: true,
    });
    notify(`Removed ${name}: ${mine.length - kept.length} flyer(s) rejected (see the Rejected tab)`);
  },

  /** A variation of one flyer: same layout + photo, some style choices changed (logo, treatment). Inserted next to it. */
  deriveVariant: (id: string, patch: Partial<Style>, format?: Recipe['format']) =>
    run('Variation', async () => {
      const src = useProject.getState().variants.find((v) => v.id === id);
      if (!src?.recipe) return;
      busy('Making variation…');
      await ensureMirrors(format === 'portrait-9x16' ? 1920 / 1080 : 0);
      const recipe = deriveRecipe(src.recipe, patch);
      if (format) recipe.format = format;
      await addGenerated([recipe], id);
    }),

  toggleStar: (id: string) => {
    const { variants, show, autoVariations: auto } = useProject.getState();
    const v = variants.find((x) => x.id === id);
    if (!v) return;
    useProject.getState().patchVariant(id, { starred: !v.starred, rejected: false });
    // Starring = "I like this": the engine adds its variations by itself.
    if (!v.starred && auto && v.recipe) {
      const extra = autoVariations(v.recipe, show, variants.flatMap((x) => (x.recipe ? [x.recipe] : [])));
      if (extra.length)
        void run('Variations', async () => {
          busy(`Adding ${extra.length} variations of the starred flyer…`);
          await addGenerated(extra, id);
          notify(`Added ${extra.length} variations next to the starred flyer`);
        });
    }
  },

  toggleReject: (id: string) => {
    const v = useProject.getState().variants.find((x) => x.id === id);
    if (v) useProject.getState().patchVariant(id, { rejected: !v.rejected, starred: false });
  },

  openVariant: (id: string) => {
    syncEditor();
    const v = useProject.getState().variants.find((x) => x.id === id);
    if (!v) return;
    useUi.setState({ editingTextId: null, guides: { xs: [], ys: [] }, view: { zoom: 1, panX: 0, panY: 0 } });
    useDoc.getState().loadDoc({ ...v.doc, assets: useProject.getState().assets }, null);
    useProject.setState({ view: 'editor', editingId: id });
  },

  backToGallery: () => {
    const id = useProject.getState().editingId;
    syncEditor();
    useProject.setState({ view: 'gallery', editingId: null });
    if (id) void refreshThumbs([id]);
  },

  /** "Skip" in the first dialog: one blank flyer, straight to the editor. */
  startBlank: () => {
    const v = newVariant(null, newDoc(useProject.getState().presetId));
    v.edited = true;
    useProject.setState((s) => ({ variants: [...s.variants, v] }));
    actions.openVariant(v.id);
  },

  // --- Files -------------------------------------------------------------------------------------

  newFile: () =>
    run('New', async () => {
      if (!(await confirmDiscard())) return;
      await backend.newProject();
      clearAssets();
      useProject.setState(initialProject());
      useDoc.getState().loadDoc(newDoc(), null);
      useUi.getState().openShowDialog('create');
    }),

  /** Opens the .flyer the app was started with (no dialog, nothing to discard yet). */
  openStartup: (name: string, json: string) => run('Open', () => openFromJson(name, json)),

  open: () =>
    run('Open', async () => {
      if (!(await confirmDiscard())) return;
      const res = await backend.openProject();
      if (!res) return;
      await openFromJson(res.name, res.json);
    }),

  /**
   * Missing photos → pick the folder that has them. Files are matched to the
   * missing images by name (then by shape when exactly one file fits) and re-attached.
   */
  relink: () =>
    run('Relink', async () => {
      const { missing, assets, variants } = useProject.getState();
      const wanted = () => missing.map((id) => assets[id]).filter((a) => a && !a.mirrorOf);
      // First the folder the project was started from (remembered, P3); ask only for what is still missing.
      let matched = 0;
      let res = { matched: 0, still: missing.filter((id) => !assets[id]?.mirrorOf) };
      const remembered = await backend.rescanSourceFolder();
      if (remembered) {
        busy(`Relinking ${missing.length} photos from the source folder…`);
        res = await relinkFromFiles(wanted(), remembered);
        matched += res.matched;
      }
      if (res.still.length) {
        const files = await backend.pickImageFolder();
        if (files) {
          busy(`Relinking ${res.still.length} photos…`);
          res = await relinkFromFiles(res.still.map((id) => assets[id]).filter(Boolean), files);
          matched += res.matched;
        } else if (!remembered) return;
      }
      // `_mirrors` companions come back from their relinked originals.
      const still = await repairMirrors([...res.still, ...missing.filter((id) => assets[id]?.mirrorOf)]);
      useProject.setState({ missing: still });
      void restoreCutouts();
      notify(
        still.length ? `Relinked ${matched} photo(s); ${still.length} still missing` : `Relinked ${matched} photo(s)`,
        still.length ? 'error' : 'ok',
      );
      void refreshThumbs(variants.map((v) => v.id));
    }),

  save: (saveAs = false) =>
    run('Save', async () => {
      syncEditor();
      const p = useProject.getState();
      const project = { presetId: p.presetId, show: p.show, assets: p.assets, variants: p.variants, heldBack: p.heldBack };
      let name: string | null;
      if (backend.inTauri) {
        const used = usedAssetIds(p.show, p.variants.map((v) => v.doc), p.assets);
        const files = Object.values(p.assets)
          .filter((a) => used.has(a.id))
          .map((a) => ({ name: assetFileName(a), blob: () => getBlob(a.id) }));
        const ref = (a: Asset) => ({ file: assetFileName(a) });
        const json = wasmSerializeProject(project, ref) ?? serializeProject(project, ref);
        name = await backend.saveProjectFiles(saveAs, files, json);
      } else {
        const embedded: Record<string, string> = {};
        for (const a of Object.values(p.assets)) {
          const b = getBlob(a.id);
          if (b) embedded[a.id] = await blobToDataUrl(b);
        }
        const ref = (a: Asset) => ({ src: embedded[a.id] });
        const json = wasmSerializeProject(project, ref) ?? serializeProject(project, ref);
        name = p.fileName ?? 'untitled.flyer';
        backend.downloadProject(json, name);
      }
      if (!name) return;
      useProject.setState({ fileName: name, dirty: false });
      notify(`Saved ${name}`);
    }),

  /** Exports the flyer open in the editor (save dialog). */
  exportPng: () =>
    run('Export', async () => {
      syncEditor();
      const doc = useDoc.getState().doc;
      const blob = await pngOf(doc);
      const saved = await backend.exportPng(blob, `${exportBase(doc)}-${doc.artboard.presetId}.png`);
      const res = photoResolution(doc);
      const soft = res && res.scale < LOW_RES ? ` · ⚠ the photo is enlarged ${(1 / res.scale).toFixed(1)}× and will look soft` : '';
      if (saved) notify(`Exported ${saved} (${doc.artboard.width}×${doc.artboard.height})${soft}`);
    }),

  /** Print PDF of the flyer open in the editor: 300 dpi JPEG, trim/bleed boxes, crop marks when it has a bleed. */
  exportPdf: () =>
    run('Export PDF', async () => {
      syncEditor();
      const doc = useDoc.getState().doc;
      const ab = doc.artboard;
      const bmp = await createImageBitmap(await pngOf(doc));
      const c = makeCanvas(bmp.width, bmp.height);
      get2d(c).drawImage(bmp, 0, 0);
      const jpeg = new Uint8Array(await (await canvasToBlob(c, 'image/jpeg', 0.95)).arrayBuffer());
      const bleed = Math.round((ab.bleed * bmp.width) / ab.width);
      const dpi = (300 * bmp.width) / ab.width;
      const title = exportBase(doc);
      const fileName = `${title}-${ab.presetId}.pdf`;
      const saved =
        backend.inTauri && rustAb.nativeRgbPdf
          ? await backend.exportRgbPdf(jpeg, fileName, bmp.width, bmp.height, bleed, dpi, title)
          : await backend.exportPng(new Blob([printPdf({ jpeg, width: bmp.width, height: bmp.height, bleed, dpi, title })], { type: 'application/pdf' }), fileName);
      bmp.close();
      const marks = ab.bleed > 0 ? ', crop marks' : '';
      if (saved) notify(`Exported ${saved} (RGB, 300 dpi${marks}). Ask the print shop to convert to CMYK.`);
    }),

  /** CMYK PDF/X-1a for print (desktop): converted in Rust through the print shop's profile. */
  exportPdfCmyk: () =>
    run('Export CMYK PDF', async () => {
      syncEditor();
      if (!backend.inTauri) {
        notify('CMYK PDF needs the desktop app.', 'error');
        return;
      }
      const doc = useDoc.getState().doc;
      const ab = doc.artboard;
      const png = await pngOf(doc);
      const bmp = await createImageBitmap(png);
      const w = bmp.width;
      bmp.close();
      busy('Converting to CMYK…');
      const r = await backend.exportCmykPdf(png, `${exportBase(doc)}-${ab.presetId}-cmyk.pdf`, Math.round((ab.bleed * w) / ab.width), (300 * w) / ab.width);
      if (!r) return;
      // Most presses want ≤ 300–320% total ink; SWOP's limit is 300%.
      const ink = r.tac > 320 ? ` · ⚠ up to ${r.tac}% ink: check with the print shop` : ` · max ink ${r.tac}%`;
      notify(`Exported ${r.file} (CMYK, PDF/X-1a, ${r.profile})${ink}`);
    }),

  /** Picks the print shop's CMYK profile (.icc) for CMYK PDFs. */
  choosePrintProfile: () =>
    run('Print profile', async () => {
      const name = await backend.choosePrintProfile();
      if (name) notify(`Print profile: ${name}`);
    }),

  /** Exports starred flyers (or the given ids) into one folder. */
  exportStarred: (ids?: string[]) =>
    run('Export', async () => {
      syncEditor();
      const { variants } = useProject.getState();
      const list = ids ? variants.filter((v) => ids.includes(v.id)) : variants.filter((v) => v.starred && !v.rejected);
      if (!list.length) {
        notify('Star some flyers first (☆ on each card).', 'error');
        return;
      }
      const dir = await backend.pickExportDir();
      if (!dir) return;
      const items = list.map((v, i) => ({
        v,
        fileName: `${exportBase(v.doc)}-${String(i + 1).padStart(2, '0')}-${layoutSlug(v)}${v.doc.artboard.presetId === 'portrait-9x16' ? '-9x16' : ''}.png`,
      }));
      let remaining = items;
      if (backend.inTauri && rustAb.nativeExport && list.length > 0) {
        try {
          busy(`Exporting ${list.length} flyers in parallel…`);
          const assetIds = new Set<string>();
          for (const { v } of items) {
            for (const el of v.doc.elements) {
              if (el.type === 'image' && el.visible) {
                assetIds.add(el.assetId);
                if (el.cutout?.maskId) assetIds.add(el.cutout.maskId);
              }
            }
          }
          await Promise.all(
            [...assetIds].map(async (id) => {
              const b = getBlob(id);
              if (b && b.type !== 'image/svg+xml') await backend.exportCacheAsset(id, b);
            }),
          );
          const fallbackIdx = await backend.exportBatchPngsNative(items.map((it) => ({ fileName: it.fileName, doc: it.v.doc })));
          remaining = fallbackIdx.map((idx) => items[idx]);
        } catch (e) {
          console.warn('native batch PNG export failed, falling back to Konva', e);
          remaining = items;
        } finally {
          await backend.exportClearCache().catch(() => {});
        }
      }
      let done = 0;
      busy(`Exporting 1/${remaining.length}…`);
      await mapLimit(remaining, outputsAtOnce(), async ({ v, fileName }) => {
        await backend.writeExport(await pngOf(v.doc), fileName);
        if (++done < remaining.length) busy(`Exporting ${done + 1}/${remaining.length}…`);
      });
      const soft = list.filter((v) => (photoResolution(v.doc)?.scale ?? 1) < LOW_RES).length;
      notify(`Exported ${list.length} flyer${list.length > 1 ? 's' : ''} to ${dir}${soft ? ` · ⚠ ${soft} with a low-res photo (soft when printed)` : ''}`);
    }),

  /** "+ QR": a QR code of `text` (a link) as an SVG image, bottom right of the safe area; saved with the project. */
  addQr: (text: string) =>
    run('Add QR code', async () => {
      const t = text.trim();
      if (!t) return;
      let svg: string;
      try {
        svg = qrSvg(t);
      } catch {
        notify('Too long for a QR code. Use a shorter link.');
        return;
      }
      const host = t.replace(/^https?:\/\//, '').split(/[/?#]/)[0].replace(/[^\w.-]+/g, '') || 'link';
      const [asset] = await importImageFiles([new File([svg], `QR ${host}.svg`, { type: 'image/svg+xml' })]);
      const { addImage, doc } = useDoc.getState();
      const ab = doc.artboard;
      const w = 0.16;
      const h = (w * ab.width) / ab.height;
      // Bottom right, inside the safe area (insets are measured from the trim edge, inside the bleed).
      const right = (ab.bleed + ab.safe.right) / ab.width;
      const bottom = (ab.bleed + ab.safe.bottom) / ab.height;
      addImage(asset, { w, x: 1 - right - w, y: 1 - bottom - h, name: 'QR code' });
    }),

  /** Adds images to the flyer open in the editor. */
  addImageFiles: (files: FileList | File[]) =>
    run('Add image', async () => {
      const { addImage, doc } = useDoc.getState();
      for (const asset of await importImageFiles(files)) {
        const w = 0.6;
        const hFrac = (w * doc.artboard.width * asset.aspect) / doc.artboard.height;
        addImage(asset, { w, x: (1 - w) / 2, y: Math.max(0, (1 - hFrac) / 2) });
      }
    }),
};

/** Opens a project from its JSON (the file dialog is in `actions.open`; tests call this directly). */
export async function openFromJson(name: string, json: string) {
  busy('Opening…');
  const file = wasmParseProject(json) ?? parseProject(json);
  clearAssets();
  const missing: string[] = [];
  for (const a of Object.values(file.assets)) {
    try {
      if (a.src) registerBlob(a.id, await dataUrlToBlob(a.src));
      else if (a.file && backend.inTauri) registerBlob(a.id, await backend.readProjectAsset(a.file, a.mime));
      else if (!a.cutoutOf) missing.push(a.id);
    } catch {
      if (!a.cutoutOf) missing.push(a.id); // a cut-out mask is made again below
    }
  }
  const assets = Object.fromEntries(Object.entries(file.assets).map(([id, a]) => [id, { ...a, src: undefined }]));
  const variants: Variant[] = file.variants.map((v) => ({
    id: v.id,
    recipe: v.recipe,
    starred: v.starred,
    rejected: v.rejected,
    edited: v.edited,
    doc: { artboard: v.artboard, elements: v.elements, show: file.show, assets },
  }));
  // Held-back flyers come back with the project (photos since removed from the pool are left out).
  const heldBack = (file.heldBack ?? []).filter((h) => file.show.photoIds.includes(h.photoId) && assets[h.photoId]);
  useProject.setState({ ...initialProject(), presetId: file.presetId, show: file.show, assets, variants, fileName: name, missing, heldBack });
  if (missing.length) {
    const still = await repairMirrors(missing);
    missing.splice(0, missing.length, ...still);
    useProject.setState({ missing: still });
  }
  // Desktop + photos embedded in the JSON (saved by the web version): Save writes them as files (P1).
  const embedded = backend.inTauri && Object.values(file.assets).some((a) => a.src);
  notify(
    missing.length
      ? `Opened ${name}: ${missing.length} photo(s) missing. Use Relink… to find them.`
      : embedded
        ? `Opened ${name}. Its photos are inside the file; Save will keep them as files in a ${name.replace(/\.flyer$/i, '')}.assets folder next to it.`
        : `Opened ${name}`,
    missing.length ? 'error' : 'ok',
  );
  void restoreCutouts();
  void refreshThumbs(variants.map((v) => v.id));
}

const baseName = (n: string) => n.replace(/\.[^.]+$/, '').toLowerCase();

/** Matches folder files to missing assets and re-attaches their pixels. */
export async function relinkFromFiles(missing: Asset[], files: backend.FolderImage[]) {
  const used = new Set<number>();
  let matched = 0;
  const still: string[] = [];
  const byName = new Map(files.map((f, i) => [baseName(f.name), i]));
  for (const a of missing) {
    let i = byName.get(a.name.toLowerCase());
    if (i === undefined || used.has(i)) {
      // Renamed file: accept a unique file with the same shape (aspect within 1%).
      const fits: number[] = [];
      for (const [k, f] of files.entries()) {
        if (used.has(k)) continue;
        const dims = await f.dimensions();
        if (dims && Math.abs(dims.h / dims.w - a.aspect) / a.aspect < 0.01) fits.push(k);
      }
      i = fits.length === 1 ? fits[0] : undefined;
    }
    if (i === undefined) {
      still.push(a.id);
      continue;
    }
    used.add(i);
    await relinkAsset(a.id, await files[i].read());
    matched++;
  }
  return { matched, still };
}

/** Layout part of an exported file name; set-times images say so in the flyer's language. */
function layoutSlug(v: Variant): string {
  const id = v.recipe?.templateId ?? 'custom';
  if (id === 'runsheet') return 'itinerario';
  if (id === 'comunicado') return isSpanish(localeFor(v.doc.show, navigator.language)) ? 'comunicado' : 'statement';
  if (id !== 'settimes') return id;
  return isSpanish(localeFor(v.doc.show, navigator.language)) ? 'horarios' : 'set-times';
}

function exportBase(doc: FlyerDoc): string {
  const head = headlineOf(doc.show).text || useProject.getState().fileName?.replace(/\.flyer$/i, '') || 'flyer';
  return [head, doc.show.date].filter(Boolean).join(' ');
}
