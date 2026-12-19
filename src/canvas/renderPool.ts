/**
 * A pool of render workers (`renderWorker.ts`): the editor's own Konva drawing code on several cores, for gallery
 * thumbnails and exports (docs/plans/performance/rust-ui-port-plan.md §4d–4e). A photo belongs to one worker,
 * which decodes the file itself, so each photo is in memory once and the page never decodes it for this.
 * Returns null when a worker can't draw a flyer identically (SVG images, which the page draws as vectors) or
 * workers can't start; the caller then draws it on the page in software mode, which gives the same pixels.
 */
import { getBlob } from '../lib/assets';
import { fontSources } from '../lib/fonts';
import type { FlyerDoc } from '../model/types';

interface Slot {
  worker: Worker;
  /** The file it has per asset id: a relinked or cleaned photo keeps its id but is sent again. */
  images: Map<string, Blob>;
  fonts: Set<string>;
  jobs: number;
}
let slots: Slot[] | null = null;
let broken = false;
let nextId = 1;
/** Which worker has a photo. */
const home = new Map<string, Slot>();
const waiting = new Map<number, (r: { blob?: Blob; error?: string }) => void>();

/** At most 3: a BRAILLE batch peaked at 2.9 GB with 6, 2.6 with 4 and 2.4-2.6 with 3, no more than the photo import itself (2026-12-18). */
export const RENDER_WORKERS = Math.max(1, Math.min(3, Math.floor((globalThis.navigator?.hardwareConcurrency || 2) / 2)));
/** A photo's flyers move to a free worker when its own is this many jobs busier (the photo is then loaded there too). */
const STEAL_AT = 6;
/** Workers close after this long with nothing to do: they hold decoded photos (memory-plan.md M3). */
const IDLE_CLOSE_MS = 20_000;
let idleTimer: ReturnType<typeof setTimeout> | undefined;

/** The image a software render draws, on the page and in a worker alike, with its size where attrs.ts reads it. */
export async function renderBitmap(blob: Blob): Promise<ImageBitmap> {
  const bmp = await createImageBitmap(blob);
  return Object.assign(bmp, { naturalWidth: bmp.width, naturalHeight: bmp.height });
}

function pool(): Slot[] | null {
  if (slots || broken) return slots;
  if (typeof OffscreenCanvas === 'undefined' || typeof Worker === 'undefined') {
    broken = true;
    return null;
  }
  try {
    slots = Array.from({ length: RENDER_WORKERS }, () => {
      const worker = new Worker(new URL('./renderWorker.ts', import.meta.url), { type: 'module' });
      const slot: Slot = { worker, images: new Map(), fonts: new Set(), jobs: 0 };
      worker.onmessage = (e: MessageEvent) => {
        waiting.get(e.data.id)?.(e.data);
        waiting.delete(e.data.id);
      };
      // A worker that can't load would leave its jobs waiting forever: everything goes back to the page.
      worker.onerror = () => {
        broken = true;
        closeRenderPool();
      };
      return slot;
    });
  } catch {
    broken = true;
  }
  return slots;
}

/** Stops the workers and frees their photos; the next render starts them again. */
export function closeRenderPool(): void {
  clearTimeout(idleTimer);
  for (const s of slots ?? []) s.worker.terminate();
  slots = null;
  home.clear();
  for (const done of waiting.values()) done({ error: 'render workers closed' });
  waiting.clear();
}

const imageIds = (doc: FlyerDoc) => [...new Set(doc.elements.flatMap((e) => (e.type === 'image' ? [e.assetId, ...(e.cutout ? [e.cutout.maskId] : [])] : [])))];

/** Whether a worker can draw this flyer exactly as the page does. */
export function workerCanDraw(doc: FlyerDoc): boolean {
  return imageIds(doc).every((id) => getBlob(id)?.type !== 'image/svg+xml');
}

function pick(p: Slot[], doc: FlyerDoc): Slot {
  const free = p.reduce((a, b) => (b.jobs < a.jobs ? b : a));
  const photo = doc.elements.find((e) => e.type === 'image' && e.bind === 'mainPhoto');
  if (!photo || photo.type !== 'image') return free;
  const own = home.get(photo.assetId);
  if (own && own.jobs - free.jobs < STEAL_AT) return own;
  if (!own) home.set(photo.assetId, free);
  return free;
}

/** Renders `doc` in a worker as `type` ('image/png' | 'image/jpeg'), or null (draw it on the page instead). */
export async function renderInWorker(doc: FlyerDoc, scale: number, type: string, quality?: number): Promise<Blob | null> {
  const p = pool();
  if (!p || !workerCanDraw(doc)) return null;
  clearTimeout(idleTimer);
  const slot = pick(p, doc);
  slot.jobs++;
  try {
    const families = [...new Set(doc.elements.flatMap((e) => (e.type === 'text' ? [e.fontFamily] : [])))];
    const all = (await Promise.all(families.map((f) => fontSources(f)))).flat();
    // Chosen and sent in one go (no await between), so the messages keep the order the worker relies on.
    const fonts = all.filter((f) => !slot.fonts.has(f.key));
    for (const f of fonts) slot.fonts.add(f.key);
    // null: the page no longer has this photo (its file went missing), so the worker must forget it too.
    const images: Record<string, Blob | null> = {};
    for (const id of imageIds(doc)) {
      const blob = getBlob(id);
      if (slot.images.get(id) === blob) continue; // already there, or never was: drawn as empty, as on the page
      images[id] = blob ?? null;
      if (blob) slot.images.set(id, blob);
      else slot.images.delete(id);
    }
    const id = nextId++;
    const res = await new Promise<{ blob?: Blob; error?: string }>((resolve) => {
      waiting.set(id, resolve);
      slot.worker.postMessage({ id, doc, scale, type, quality, images, fonts }, fonts.map((f) => f.buf));
    });
    if (!res.error) return res.blob ?? null;
    console.warn('render worker failed, drawing on the page', res.error);
  } catch (e) {
    console.warn('render worker failed, drawing on the page', e);
  } finally {
    slot.jobs--;
    if (slots?.every((s) => !s.jobs)) idleTimer = setTimeout(closeRenderPool, IDLE_CLOSE_MS);
  }
  return null;
}
