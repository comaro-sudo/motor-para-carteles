/**
 * Runtime image storage. The document only holds asset *metadata*; the pixels
 * live here as Blobs with object URLs, so 30+ band photos don't bloat the
 * state, the undo history or the JSON.
 */
import { create } from 'zustand';
import { rgbToHex, rgbToHsl, hslToRgb } from '../model/color';
import { makeAsset } from '../model/doc';
import type { Asset, PhotoAnalysis } from '../model/types';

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

export function clearAssets() {
  for (const url of Object.values(useAssetUrls.getState().urls)) URL.revokeObjectURL(url);
  blobs.clear();
  images.clear();
  useAssetUrls.setState({ urls: {} });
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

export async function dataUrlToBlob(src: string): Promise<Blob> {
  return (await fetch(src)).blob();
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

// --- Import ------------------------------------------------------------------------

/**
 * Imports an image file: downscales big photos, measures colours/luminance,
 * registers the pixels and returns the asset metadata.
 */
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

  const bmp = await createImageBitmap(file);
  try {
    let blob: Blob = file;
    let width = bmp.width;
    let height = bmp.height;
    const scale = Math.min(1, MAX_SIDE / Math.max(width, height));
    if (scale < 1) {
      width = Math.round(width * scale);
      height = Math.round(height * scale);
      const c = new OffscreenCanvas(width, height);
      const ctx = c.getContext('2d')!;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(bmp, 0, 0, width, height);
      const keepPng = file.type === 'image/png';
      blob = await c.convertToBlob({ type: keepPng ? 'image/png' : 'image/jpeg', quality: 0.92 });
    }
    const asset = makeAsset({ name, width, height, mime: blob.type || file.type, analysis: analyze(bmp, bmp.width, bmp.height) });
    registerBlob(asset.id, blob);
    return asset;
  } finally {
    bmp.close();
  }
}

export async function importImageFiles(files: FileList | File[]): Promise<Asset[]> {
  const out: Asset[] = [];
  for (const f of [...files].filter(isImageFile)) out.push(await importImageFile(f));
  return out;
}

// --- Analysis -------------------------------------------------------------------------

const SAMPLE = 48;

/** Average colour, dominant hues and luminance per third, from a 48×48 sample. */
export function analyze(src: CanvasImageSource, w: number, h: number): PhotoAnalysis {
  const c = new OffscreenCanvas(SAMPLE, SAMPLE);
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(src, 0, 0, w, h, 0, 0, SAMPLE, SAMPLE);
  const { data } = ctx.getImageData(0, 0, SAMPLE, SAMPLE);

  let R = 0,
    G = 0,
    B = 0;
  const thirds = [0, 0, 0];
  const counts = [0, 0, 0];
  const buckets = Array.from({ length: 12 }, () => ({ n: 0, r: 0, g: 0, b: 0 }));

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
  const palette = buckets
    .filter((b) => b.n >= n * 0.01)
    .sort((a, b) => b.n - a.n)
    .slice(0, 5)
    .map((b) => {
      // Normalise to a usable, fairly saturated colour of that hue.
      const hsl = rgbToHsl({ r: b.r / b.n, g: b.g / b.n, b: b.b / b.n });
      return rgbToHex(hslToRgb({ h: hsl.h, s: Math.max(0.45, hsl.s), l: Math.min(0.6, Math.max(0.4, hsl.l)) }));
    });

  return {
    avg: rgbToHex({ r: R / n, g: G / n, b: B / n }),
    palette,
    lumaTop: thirds[0] / counts[0],
    lumaMid: thirds[1] / counts[1],
    lumaBottom: thirds[2] / counts[2],
  };
}
