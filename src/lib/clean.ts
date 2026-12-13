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
import { detectScreenshotUi, detectTags } from '../model/imaging/repair';
import { findText, inpaint } from './ai';
import { canvasToBlob, get2d, makeCanvas, type AnyCanvas } from './canvas2d';
import { runWasmKeyFlatBackground } from './imagingWasm';

/** Detection runs on a copy at most this wide/tall (fast; enough for strips and the hover overlay). */
const PROBE = 900;

export async function suggestRepairRegions(asset: Asset): Promise<Crop[]> {
  const blob = getBlob(asset.id);
  if (!blob) return [];
  return detectTags((await pixelsOf(blob, 240)).image);
}

export async function suggestScreenshotRegions(asset: Asset): Promise<Crop[]> {
  const blob = getBlob(asset.id);
  if (!blob) return [];
  return detectScreenshotUi((await pixelsOf(blob, 240)).image)?.boxes ?? [];
}

async function pixelsOf(blob: Blob, maxSide = Infinity) {
  const bmp = await createImageBitmap(blob);
  try {
    const s = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
    const w = Math.max(1, Math.round(bmp.width * s));
    const h = Math.max(1, Math.round(bmp.height * s));
    const c = makeCanvas(w, h);
    const ctx = get2d(c, { willReadFrequently: true });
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
async function derived(original: Asset, canvas: AnyCanvas, edits: CleanEdits, png: boolean): Promise<Asset> {
  const blob = await canvasToBlob(canvas, png ? 'image/png' : 'image/jpeg', 0.92);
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
    out = makeCanvas(sw, sh);
    get2d(out).drawImage(canvas, sx, sy, sw, sh, 0, 0, sw, sh);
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
  const box = runWasmKeyFlatBackground(image, bg.rgb) ?? keyFlatBackground(image, bg.rgb);
  ctx.putImageData(image, 0, 0);
  const W = canvas.width;
  const H = canvas.height;
  const sw = Math.max(1, Math.round(box.w * W));
  const sh = Math.max(1, Math.round(box.h * H));
  const out = makeCanvas(sw, sh);
  get2d(out).drawImage(canvas, Math.round(box.x * W), Math.round(box.y * H), sw, sh, 0, 0, sw, sh);
  const hex = `#${bg.rgb.map((c) => c.toString(16).padStart(2, '0')).join('')}`;
  return derived(original, out, { key: hex, crop: box }, true);
}

/** Photos that are near-duplicates of a better copy in the list (larger, in colour, sharper). */
export function dupes(photos: Asset[]): { id: string; of: string }[] {
  return duplicates(
    photos.map((p) => ({
      id: p.id,
      hash: p.analysis?.hash,
      hashMask: p.analysis?.hashMask,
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
    e.overlays?.length ? 'app icons marked for repair' : '',
    e.fills?.length ? `${e.fills.length} repaired region(s)` : '',
    e.gradientKey ? 'gradient background removed' : '',
  ]
    .filter(Boolean)
    .join(' · ');
}

/** Manual M2 repair, always a derived asset; the caller previews before applying. */
/** Text regions found by the AI pack's detector (review them: graffiti and shirt prints count as text). */
export async function suggestTextRegions(asset: Asset): Promise<Crop[]> {
  const blob = getBlob(asset.id);
  return blob ? findText(blob) : [];
}

/** AI fill (MI-GAN) of the marked boxes, grown a little so edges blend; up to 45% of the image. */
async function aiRepair(original: Asset, blob: Blob, boxes: Crop[]): Promise<Asset> {
  const full = await pixelsOf(blob);
  const { width: W, height: H } = full.image;
  const mask = new Uint8Array(W * H).fill(255);
  const grow = Math.max(2, Math.round(Math.min(W, H) * 0.006));
  let holes = 0;
  for (const b of boxes) {
    const x0 = Math.max(0, Math.floor(b.x * W) - grow);
    const y0 = Math.max(0, Math.floor(b.y * H) - grow);
    const x1 = Math.min(W, Math.ceil((b.x + b.w) * W) + grow);
    const y1 = Math.min(H, Math.ceil((b.y + b.h) * H) + grow);
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (mask[y * W + x]) (mask[y * W + x] = 0), holes++;
  }
  if (!holes) throw new Error('Mark the areas to fill first.');
  if (holes > W * H * 0.45) throw new Error('Select a smaller area (under 45% of the image).');
  const keep = mask.slice();
  const rgba = await inpaint(full.image, mask);
  // Only masked pixels change: the rest stays the original, bit for bit.
  const out = full.image.data;
  for (let i = 0; i < W * H; i++) if (!keep[i]) for (let k = 0; k < 3; k++) out[i * 4 + k] = rgba[i * 4 + k];
  full.ctx.putImageData(full.image, 0, 0);
  const result = await derived(original, full.canvas, { ...original.edits, fills: [...(original.edits?.fills ?? []), ...boxes.map((box) => ({ box, method: 'ai' as const }))], overlays: (original.edits?.overlays ?? []).filter((o) => !boxes.some((r) => r.x <= o.x + 1e-6 && r.y <= o.y + 1e-6 && r.x + r.w >= o.x + o.w - 1e-6 && r.y + r.h >= o.y + o.h - 1e-6)) }, false);
  if (original.analysis?.facesManual && result.analysis) result.analysis = { ...result.analysis, facesManual: true, faces: original.analysis.faces };
  return result;
}

export async function repairImage(original: Asset, boxes: Crop[], mode: 'patch' | 'twin' | 'gradient' | 'ai', donor?: Asset): Promise<Asset> {
  const blob = getBlob(original.id);
  if (!blob) throw new Error('The original image is missing.');
  if (mode === 'ai') return aiRepair(original, blob, boxes);
  const target = await pixelsOf(blob, mode === 'patch' ? 900 : Infinity);
  const sourceBlob = donor && getBlob(donor.id);
  const source = sourceBlob ? await pixelsOf(sourceBlob) : undefined;
  const worker = new Worker(new URL('./repairWorker.ts', import.meta.url), { type: 'module' });
  try {
    const image = await new Promise<ImageData>((resolve, reject) => {
      worker.onmessage = (e) => e.data.error ? reject(new Error(e.data.error)) : resolve(new ImageData(new Uint8ClampedArray(e.data.image.data), e.data.image.width, e.data.image.height));
      worker.onerror = (e) => reject(new Error(e.message));
      worker.postMessage({ image: target.image, donor: source?.image, boxes, mode });
    });
    target.ctx.putImageData(image, 0, 0);
    // Keep the original pixels outside repaired regions, even when patch search uses a smaller copy.
    const full = mode === 'patch' ? await pixelsOf(blob) : target;
    if (full !== target) for (const box of boxes) {
      full.ctx.drawImage(target.canvas, box.x * target.canvas.width, box.y * target.canvas.height, box.w * target.canvas.width, box.h * target.canvas.height, box.x * full.canvas.width, box.y * full.canvas.height, box.w * full.canvas.width, box.h * full.canvas.height);
    }
    const result = await derived(original, full.canvas, {
      ...original.edits,
      ...(mode === 'gradient' ? { gradientKey: true } : { fills: [...(original.edits?.fills ?? []), ...boxes.map((box) => ({ box, method: mode, ...(donor ? { twinId: donor.id } : {}) }))], overlays: (original.edits?.overlays ?? []).filter((b) => !boxes.some((r) => r.x <= b.x + 1e-6 && r.y <= b.y + 1e-6 && r.x + r.w >= b.x + b.w - 1e-6 && r.y + r.h >= b.y + b.h - 1e-6)) }),
    }, true);
    if (original.analysis?.facesManual && result.analysis) {
      result.analysis = { ...result.analysis, facesManual: true, faces: original.analysis.faces };
    }
    return result;
  } finally { worker.terminate(); }
}
