/**
 * Pure photo measurements used by templates and the generator:
 * - brightness of any area of the *visible* (cropped) photo, for text colour
 * - a weight per photo and frame shape, for ranking photos
 */
import { hexToHsl } from './color';
import { mirrorCoord } from './mirror';
import { clutterOf } from './subject';
import { GRID_H, GRID_W, type Asset, type Crop, type FlyerDoc, type ImageElement, type Levels, type PhotoAnalysis, type Style } from './types';

/**
 * Average brightness of `region` (fractions of the frame) of a photo shown with `crop`.
 * Uses the brightness grid; supports virtual 3×3 mirror crops extending outside [0, 1]×[0, 1]
 * (folding coordinates across the 0/1 seams and applying the edge-darken curve).
 */
export function regionLuma(a: PhotoAnalysis | undefined, crop: Crop | undefined, region: Crop): number | undefined {
  if (!a) return undefined;
  const c = crop ?? { x: 0, y: 0, w: 1, h: 1 };
  const sx0 = c.x + region.x * c.w;
  const sy0 = c.y + region.y * c.h;
  const sx1 = sx0 + region.w * c.w;
  const sy1 = sy0 + region.h * c.h;
  if (a.grid?.length === GRID_W * GRID_H) {
    // Fast path when fully inside [0, 1]×[0, 1]: exact same cell averaging as before.
    if (sx0 >= 0 && sy0 >= 0 && sx1 <= 1 && sy1 <= 1) {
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
      const gx = Math.max(0, Math.min(GRID_W - 1, Math.floor(((sx0 + sx1) / 2) * GRID_W)));
      const gy = Math.max(0, Math.min(GRID_H - 1, Math.floor(((sy0 + sy1) / 2) * GRID_H)));
      return a.grid[gy * GRID_W + gx];
    }
    // Virtual 3×3 mirrored region: sample 4×4 points across the region, folding outside [0, 1].
    let sum = 0;
    const steps = 4;
    for (let iy = 0; iy < steps; iy++) {
      const v = sy0 + ((iy + 0.5) / steps) * (sy1 - sy0);
      const mv = mirrorCoord(v);
      const dyOut = v < 0 ? -v : v > 1 ? v - 1 : 0;
      const gy = Math.min(GRID_H - 1, Math.floor(mv * GRID_H));
      for (let ix = 0; ix < steps; ix++) {
        const u = sx0 + ((ix + 0.5) / steps) * (sx1 - sx0);
        const mu = mirrorCoord(u);
        const dxOut = u < 0 ? -u : u > 1 ? u - 1 : 0;
        const gx = Math.min(GRID_W - 1, Math.floor(mu * GRID_W));
        const fade = Math.min(1, Math.max(dxOut, dyOut)) * 0.5;
        sum += a.grid[gy * GRID_W + gx] * (1 - fade);
      }
    }
    return sum / (steps * steps);
  }
  const mid = mirrorCoord((sy0 + sy1) / 2);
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

/** Mid-grey the levels aim for: a dark stage photo in B&W should still read as a photo, not a black square. */
const TARGET_MID = 0.42;

/**
 * Auto-levels for B&W and duotone (user todo: "dark stage photos turn near-black in B&W"):
 * stretch the photo's own black/white points (2nd/98th percentile) to the full range, then a
 * gamma that lifts its average towards mid-grey. Undefined when the photo needs nothing.
 */
export function autoLevels(a: PhotoAnalysis | undefined): Levels | undefined {
  const q = a?.quality;
  if (!q) return undefined;
  let [lo, hi] = q.levels ?? [Math.min(...(a.grid ?? [0])), Math.max(...(a.grid ?? [1]))];
  // Never clip more than a quarter of the range at either end.
  lo = Math.min(Math.max(0, lo), 0.25);
  hi = Math.max(Math.min(1, hi), 0.6);
  const mid = Math.min(1, Math.max(0.01, (q.mean - lo) / (hi - lo)));
  const gamma = mid < TARGET_MID ? Math.max(0.5, Math.log(TARGET_MID) / Math.log(mid)) : 1;
  if (lo < 0.03 && hi > 0.95 && gamma > 0.95) return undefined;
  const r = (v: number) => Math.round(v * 1000) / 1000;
  return { black: r(lo), white: r(hi), gamma: r(gamma) };
}

/** Brightness after auto-levels. */
export function leveledLuma(l: number, lv: Levels | undefined): number {
  if (!lv) return l;
  const t = Math.min(1, Math.max(0, (l - lv.black) / (lv.white - lv.black)));
  return t ** lv.gamma;
}

/** Black or white text over an area of this brightness. */
export const textColorForLuma = (l: number | undefined) => ((l ?? 0.3) > 0.56 ? '#111111' : '#ffffff');

/**
 * How suitable a photo is for a frame of aspect `frameAspect` (h/w), 0–1:
 * sharpness relative to the pool, exposure, and how much cropping the frame needs.
 */
export function photoWeight(photo: Asset, pool: Asset[], frameAspect: number, templateId?: string): number {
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
  // Clutter penalty: busy background texture outside the subject is penalized (especially for lineup's wide strip).
  const clutter = clutterOf(photo.analysis);
  const calm = clutter !== undefined ? Math.max(0.3, 1 - (templateId === 'lineup' ? 0.45 : 0.3) * clutter) : 1;
  return (0.35 + 0.65 * s) * exposure * fit * resolution * calm;
}

/**
 * Logo fallback (P3): with no file named logo.*, an image that looks like a logo — transparent, or
 * a flat plain border around a smaller content box — and has no faces. The dialog asks before using it.
 */
export function looksLikeLogo(a: Asset): boolean {
  const an = a.analysis;
  if (!an || an.faces?.length) return false;
  if (an.background === 'transparent') return true;
  const grid = an.grid;
  if (!grid || grid.length !== GRID_W * GRID_H) return false;
  const border: number[] = [];
  for (let y = 0; y < GRID_H; y++)
    for (let x = 0; x < GRID_W; x++) if (x === 0 || y === 0 || x === GRID_W - 1 || y === GRID_H - 1) border.push(grid[y * GRID_W + x]);
  const mean = border.reduce((s, v) => s + v, 0) / border.length;
  const sd = Math.sqrt(border.reduce((s, v) => s + (v - mean) ** 2, 0) / border.length);
  const c = an.content ?? { x: 0, y: 0, w: 1, h: 1 };
  return sd < 0.03 && (mean < 0.12 || mean > 0.88) && c.w * c.h < 0.7;
}

/** Below this many photo pixels per flyer pixel, the photo looks soft ("⚠ low-res"). */
export const LOW_RES = 0.75;

/**
 * Photo pixels vs flyer pixels for the main photo (photo-pool-plan.md part B): `scale` < 1 means
 * the photo is enlarged. `haveW` = photo pixels shown across the frame, `needW` = the frame's width
 * on the flyer. The `_mirrors` companion has the same width as its photo, so it counts the same.
 */
export function photoResolution(doc: FlyerDoc): { scale: number; haveW: number; needW: number; photoW: number; photoH: number } | undefined {
  const el = doc.elements.find((e): e is ImageElement => e.type === 'image' && e.bind === 'mainPhoto' && e.visible);
  const a = el && doc.assets[el.assetId];
  if (!el || !a?.width) return undefined;
  const needW = el.w * doc.artboard.width;
  const haveW = (el.crop?.w ?? 1) * a.width;
  const original = a.mirrorOf ? doc.assets[a.mirrorOf] : a;
  return { scale: haveW / needW, haveW: Math.round(haveW), needW: Math.round(needW), photoW: original?.width ?? a.width, photoH: original?.height ?? a.height };
}
