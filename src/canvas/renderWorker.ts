/**
 * Web Worker: renders flyers with the same Konva code as `render.ts` (rust-ui-port-plan.md §4d–4e), so gallery
 * thumbnails and exports can use several cores and stay identical to a software render on the page.
 * Messages in: { id, doc, scale, type, quality, images?: { [assetId]: Blob | null }, fonts?: FontSource[] }
 * (image files and fonts are sent once per worker and kept) · out: { id, blob } or { id, error }.
 */
import './workerShim';
import { drawDoc } from './draw';
import { initImagingWasm } from '../lib/imagingWasm';
import type { FlyerDoc } from '../model/types';

export interface FontSource {
  key: string;
  family: string;
  weight: string;
  style: string;
  buf: ArrayBuffer;
}

/** The photo files, and the few last decoded: a decoded photo is about 20 MB, and flyers come photo by photo. */
const files = new Map<string, Blob>();
const decoded = new Map<string, ImageBitmap | null>();
const KEEP_DECODED = 2;
const ready: Promise<unknown>[] = [initImagingWasm().catch(() => false)];
/** One flyer at a time, so a photo is never let go while another flyer is drawing it. */
let turn: Promise<void> = Promise.resolve();

async function imageOf(id: string): Promise<ImageBitmap | null> {
  let bmp = decoded.get(id);
  if (bmp === undefined) {
    const file = files.get(id);
    if (!file) return null;
    bmp = await decode(file);
  }
  decoded.delete(id); // newest last
  decoded.set(id, bmp);
  return bmp;
}

function forget(id: string) {
  decoded.get(id)?.close();
  decoded.delete(id);
}

async function decode(blob: Blob): Promise<ImageBitmap | null> {
  try {
    const bmp = await createImageBitmap(blob);
    // attrs.ts reads the decoded size the way it does for an <img>.
    return Object.assign(bmp, { naturalWidth: bmp.width, naturalHeight: bmp.height });
  } catch {
    return null; // undecodable: drawn as empty, as on the page
  }
}

async function loadFont(f: FontSource) {
  const ff = new FontFace(f.family, f.buf, { weight: f.weight, style: f.style });
  await ff.load();
  (self as unknown as { fonts: FontFaceSet }).fonts.add(ff);
}

self.onmessage = (e: MessageEvent) => {
  turn = turn.then(() => render(e.data as Job));
};

interface Job {
  id: number;
  doc: FlyerDoc;
  scale: number;
  type: string;
  quality?: number;
  images?: Record<string, Blob | null>;
  fonts?: FontSource[];
}

async function render({ id, doc, scale, type, quality, images, fonts }: Job) {
  for (const [k, blob] of Object.entries(images ?? {})) {
    forget(k);
    if (blob) files.set(k, blob);
    else files.delete(k);
  }
  for (const f of fonts ?? []) ready.push(loadFont(f).catch((err) => console.warn('Font face failed in a render worker', f.key, err))); // as on the page
  try {
    await Promise.all(ready);
    const loaded = new Map<string, ImageBitmap | null>();
    for (const el of doc.elements)
      if (el.type === 'image') for (const k of [el.assetId, el.cutout?.maskId]) if (k && !loaded.has(k)) loaded.set(k, await imageOf(k));
    // Software (CPU) canvases, as the page's software renders (draw.ts), so both give the same pixels.
    const canvas = drawDoc(doc, scale, (k) => (loaded.get(k) as unknown as HTMLImageElement | undefined) ?? null, true) as unknown as OffscreenCanvas;
    const blob = await canvas.convertToBlob({ type, quality });
    canvas.width = 0;
    canvas.height = 0;
    for (const k of [...decoded.keys()].slice(0, -KEEP_DECODED)) forget(k);
    (self as unknown as Worker).postMessage({ id, blob });
  } catch (err) {
    (self as unknown as Worker).postMessage({ id, error: String(err) });
  }
}
