/**
 * Offscreen rendering of any FlyerDoc (no editor needed): used for gallery
 * thumbnails, PNG export and batch export.
 */
import { getBlob, getImage } from '../lib/assets';
import { releaseCanvas } from '../lib/canvas2d';
import { renderBitmap } from './renderPool';
import { ensureFamily } from '../lib/fonts';
import type { FlyerDoc } from '../model/types';
import { drawDoc } from './draw';

const imageIdsOf = (doc: FlyerDoc) => [...new Set(doc.elements.flatMap((e) => (e.type === 'image' ? [e.assetId, ...(e.cutout ? [e.cutout.maskId] : [])] : [])))];

async function prepareFonts(doc: FlyerDoc) {
  const families = new Set(doc.elements.flatMap((e) => (e.type === 'text' ? [e.fontFamily] : [])));
  await Promise.all([...families].map((f) => ensureFamily(f)));
  await document.fonts.ready;
}

/** Loads every font and image the flyer uses. */
export async function prepare(doc: FlyerDoc): Promise<Map<string, HTMLImageElement>> {
  await prepareFonts(doc);
  const imgs = new Map<string, HTMLImageElement>();
  await Promise.all(
    imageIdsOf(doc).map(async (id) => {
      try {
        imgs.set(id, await getImage(id));
      } catch {
        /* missing pixels: drawn as empty (a missing cut-out mask: the whole photo) */
      }
    }),
  );
  return imgs;
}

/** Renders the flyer; `scale` 1 = true size. */
export async function renderCanvas(doc: FlyerDoc, scale = 1, software = false): Promise<HTMLCanvasElement> {
  if (!software) {
    const imgs = await prepare(doc);
    return drawDoc(doc, scale, (id) => imgs.get(id) ?? null);
  }
  await prepareFonts(doc);
  // Software renders draw the same bitmap copies a render worker gets (renderPool.ts), so both match.
  const bitmaps = new Map<string, HTMLImageElement>();
  for (const id of imageIdsOf(doc)) {
    const blob = getBlob(id);
    try {
      if (blob?.type === 'image/svg+xml') bitmaps.set(id, await getImage(id));
      else if (blob) bitmaps.set(id, (await renderBitmap(blob)) as unknown as HTMLImageElement);
    } catch {
      /* undecodable: drawn as empty, as in a worker */
    }
  }
  try {
    return drawDoc(doc, scale, (id) => bitmaps.get(id) ?? null, true);
  } finally {
    for (const b of bitmaps.values()) if ('close' in b) (b as unknown as ImageBitmap).close();
  }
}

/** `software`: CPU canvases (the same pixels a render worker draws; `draw.ts`). */
export async function renderPng(doc: FlyerDoc, software = false): Promise<Blob> {
  const canvas = await renderCanvas(doc, 1, software);
  try {
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG encoding failed'))), 'image/png'),
    );
  } finally {
    releaseCanvas(canvas);
  }
}

/** Small JPEG data URL for the gallery. */
export async function renderThumbnail(doc: FlyerDoc, width = 320, software = false): Promise<string> {
  const canvas = await renderCanvas(doc, width / doc.artboard.width, software);
  try {
    return canvas.toDataURL('image/jpeg', 0.85);
  } finally {
    releaseCanvas(canvas);
  }
}
