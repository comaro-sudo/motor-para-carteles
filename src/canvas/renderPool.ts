/**
 * A pool of render workers (`renderWorker.ts`): the editor's own Konva drawing code on several cores, for gallery
 * thumbnails and exports (rust-ui-port-plan.md U1, option B). Each worker gets every image and font it needs
 * once and keeps them. Returns null when a flyer can't be drawn identically in a worker (SVG images, which the
 * page draws as vectors) or workers can't start; the caller then draws it on the page as before.
 */
import { getBlob, getImage } from '../lib/assets';
import { fontSources } from '../lib/fonts';
import type { FlyerDoc } from '../model/types';

interface Slot {
  worker: Worker;
  images: Set<string>;
  fonts: Set<string>;
  jobs: number;
}
let slots: Slot[] | null = null;
let broken = false;
let nextId = 1;
const waiting = new Map<number, (r: { blob?: Blob; error?: string }) => void>();

/** How images are copied for the workers (premultiplied alpha or not); kept so tests can compare both. */
let bitmapOptions: ImageBitmapOptions = {};
export function setBitmapOptions(o: ImageBitmapOptions): void {
  bitmapOptions = o;
}

/**
 * The image a software render draws, on the page and in a worker alike: a bitmap copy of the page's decoded
 * <img>, with its size where attrs.ts reads it. Using the same kind of object on both sides keeps them identical.
 */
export async function renderBitmap(img: HTMLImageElement): Promise<ImageBitmap> {
  const bmp = await createImageBitmap(img, bitmapOptions);
  return Object.assign(bmp, { naturalWidth: bmp.width, naturalHeight: bmp.height });
}

export const RENDER_WORKERS = Math.max(1, Math.min(4, (globalThis.navigator?.hardwareConcurrency || 2) - 1));

function pool(): Slot[] | null {
  if (slots || broken) return slots;
  if (typeof OffscreenCanvas === 'undefined' || typeof Worker === 'undefined') {
    broken = true;
    return null;
  }
  try {
    slots = Array.from({ length: RENDER_WORKERS }, () => {
      const worker = new Worker(new URL('./renderWorker.ts', import.meta.url), { type: 'module' });
      const slot: Slot = { worker, images: new Set(), fonts: new Set(), jobs: 0 };
      worker.onmessage = (e: MessageEvent) => {
        slot.jobs--;
        waiting.get(e.data.id)?.(e.data);
        waiting.delete(e.data.id);
      };
      return slot;
    });
  } catch {
    broken = true;
  }
  return slots;
}

/** Whether a worker can draw this flyer exactly as the page does. */
export function workerCanDraw(doc: FlyerDoc): boolean {
  return doc.elements.every((e) => e.type !== 'image' || (getBlob(e.assetId)?.type !== 'image/svg+xml' && (!e.cutout || getBlob(e.cutout.maskId)?.type !== 'image/svg+xml')));
}

/** Renders `doc` in a worker as `type` ('image/png' | 'image/jpeg'), or null (draw it on the page instead). */
export async function renderInWorker(doc: FlyerDoc, scale: number, type: string, quality?: number): Promise<Blob | null> {
  const p = pool();
  if (!p || !workerCanDraw(doc)) return null;
  const slot = p.reduce((a, b) => (b.jobs < a.jobs ? b : a));
  slot.jobs++;
  try {
    const ids = [...new Set(doc.elements.flatMap((e) => (e.type === 'image' ? [e.assetId, ...(e.cutout ? [e.cutout.maskId] : [])] : [])))];
    const images: Record<string, ImageBitmap> = {};
    for (const id of ids) {
      if (slot.images.has(id)) continue;
      try {
        // A bitmap of the page's own decoded <img>, so the worker draws the very same pixels.
        images[id] = await renderBitmap(await getImage(id));
        slot.images.add(id);
      } catch {
        /* missing pixels: drawn as empty, as on the page */
      }
    }
    const families = [...new Set(doc.elements.flatMap((e) => (e.type === 'text' ? [e.fontFamily] : [])))];
    const fonts = (await Promise.all(families.map((f) => fontSources(f)))).flat().filter((f) => !slot.fonts.has(f.key));
    for (const f of fonts) slot.fonts.add(f.key);
    const id = nextId++;
    const res = await new Promise<{ blob?: Blob; error?: string }>((resolve) => {
      waiting.set(id, resolve);
      slot.worker.postMessage({ id, doc, scale, type, quality, images, fonts }, [...Object.values(images), ...fonts.map((f) => f.buf)]);
    });
    if (res.error) {
      console.warn('render worker failed, drawing on the page', res.error);
      return null;
    }
    return res.blob ?? null;
  } catch (e) {
    slot.jobs--;
    console.warn('render worker failed, drawing on the page', e);
    return null;
  }
}
