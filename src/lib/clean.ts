/**
 * Automatic image clean-up on import (image-cleanup-plan.md M1; user 2026-11-21: safe fixes apply by
 * themselves, with Revert). Reads pixels with an OffscreenCanvas, runs the pure checks in
 * model/imaging/clean.ts, and makes a cleaned copy: a new asset with `derivedFrom` = the original,
 * which stays registered (and saved) so Revert works.
 *
 * Photos: flat strips at the edges are cropped; the Instagram grid hover darkening is undone (its
 * ♥/💬 counts are recorded as overlays for a later fill-in). Logos: a flat background is keyed out
 * to a trimmed transparent PNG. Near-duplicates are found from the dHash (`dupes`).
 */
import { borderColour, duplicates, flatEdgeCrop, hoverOverlay, keyFlatBackground, undarken } from '../model/imaging/clean';
import type { Asset, CleanEdits, Crop } from '../model/types';
import { getBlob, importImageFile } from './assets';

/** Detection runs on a copy at most this wide/tall (fast; enough for strips and the hover overlay). */
const PROBE = 900;

async function pixelsOf(blob: Blob, maxSide = Infinity) {
  const bmp = await createImageBitmap(blob);
  try {
    const s = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
    const w = Math.max(1, Math.round(bmp.width * s));
    const h = Math.max(1, Math.round(bmp.height * s));
    const c = new OffscreenCanvas(w, h);
    const ctx = c.getContext('2d', { willReadFrequently: true })!;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bmp, 0, 0, w, h);
    return { canvas: c, ctx, image: ctx.getImageData(0, 0, w, h) };
  } finally {
    bmp.close();
  }
}

/** The pixels inside `c` (fractions) as a new image. */
function cropPixels(img: ImageData, c: Crop): ImageData {
  const x0 = Math.round(c.x * img.width);
  const y0 = Math.round(c.y * img.height);
  const w = Math.max(1, Math.round(c.w * img.width));
  const h = Math.max(1, Math.round(c.h * img.height));
  const out = new ImageData(w, h);
  for (let y = 0; y < h; y++) out.data.set(img.data.subarray(((y0 + y) * img.width + x0) * 4, ((y0 + y) * img.width + x0 + w) * 4), y * w * 4);
  return out;
}

const nameOf = (a: Asset, suffix: string) => `${a.name}_${suffix}`;

/** Makes the cleaned asset from fixed pixels (full analysis and face detection, like any import). */
async function derived(original: Asset, canvas: OffscreenCanvas, edits: CleanEdits, png: boolean): Promise<Asset> {
  const blob = await canvas.convertToBlob({ type: png ? 'image/png' : 'image/jpeg', quality: 0.92 });
  const ext = png ? 'png' : 'jpg';
  const a = await importImageFile(new File([blob], `${nameOf(original, 'clean')}.${ext}`, { type: blob.type }));
  return { ...a, derivedFrom: original.id, edits };
}

/** A photo's automatic clean-up, or null when it needs none. */
export async function cleanPhoto(original: Asset): Promise<Asset | null> {
  const blob = getBlob(original.id);
  if (!blob || original.mime === 'image/svg+xml') return null;
  const probe = await pixelsOf(blob, PROBE);
  // Strips first: a white page strip would otherwise look like the overlay's white icons.
  const strip = flatEdgeCrop(probe.image);
  const inner = strip ? cropPixels(probe.image, strip) : probe.image;
  const hoverInner = hoverOverlay(inner);
  // Back to whole-picture fractions (undarken works on the full picture before cropping).
  const hover = hoverInner && strip ? { x: strip.x + hoverInner.x * strip.w, y: strip.y + hoverInner.y * strip.h, w: hoverInner.w * strip.w, h: hoverInner.h * strip.h } : hoverInner;
  if (!hover && !strip) return null;
  const full = await pixelsOf(blob);
  const { canvas, ctx, image } = full;
  if (hover) {
    undarken(image, hover);
    ctx.putImageData(image, 0, 0);
  }
  let out = canvas;
  if (strip) {
    const W = canvas.width;
    const H = canvas.height;
    const sx = Math.round(strip.x * W);
    const sy = Math.round(strip.y * H);
    const sw = Math.round(strip.w * W);
    const sh = Math.round(strip.h * H);
    out = new OffscreenCanvas(sw, sh);
    out.getContext('2d')!.drawImage(canvas, sx, sy, sw, sh, 0, 0, sw, sh);
  }
  // Overlay boxes in the cropped picture's coordinates.
  const inCrop = (b: Crop): Crop => (strip ? { x: (b.x - strip.x) / strip.w, y: (b.y - strip.y) / strip.h, w: b.w / strip.w, h: b.h / strip.h } : b);
  const edits: CleanEdits = { ...(strip ? { crop: strip } : {}), ...(hover ? { undarken: true, overlays: [inCrop(hover)] } : {}) };
  return derived(original, out, edits, original.mime === 'image/png');
}

/** Flat-background logo → trimmed transparent PNG, or null (already transparent, or the background isn't flat). */
export async function cleanLogo(original: Asset): Promise<Asset | null> {
  const blob = getBlob(original.id);
  const bgKind = original.analysis?.background;
  if (!blob || original.mime === 'image/svg+xml' || bgKind === 'transparent') return null;
  const { canvas, ctx, image } = await pixelsOf(blob);
  const bg = borderColour(image);
  if (bg.spread > 0.05) return null; // textured or photo background: not a safe automatic fix (M3)
  const box = keyFlatBackground(image, bg.rgb);
  ctx.putImageData(image, 0, 0);
  const W = canvas.width;
  const H = canvas.height;
  const sw = Math.max(1, Math.round(box.w * W));
  const sh = Math.max(1, Math.round(box.h * H));
  const out = new OffscreenCanvas(sw, sh);
  out.getContext('2d')!.drawImage(canvas, Math.round(box.x * W), Math.round(box.y * H), sw, sh, 0, 0, sw, sh);
  const hex = `#${bg.rgb.map((c) => c.toString(16).padStart(2, '0')).join('')}`;
  return derived(original, out, { key: hex, crop: box }, true);
}

/** Photos that are near-duplicates of a better copy in the list (larger, in colour, sharper). */
export function dupes(photos: Asset[]): { id: string; of: string }[] {
  return duplicates(
    photos.map((p) => ({
      id: p.id,
      hash: p.analysis?.hash,
      aspect: p.aspect,
      grid: p.analysis?.grid,
      score: p.width * p.height * (p.analysis?.palette?.length ? 1.3 : 1) * (1 + (p.analysis?.quality?.sharpness ?? 0) * 10) * (p.derivedFrom ? 1.05 : 1),
    })),
  );
}

/** A short description of what the clean-up did, for the badge. */
export function describeEdits(e: CleanEdits | undefined): string {
  if (!e) return '';
  return [
    e.key ? 'background made transparent' : '',
    e.crop && !e.key ? 'flat strip cut off the edge' : '',
    e.undarken ? 'Instagram hover darkening undone' : '',
    e.overlays?.length ? 'app icons still in the middle (fill-in comes later)' : '',
  ]
    .filter(Boolean)
    .join(' · ');
}
