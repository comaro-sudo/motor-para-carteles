/**
 * Pure photo measurements used by templates and the generator:
 * - brightness of any area of the *visible* (cropped) photo, for text colour
 * - a weight per photo and frame shape, for ranking photos
 */
import { hexToHsl } from './color';
import { GRID_H, GRID_W, type Asset, type Crop, type PhotoAnalysis, type Style } from './types';

/**
 * Average brightness of `region` (fractions of the frame) of a photo shown with `crop`.
 * Uses the brightness grid; falls back to the per-third values for older assets.
 */
export function regionLuma(a: PhotoAnalysis | undefined, crop: Crop | undefined, region: Crop): number | undefined {
  if (!a) return undefined;
  const c = crop ?? { x: 0, y: 0, w: 1, h: 1 };
  const sx0 = c.x + region.x * c.w;
  const sy0 = c.y + region.y * c.h;
  const sx1 = sx0 + region.w * c.w;
  const sy1 = sy0 + region.h * c.h;
  if (a.grid?.length === GRID_W * GRID_H) {
    let sum = 0;
    let n = 0;
    for (let gy = 0; gy < GRID_H; gy++) {
      const cy = (gy + 0.5) / GRID_H;
      if (cy < sy0 || cy > sy1) continue;
      for (let gx = 0; gx < GRID_W; gx++) {
        const cx = (gx + 0.5) / GRID_W;
        if (cx < sx0 || cx > sx1) continue;
        sum += a.grid[gy * GRID_W + gx];
        n++;
      }
    }
    if (n) return sum / n;
    // Region smaller than a cell: use the cell under its centre.
    const gx = Math.min(GRID_W - 1, Math.floor(((sx0 + sx1) / 2) * GRID_W));
    const gy = Math.min(GRID_H - 1, Math.floor(((sy0 + sy1) / 2) * GRID_H));
    return a.grid[gy * GRID_W + gx];
  }
  const mid = (sy0 + sy1) / 2;
  return mid < 1 / 3 ? a.lumaTop : mid < 2 / 3 ? a.lumaMid : a.lumaBottom;
}

/** Brightness after the image treatment (duotone maps luminance between its two inks). */
export function treatedLuma(l: number, style: Pick<Style, 'treatment' | 'duotone'>): number {
  if (style.treatment === 'neon') return Math.min(1, l * 1.1 + 0.08);
  if (style.treatment !== 'duotone') return l;
  const d = hexToHsl(style.duotone[0]).l;
  const li = hexToHsl(style.duotone[1]).l;
  return d + (li - d) * l;
}

/** Black or white text over an area of this brightness. */
export const textColorForLuma = (l: number | undefined) => ((l ?? 0.3) > 0.56 ? '#111111' : '#ffffff');

/**
 * How suitable a photo is for a frame of aspect `frameAspect` (h/w), 0–1:
 * sharpness relative to the pool, exposure, and how much cropping the frame needs.
 */
export function photoWeight(photo: Asset, pool: Asset[], frameAspect: number): number {
  const q = photo.analysis?.quality;
  const maxSharp = Math.max(0, ...pool.map((p) => p.analysis?.quality?.sharpness ?? 0));
  // Only blur is penalised: anything above a third of the sharpest photo counts as sharp
  // (more "detail" usually means clutter, not quality).
  const s = q && maxSharp > 0 ? Math.min(1, q.sharpness / (maxSharp / 3)) : 1;
  // Blown highlights hurt; crushed blacks are normal on stage.
  const exposure = 1 - Math.min(0.6, Math.max(0, (q?.blown ?? 0) - 0.05) * 2);
  const ratio = Math.min(photo.aspect, frameAspect) / Math.max(photo.aspect, frameAspect);
  const fit = 0.6 + 0.4 * ratio; // frame shape matters, but cropping a good photo beats a bad one that fits
  // Small files look soft on a 1080+ px flyer: below 900 px on the short side, weight drops.
  const shortSide = Math.min(photo.width, photo.height);
  const resolution = Math.min(1, Math.max(0.2, shortSide / 900));
  return (0.35 + 0.65 * s) * exposure * fit * resolution;
}
