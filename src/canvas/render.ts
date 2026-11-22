/**
 * Offscreen rendering of any FlyerDoc (no editor needed): used for gallery
 * thumbnails, PNG export and batch export.
 */
import Konva from 'konva';
import { getImage } from '../lib/assets';
import { ensureFamily } from '../lib/fonts';
import type { FlyerDoc } from '../model/types';
import { imageAttrs, isFiltered, labelAttrs, outlinePad, tapeAttrs, textAttrs, textPathAttrs } from './attrs';

/** Loads every font and image the flyer uses. */
export async function prepare(doc: FlyerDoc): Promise<Map<string, HTMLImageElement>> {
  const families = new Set(doc.elements.flatMap((e) => (e.type === 'text' ? [e.fontFamily] : [])));
  await Promise.all([...families].map((f) => ensureFamily(f)));
  await document.fonts.ready;
  const imgs = new Map<string, HTMLImageElement>();
  await Promise.all(
    doc.elements.flatMap((e) => (e.type === 'image' ? [e.assetId, ...(e.cutout ? [e.cutout.maskId] : [])] : [])).map(async (id) => {
      if (imgs.has(id)) return;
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
export async function renderCanvas(doc: FlyerDoc, scale = 1): Promise<HTMLCanvasElement> {
  const imgs = await prepare(doc);
  const ab = doc.artboard;
  const container = document.createElement('div');
  const stage = new Konva.Stage({ container, width: ab.width, height: ab.height });
  try {
    const layer = new Konva.Layer();
    stage.add(layer);
    layer.add(new Konva.Rect({ width: ab.width, height: ab.height, fill: ab.background }));
    for (const el of doc.elements) {
      if (el.type === 'text') {
        const label = labelAttrs(el, ab);
        if (label) layer.add(new Konva.Shape(label));
        layer.add(el.arc ? new Konva.TextPath(textPathAttrs(el, ab)) : new Konva.Text(textAttrs(el, ab)));
      } else {
        const img = imgs.get(el.assetId) ?? null;
        const node = new Konva.Image(imageAttrs(el, ab, img, el.cutout ? imgs.get(el.cutout.maskId) : null));
        layer.add(node);
        if (img && isFiltered(el)) node.cache({ pixelRatio: Math.min(1, scale * 1.5) || 1, offset: outlinePad(el, ab) });
        const tape = tapeAttrs(el, ab);
        if (tape) layer.add(new Konva.Shape(tape));
      }
    }
    layer.draw();
    return stage.toCanvas({ pixelRatio: scale });
  } finally {
    stage.destroy();
  }
}

export async function renderPng(doc: FlyerDoc): Promise<Blob> {
  const canvas = await renderCanvas(doc, 1);
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG encoding failed'))), 'image/png'),
  );
}

/** Small JPEG data URL for the gallery. */
export async function renderThumbnail(doc: FlyerDoc, width = 320): Promise<string> {
  const canvas = await renderCanvas(doc, width / doc.artboard.width);
  return canvas.toDataURL('image/jpeg', 0.85);
}
