/**
 * Runtime image storage. The document only holds asset *metadata*; the pixels
 * live here as Blobs with object URLs, so 30+ band photos don't bloat the
 * state, the undo history or the JSON.
 */
import { moveHeads } from '../model/heads';
import { moveInstruments } from '../model/instruments';
import { detectFacesFull, FACE_WORKERS, mapLimit } from './faces';
import { learnedFaceThreshold } from './faceLearning';
import { create } from 'zustand';
import { rgbToHex, rgbToHsl, hslToRgb } from '../model/color';
import { makeAsset } from '../model/doc';
import { dHash, dHashMask } from '../model/imaging/clean';
import { rankBuckets } from '../model/palette';
import { GRID_H, GRID_W, type Asset, type PhotoAnalysis } from '../model/types';
import {
  importFolderPhotosNative,
  inTauri,
  makeMirrorNative,
  takeImportedBytes,
  thumbClearCache,
  type FolderImage,
} from './backend';
import { rustAb } from './rustAb';
import { canvasToBlob, get2d, makeCanvas, releaseCanvas, type AnyCanvas } from './canvas2d';

/** Imported photos are downscaled to this long side (plenty for 1080-wide social formats and A5 print). */
export const MAX_SIDE = 2560;

interface AssetStore {
  urls: Record<string, string>;
}
export const useAssetUrls = create<AssetStore>(() => ({ urls: {} }));

const blobs = new Map<string, Blob>();
const images = new Map<string, Promise<HTMLImageElement>>();

export function registerBlob(id: string, blob: Blob): string {
  const old = useAssetUrls.getState().urls[id];
  if (old) URL.revokeObjectURL(old);
  const url = URL.createObjectURL(blob);
  blobs.set(id, blob);
  images.delete(id);
  useAssetUrls.setState((s) => ({ urls: { ...s.urls, [id]: url } }));
  return url;
}

export const getBlob = (id: string) => blobs.get(id);
export const assetUrl = (id: string) => useAssetUrls.getState().urls[id];
export const hasPixels = (id: string) => blobs.has(id);

/** Decoded image for an asset (cached). */
export function getImage(id: string): Promise<HTMLImageElement> {
  let p = images.get(id);
  if (!p) {
    const url = assetUrl(id);
    p = url ? loadImageElement(url) : Promise.reject(new Error(`Missing image ${id}`));
    images.set(id, p);
  }
  return p;
}

/** What the asset caches hold, for the memory report (docs/plans/performance/memory-plan.md §2). */
export async function assetMemoryStats() {
  let blobBytes = 0;
  for (const b of blobs.values()) blobBytes += b.size;
  let decoded = 0;
  let decodedBytes = 0;
  for (const p of images.values()) {
    const img = await p.catch(() => null);
    if (!img) continue;
    decoded++;
    decodedBytes += img.naturalWidth * img.naturalHeight * 4;
  }
  return { blobs: blobs.size, blobMb: +(blobBytes / 2 ** 20).toFixed(1), decodedImages: decoded, decodedMb: +(decodedBytes / 2 ** 20).toFixed(1) };
}

export function clearAssets() {
  for (const url of Object.values(useAssetUrls.getState().urls)) URL.revokeObjectURL(url);
  blobs.clear();
  images.clear();
  useAssetUrls.setState({ urls: {} });
  void thumbClearCache();
}

export function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not decode image'));
    img.src = src;
  });
}

export const isImageFile = (f: File) => f.type.startsWith('image/');

/**
 * Embedded image (data: URL) → Blob, decoded directly. Not via fetch(): the desktop
 * app's Content Security Policy blocks fetching data: URLs, which made every embedded
 * photo "missing" when a web-saved .flyer was opened (todo P1).
 */
export async function dataUrlToBlob(src: string): Promise<Blob> {
  return decodeDataUrl(src);
}

