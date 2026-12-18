/**
 * Web Worker: renders flyers with the same Konva code as `render.ts` (rust-ui-port-plan.md U1, option B), so
 * gallery thumbnails and exports can use several cores and stay identical to the editor's drawing.
 * Messages in: { id, doc, scale, type, quality, images?: { [assetId]: ImageBitmap }, fonts?: FontSource[] }
 * (images and fonts are sent once per worker and kept) · out: { id, blob } or { id, error }.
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

const images = new Map<string, ImageBitmap>();
const wasmReady = initImagingWasm().catch(() => false);

self.onmessage = async (e: MessageEvent) => {
  const { id, doc, scale, type, quality, images: newImages, fonts } = e.data as {
    id: number;
    doc: FlyerDoc;
    scale: number;
    type: string;
    quality?: number;
    images?: Record<string, ImageBitmap>;
    fonts?: FontSource[];
  };
  try {
    await wasmReady;
    for (const [k, bmp] of Object.entries(newImages ?? {})) {
      // attrs.ts reads the decoded size the way it does for an <img>.
      Object.assign(bmp, { naturalWidth: bmp.width, naturalHeight: bmp.height });
      images.set(k, bmp);
    }
    for (const f of fonts ?? []) {
      const ff = new FontFace(f.family, f.buf, { weight: f.weight, style: f.style });
      await ff.load();
      (self as unknown as { fonts: FontFaceSet }).fonts.add(ff);
    }
    // Software (CPU) canvases, as the page's software renders (draw.ts), so both give the same pixels.
    const canvas = drawDoc(doc, scale, (k) => (images.get(k) as unknown as HTMLImageElement | undefined) ?? null, true) as unknown as OffscreenCanvas;
    const blob = await canvas.convertToBlob({ type, quality });
    (self as unknown as Worker).postMessage({ id, blob });
  } catch (err) {
    (self as unknown as Worker).postMessage({ id, error: String(err) });
  }
};