export function decodeDataUrl(src: string): Blob {
  const comma = src.indexOf(',');
  if (!src.startsWith('data:') || comma < 0) throw new Error('Not a data: URL');
  const meta = src.slice(5, comma);
  const payload = src.slice(comma + 1);
  const mime = meta.split(';')[0] || 'application/octet-stream';
  if (meta.endsWith(';base64')) {
    const bin = atob(payload);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type: mime });
  }
  return new Blob([decodeURIComponent(payload)], { type: mime });
}

/** Re-attaches pixels to an existing asset from a file (same id, same metadata), downscaled like an import. */
export async function relinkAsset(id: string, file: Blob): Promise<void> {
  let blob: Blob = file;
  if (file.type !== 'image/svg+xml') {
    const bmp = await createImageBitmap(file);
    try {
      const scale = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
      if (scale < 1) {
        const c = makeCanvas(Math.round(bmp.width * scale), Math.round(bmp.height * scale));
        const ctx = get2d(c);
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(bmp, 0, 0, c.width, c.height);
        blob = await canvasToBlob(c, file.type === 'image/png' ? 'image/png' : 'image/jpeg', 0.92);
        releaseCanvas(c);
      }
    } finally {
      bmp.close();
    }
  }
  registerBlob(id, blob);
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

// --- `_mirrors` companions (model/mirror.ts) -------------------------------------------

/** The original with flipped copies above and below (3× as tall), as a JPEG/PNG blob. */
async function mirrorBlob(original: Asset): Promise<{ blob: Blob; bmp: ImageBitmap } | null> {
  const src = getBlob(original.id);
  if (!src) return null;
  const img = await createImageBitmap(src);
  try {
    const w = img.width;
    const h = img.height;
    const c = makeCanvas(w, h * 3);
    const ctx = get2d(c);
    ctx.drawImage(img, 0, h); // middle: the original
    ctx.save();
    ctx.scale(1, -1);
    ctx.drawImage(img, 0, -h); // top: flipped, its bottom edge meets the original's top edge
    ctx.drawImage(img, 0, -3 * h); // bottom: flipped, its top edge meets the original's bottom edge
    ctx.restore();
    // Reflections fade darker away from the original (seamless at the joins), so a big reflection
    // below a wide photo (BRAILLE 383) reads as a reflection, not as a second band upside down.
    const fade = (y0: number, y1: number) => {
      const g = ctx.createLinearGradient(0, y0, 0, y1);
      g.addColorStop(0, 'rgba(0,0,0,0)');
      g.addColorStop(1, 'rgba(0,0,0,0.5)');
      ctx.fillStyle = g;
      ctx.fillRect(0, Math.min(y0, y1), w, Math.abs(y1 - y0));
    };
    fade(h, 0); // top copy: dark at the very top
    fade(2 * h, 3 * h); // bottom copy: dark at the very bottom
    const blob = await canvasToBlob(c, original.mime === 'image/png' ? 'image/png' : 'image/jpeg', 0.9);
    const bmp = 'transferToImageBitmap' in c ? c.transferToImageBitmap() : await createImageBitmap(c);
    return { blob, bmp };
  } finally {
    img.close();
  }
}

/** Makes the `<name>_mirrors` asset of a photo (pixels registered). Faces are the original's, moved to the middle third. */
export async function makeMirrorAsset(original: Asset, mapFaces: (f: NonNullable<PhotoAnalysis['faces']>) => NonNullable<PhotoAnalysis['faces']>): Promise<Asset | null> {
  if (inTauri && rustAb.nativeMirror && original.mime !== 'image/svg+xml') {
    const src = getBlob(original.id);
    if (src) {
      try {
        const res = await makeMirrorNative(src);
        const blob = await takeImportedBytes(res.token, res.mime);
        const analysis = res.analysis;
        if (original.analysis?.faces?.length) analysis.faces = mapFaces(original.analysis.faces);
        if (original.analysis?.heads) analysis.heads = moveHeads(original.analysis.heads, mapFaces); if (original.analysis?.instruments) analysis.instruments = moveInstruments(original.analysis.instruments, mapFaces);
        const asset = makeAsset({ name: `${original.name}_mirrors`, width: res.width, height: res.height, mime: res.mime, analysis, mirrorOf: original.id });
        registerBlob(asset.id, blob);
        return asset;
      } catch (e) {
        console.warn('native mirror failed, falling back to canvas', e);
      }
    }
  }
  const made = await mirrorBlob(original);
  if (!made) return null;
  try {
    const analysis = analyze(made.bmp, made.bmp.width, made.bmp.height);
    if (original.analysis?.faces?.length) analysis.faces = mapFaces(original.analysis.faces);
    if (original.analysis?.heads) analysis.heads = moveHeads(original.analysis.heads, mapFaces); if (original.analysis?.instruments) analysis.instruments = moveInstruments(original.analysis.instruments, mapFaces);
    const asset = makeAsset({ name: `${original.name}_mirrors`, width: made.bmp.width, height: made.bmp.height, mime: made.blob.type, analysis, mirrorOf: original.id });
    registerBlob(asset.id, made.blob);
    return asset;
  } finally {
    made.bmp.close();
  }
}

/** The original with horizontally flipped copies on the left and right (3× as wide), as a JPEG/PNG blob. */
async function mirrorBlobH(original: Asset): Promise<{ blob: Blob; bmp: ImageBitmap } | null> {
  const src = getBlob(original.id);
  if (!src) return null;
  const img = await createImageBitmap(src);
  try {
    const w = img.width;
    const h = img.height;
    const c = makeCanvas(w * 3, h);
    const ctx = get2d(c);
    ctx.drawImage(img, w, 0); // middle: the original
    ctx.save();
    ctx.scale(-1, 1);
    ctx.drawImage(img, -w, 0); // left: flipped, its right edge meets the original's left edge
    ctx.drawImage(img, -3 * w, 0); // right: flipped, its left edge meets the original's right edge
    ctx.restore();
    // Side reflections fade darker away from the joins so the original band stays the focus.
    const fade = (x0: number, x1: number) => {
      const g = ctx.createLinearGradient(x0, 0, x1, 0);
      g.addColorStop(0, 'rgba(0,0,0,0)');
      g.addColorStop(1, 'rgba(0,0,0,0.5)');
      ctx.fillStyle = g;
      ctx.fillRect(Math.min(x0, x1), 0, Math.abs(x1 - x0), h);
    };
    fade(w, 0); // left copy: dark at the far left
    fade(2 * w, 3 * w); // right copy: dark at the far right
    const blob = await canvasToBlob(c, original.mime === 'image/png' ? 'image/png' : 'image/jpeg', 0.9);
    const bmp = 'transferToImageBitmap' in c ? c.transferToImageBitmap() : await createImageBitmap(c);
    return { blob, bmp };
  } finally {
    img.close();
  }
}

/** Makes the horizontal `<name>_mirrors_h` asset of a photo (3× wide, pixels registered). */
export async function makeMirrorHAsset(original: Asset, mapFaces: (f: NonNullable<PhotoAnalysis['faces']>) => NonNullable<PhotoAnalysis['faces']>): Promise<Asset | null> {
  const made = await mirrorBlobH(original);
  if (!made) return null;
  try {
    const analysis = analyze(made.bmp, made.bmp.width, made.bmp.height);
    if (original.analysis?.faces?.length) analysis.faces = mapFaces(original.analysis.faces);
    if (original.analysis?.heads) analysis.heads = moveHeads(original.analysis.heads, mapFaces); if (original.analysis?.instruments) analysis.instruments = moveInstruments(original.analysis.instruments, mapFaces);
    const asset = makeAsset({ name: `${original.name}_mirrors_h`, width: made.bmp.width, height: made.bmp.height, mime: made.blob.type, analysis, mirrorOf: original.id, mirrorAxis: 'h' });
    registerBlob(asset.id, made.blob);
    return asset;
  } finally {
    made.bmp.close();
  }
}

/** Rebuilds the pixels of an existing `_mirrors` / `_mirrors_h` asset from its original (e.g. its file went missing). */
export async function rebuildMirrorPixels(mirror: Asset, original: Asset): Promise<boolean> {
  if (mirror.mirrorAxis === 'h') {
    const made = await mirrorBlobH(original);
    if (!made) return false;
    made.bmp.close();
    registerBlob(mirror.id, made.blob);
    return true;
  }
  if (inTauri && rustAb.nativeMirror && original.mime !== 'image/svg+xml') {
    const src = getBlob(original.id);
    if (src) {
      try {
        const res = await makeMirrorNative(src);
        const blob = await takeImportedBytes(res.token, res.mime);
        registerBlob(mirror.id, blob);
        return true;
      } catch (e) {
        console.warn('native mirror rebuild failed, falling back to canvas', e);
      }
    }
  }
  const made = await mirrorBlob(original);
  if (!made) return false;
  made.bmp.close();
  registerBlob(mirror.id, made.blob);
  return true;
}

// --- Import ------------------------------------------------------------------------

/**
 * Imports an image file: downscales big photos, measures colours/luminance,
 * registers the pixels and returns the asset metadata.
 */
/** Time spent per imported photo (ms), for the import benchmark (todo §Performance step 1). */
export interface ImportTiming {
  name: string;
  decode: number;
  resize: number;
  analyze: number;
  faces: number;
  subject: number;
}
export const importTimings: ImportTiming[] = [];

export async function importImageFile(file: File): Promise<Asset> {
  const name = file.name.replace(/\.[^.]+$/, '');
  if (file.type === 'image/svg+xml') {
    const url = URL.createObjectURL(file);
    try {
      const img = await loadImageElement(url);
      const width = img.naturalWidth || 300;
      const height = img.naturalHeight || 300;
      const asset = makeAsset({ name, width, height, mime: file.type, analysis: analyze(img, width, height) });
      registerBlob(asset.id, file);
      return asset;
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  const t0 = performance.now();
  const bmp = await createImageBitmap(file);
  const t: ImportTiming = { name, decode: performance.now() - t0, resize: 0, analyze: 0, faces: 0, subject: 0 };
  try {
    let tt = performance.now();
    let blob: Blob = file;
    let width = bmp.width;
    let height = bmp.height;
    const scale = Math.min(1, MAX_SIDE / Math.max(width, height));
    if (scale < 1) {
      width = Math.round(width * scale);
      height = Math.round(height * scale);
      const c = makeCanvas(width, height);
      const ctx = get2d(c);
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(bmp, 0, 0, width, height);
      const keepPng = file.type === 'image/png';
      blob = await canvasToBlob(c, keepPng ? 'image/png' : 'image/jpeg', 0.92);
      releaseCanvas(c);
    }
    t.resize = performance.now() - tt;
    tt = performance.now();
    // Analyse from a GPU-backed 1:1 canvas copy, not the CPU JPEG ImageBitmap directly: Edge samples
    // CPU sources differently when shrinking (up to 3 levels on ~32 % of values), whereas a GPU-backed
    // canvas uses plain bilinear matching Rust's `browser_resize` (user OK 2026-12-12;
    // docs/plans/performance/analysis-parity-plan.md → "Found 2026-12-12 (later)").
    const decoded = decodedPixels(bmp);
    const analysis = analyze(...decoded);
    releaseCanvas(decoded[0]);
    t.analyze = performance.now() - tt;
    tt = performance.now();
    // Faces, so crops can aim for them (best effort: no faces → previous cropping rule).
    try {
      // At the threshold learned from the user's corrections (0.75 until there is evidence); the near misses
      // are kept so faces drawn by hand can teach it (face-learning-plan.md §2.3).
      const { faces, candidates, edgeFaces } = await detectFacesFull(bmp, bmp.width, bmp.height, learnedFaceThreshold());
      if (faces.length) analysis.faces = faces;
      if (candidates.length) analysis.faceCandidates = candidates;
      if (edgeFaces?.length) analysis.edgeFaces = edgeFaces;
    } catch (e) {
      console.warn('face detection failed', e);
    }
    t.faces = performance.now() - tt;

    Object.assign(analysis, hashOf(bmp, bmp.width, bmp.height));
    importTimings.push(t);
    const asset = makeAsset({ name, width, height, mime: blob.type || file.type, analysis });
    registerBlob(asset.id, blob);
    return asset;
  } finally {
    bmp.close();
  }
}

/**
 * The bitmap's fully decoded pixels as a canvas (drawn 1:1, no resampling), with its size: what the analysis
 * shrinks. A canvas source is sampled like plain RGBA pixels, which `browser_resize.rs` reproduces.
 */
function decodedPixels(bmp: ImageBitmap): [AnyCanvas, number, number] {
  const c = makeCanvas(bmp.width, bmp.height);
  get2d(c).drawImage(bmp, 0, 0);
  return [c, bmp.width, bmp.height];
}

/** dHash of an image (near-duplicate check) and which of its bits are reliable. */
export function hashOf(src: CanvasImageSource, w: number, h: number): { hash: string; hashMask: string } {
  const c = makeCanvas(9, 8);
  const ctx = get2d(c, { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, 0, 0, w, h, 0, 0, 9, 8);
  const { data } = ctx.getImageData(0, 0, 9, 8);
  const g = Array.from({ length: 72 }, (_, i) => 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2]);
  // 0–255 scale: differences under ~1% count as equal.
  return { hash: dHash(g, 3), hashMask: dHashMask(g, 3) };
}

export async function importImageFiles(files: FileList | File[]): Promise<Asset[]> {
  // A few at once: face detection runs in a worker pool, decoding and analysis overlap with it.
  return mapLimit([...files].filter(isImageFile), FACE_WORKERS + 1, (f) => importImageFile(f));
}

/**
 * Imports images from a picked folder. On desktop (Tauri), raster photos are decoded, downscaled
 * and analyzed in parallel across all CPU cores in Rust (`rayon`), then face detection runs on
 * the downscaled bitmaps. In the browser (or for SVGs / fallback), uses `importImageFile`.
 */
export async function importFolderImages(files: FolderImage[]): Promise<Asset[]> {
  if (!files.length) return [];
  const toFile = async (f: FolderImage) => {
    const blob = await f.read();
    return new File([blob], f.name, { type: blob.type });
  };
  const raster =
    inTauri && rustAb.nativeImport
      ? files.filter((f) => f.index !== undefined && !/\.svg$/i.test(f.name))
      : [];
  if (!raster.length) {
    return mapLimit(files, FACE_WORKERS + 1, async (f) => importImageFile(await toFile(f)));
  }

  try {
    const t0 = performance.now();
    const native = await importFolderPhotosNative(raster.map((f) => f.index!));
    const nativeWall = performance.now() - t0;
    const byIndex = new Map(native.map((r) => [r.index, r]));
    const perPhotoNative = nativeWall / Math.max(1, native.length);

    return mapLimit(files, FACE_WORKERS + 1, async (f) => {
      const hit = f.index !== undefined ? byIndex.get(f.index) : undefined;
      if (!hit) return importImageFile(await toFile(f));
      const name = f.name.replace(/\.[^.]+$/, '');
      const blob = await takeImportedBytes(hit.token, hit.mime);
      const analysis: PhotoAnalysis = hit.analysis;
      const tFace0 = performance.now();
      try {
        const bmp = await createImageBitmap(blob);
        try {
          const { faces, candidates, edgeFaces } = await detectFacesFull(bmp, bmp.width, bmp.height, learnedFaceThreshold());
          if (faces.length) analysis.faces = faces;
          if (candidates.length) analysis.faceCandidates = candidates;
      if (edgeFaces?.length) analysis.edgeFaces = edgeFaces;
        } finally {
          bmp.close();
        }
      } catch (e) {
        console.warn('face detection failed', e);
      }
      importTimings.push({
        name,
        decode: perPhotoNative,
        resize: 0,
        analyze: 0,
        faces: performance.now() - tFace0,
        subject: 0,
      });
      const asset = makeAsset({ name, width: hit.width, height: hit.height, mime: hit.mime, analysis });
      registerBlob(asset.id, blob);
      return asset;
    });
  } catch (e) {
    console.warn('native folder import failed, falling back to browser path', e);
    return mapLimit(files, FACE_WORKERS + 1, async (f) => importImageFile(await toFile(f)));
  }
}

// --- Analysis -------------------------------------------------------------------------

const SAMPLE = 48;

/** Average colour, dominant hues and luminance per third, from a 48×48 sample. */
export function analyze(src: CanvasImageSource, w: number, h: number): PhotoAnalysis {
  const c = makeCanvas(SAMPLE, SAMPLE);
  const ctx = get2d(c, { willReadFrequently: true });
  ctx.drawImage(src, 0, 0, w, h, 0, 0, SAMPLE, SAMPLE);
  const { data } = ctx.getImageData(0, 0, SAMPLE, SAMPLE);

  let R = 0,
    G = 0,
    B = 0;
  const thirds = [0, 0, 0];
  const counts = [0, 0, 0];
  const buckets = Array.from({ length: 12 }, (_, k) => ({ k, n: 0, r: 0, g: 0, b: 0 }));

  for (let i = 0; i < SAMPLE * SAMPLE; i++) {
    const r = data[i * 4],
      g = data[i * 4 + 1],
      b = data[i * 4 + 2];
    R += r;
    G += g;
    B += b;
    const y = Math.floor(i / SAMPLE);
    const x = i % SAMPLE;
    // Brightness per third, measured in the centre band where centred text sits.
    if (x >= SAMPLE * 0.15 && x < SAMPLE * 0.85) {
      const t = Math.min(2, Math.floor((y / SAMPLE) * 3));
      thirds[t] += (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      counts[t]++;
    }
    const hsl = rgbToHsl({ r, g, b });
    if (hsl.s > 0.25 && hsl.l > 0.15 && hsl.l < 0.85) {
      const k = Math.floor(hsl.h / 30) % 12;
      const bk = buckets[k];
      bk.n++;
      bk.r += r;
      bk.g += g;
      bk.b += b;
    }
  }
  const n = SAMPLE * SAMPLE;
  // Most pixels first; tied counts in hue order, so a level of decoding noise can't swap them (model/palette.ts).
  const ranked = rankBuckets(buckets, n * 0.01);
  const palette = ranked
    .map((b) => {
      // Normalise to a usable, fairly saturated colour of that hue.
      const hsl = rgbToHsl({ r: b.r / b.n, g: b.g / b.n, b: b.b / b.n });
      return rgbToHex(hslToRgb({ h: hsl.h, s: Math.max(0.45, hsl.s), l: Math.min(0.6, Math.max(0.4, hsl.l)) }));
    });

  return {
    avg: rgbToHex({ r: R / n, g: G / n, b: B / n }),
    palette,
    paletteCounts: ranked.map((b) => b.n),
    lumaTop: thirds[0] / counts[0],
    lumaMid: thirds[1] / counts[1],
    lumaBottom: thirds[2] / counts[2],
    ...shapeOf(src, w, h),
    ...gridAndQuality(src, w, h),
  };
}

const Q = 160;

/** Brightness grid + sharpness/clipping, from a 160 px greyscale copy. */
function gridAndQuality(src: CanvasImageSource, w: number, h: number): Pick<PhotoAnalysis, 'grid' | 'quality'> {
  const qw = w >= h ? Q : Math.max(8, Math.round((Q * w) / h));
  const qh = h > w ? Q : Math.max(8, Math.round((Q * h) / w));
  const c = makeCanvas(qw, qh);
  const ctx = get2d(c, { willReadFrequently: true });
  ctx.drawImage(src, 0, 0, w, h, 0, 0, qw, qh);
  const { data } = ctx.getImageData(0, 0, qw, qh);
  const g = new Float32Array(qw * qh);
  let blown = 0;
  let crushed = 0;
  let total = 0;
  for (let i = 0; i < g.length; i++) {
    g[i] = (0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2]) / 255;
    total += g[i];
    if (g[i] > 0.97) blown++;
    if (g[i] < 0.03) crushed++;
  }
  // Variance of the 4-neighbour Laplacian.
  let sum = 0;
  let sum2 = 0;
  let n = 0;
  for (let y = 1; y < qh - 1; y++) {
    for (let x = 1; x < qw - 1; x++) {
      const i = y * qw + x;
      const lap = g[i - 1] + g[i + 1] + g[i - qw] + g[i + qw] - 4 * g[i];
      sum += lap;
      sum2 += lap * lap;
      n++;
    }
  }
  const mean = sum / n;
  const sharpness = sum2 / n - mean * mean;

  const grid: number[] = [];
  for (let gy = 0; gy < GRID_H; gy++) {
    for (let gx = 0; gx < GRID_W; gx++) {
      const x0 = Math.floor((gx * qw) / GRID_W), x1 = Math.floor(((gx + 1) * qw) / GRID_W);
      const y0 = Math.floor((gy * qh) / GRID_H), y1 = Math.floor(((gy + 1) * qh) / GRID_H);
      let s = 0;
      let k = 0;
      for (let y = y0; y < Math.max(y1, y0 + 1); y++) for (let x = x0; x < Math.max(x1, x0 + 1); x++) (s += g[y * qw + x]), k++;
      grid.push(Math.round((s / k) * 100) / 100);
    }
  }
  const r3 = (v: number) => Math.round(v * 1000) / 1000;
  const sorted = Float32Array.from(g).sort();
  const pct = (p: number) => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
  return {
    grid,
    quality: { sharpness: Math.round(sharpness * 1e6) / 1e6, blown: r3(blown / g.length), crushed: r3(crushed / g.length), mean: r3(total / g.length), levels: [r3(pct(0.02)), r3(pct(0.98))] },
  };
}

const SHAPE = 160;

/**
 * Background type and content box, so logos can be cut out and trimmed:
 * transparent PNG → alpha; otherwise the border colour is the background
 * and everything clearly different from it is content.
 */
function shapeOf(src: CanvasImageSource, w: number, h: number): Pick<PhotoAnalysis, 'background' | 'content'> {
  const c = makeCanvas(SHAPE, SHAPE);
  const ctx = get2d(c, { willReadFrequently: true });
  ctx.drawImage(src, 0, 0, w, h, 0, 0, SHAPE, SHAPE);
  const { data } = ctx.getImageData(0, 0, SHAPE, SHAPE);
  const luma = (i: number) => (0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]) / 255;

  let transparentPx = 0;
  let borderSum = 0;
  let borderN = 0;
  for (let y = 0; y < SHAPE; y++) {
    for (let x = 0; x < SHAPE; x++) {
      const i = (y * SHAPE + x) * 4;
      if (data[i + 3] < 200) transparentPx++;
      if (x === 0 || y === 0 || x === SHAPE - 1 || y === SHAPE - 1) {
        borderSum += luma(i);
        borderN++;
      }
    }
  }
  const transparent = transparentPx > SHAPE * SHAPE * 0.05;
  const borderLuma = borderSum / borderN;
  const background: PhotoAnalysis['background'] = transparent ? 'transparent' : borderLuma < 0.5 ? 'dark' : 'light';
  const isContent = (i: number) => (transparent ? data[i + 3] > 40 : Math.abs(luma(i) - borderLuma) > 0.25);

  let x0 = SHAPE, y0 = SHAPE, x1 = -1, y1 = -1;
  for (let y = 0; y < SHAPE; y++) {
    for (let x = 0; x < SHAPE; x++) {
      if (!isContent((y * SHAPE + x) * 4)) continue;
      if (x < x0) x0 = x;
      if (y < y0) y0 = y;
      if (x > x1) x1 = x;
      if (y > y1) y1 = y;
    }
  }
  if (x1 < 0) return { background, content: { x: 0, y: 0, w: 1, h: 1 } };
  const pad = 1;
  x0 = Math.max(0, x0 - pad);
  y0 = Math.max(0, y0 - pad);
  x1 = Math.min(SHAPE - 1, x1 + pad);
  y1 = Math.min(SHAPE - 1, y1 + pad);
  return { background, content: { x: x0 / SHAPE, y: y0 / SHAPE, w: (x1 - x0 + 1) / SHAPE, h: (y1 - y0 + 1) / SHAPE } };
}
