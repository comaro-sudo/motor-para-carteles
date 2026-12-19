/**
 * Hides the upside-down face copies in a mirrored floor reflection (docs/plans/mirror/mirror-guards-plan.md).
 * User, 2026-12-13: light VHS by default; medium VHS and a soft blur as variations.
 *
 * Pure pixel code, mirrored line by line in `crates/flyer-imaging` (`mirror_faces`) so the Konva editor
 * and the Rust thumbnails/exports give the same pixels: f64 maths, `Math.round` (ties up), the grain
 * hash for randomness, three box-blur passes instead of a Gaussian.
 */
import type { Crop, MirrorFaceStyle } from '../types';
import { hash01 } from './grit';

export interface Px {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

export const MIRROR_FACE_STYLES: MirrorFaceStyle[] = ['vhs-light', 'vhs-medium', 'blur-soft'];
export const DEFAULT_MIRROR_FACE_STYLE: MirrorFaceStyle = 'vhs-light';
const STYLE_ID: Record<MirrorFaceStyle, number> = { 'blur-soft': 0, 'vhs-light': 1, 'vhs-medium': 2 };

/** Box radius whose three passes approximate a Gaussian of `sigma` px. */
export function boxRadius(sigma: number): number {
  return Math.max(1, Math.round((Math.sqrt(4 * sigma * sigma + 1) - 1) / 2));
}

/** Three passes of a horizontal + vertical box blur (edges clamped), RGB only. */
export function blur3(src: Float64Array, w: number, h: number, r: number): Float64Array {
  let a = Float64Array.from(src); // a copy: the passes swap buffers, and `src` is needed afterwards
  let b = new Float64Array(a.length);
  const n = 2 * r + 1;
  for (let pass = 0; pass < 3; pass++) {
    for (let y = 0; y < h; y++)
      for (let c = 0; c < 3; c++) {
        let sum = 0;
        for (let k = -r; k <= r; k++) sum += a[(y * w + Math.min(w - 1, Math.max(0, k))) * 4 + c];
        for (let x = 0; x < w; x++) {
          b[(y * w + x) * 4 + c] = Math.round(sum / n);
          sum += a[(y * w + Math.min(w - 1, x + r + 1)) * 4 + c] - a[(y * w + Math.max(0, x - r)) * 4 + c];
        }
      }
    [a, b] = [b, a];
    for (let x = 0; x < w; x++)
      for (let c = 0; c < 3; c++) {
        let sum = 0;
        for (let k = -r; k <= r; k++) sum += a[(Math.min(h - 1, Math.max(0, k)) * w + x) * 4 + c];
        for (let y = 0; y < h; y++) {
          b[(y * w + x) * 4 + c] = Math.round(sum / n);
          sum += a[(Math.min(h - 1, y + r + 1) * w + x) * 4 + c] - a[(Math.max(0, y - r) * w + x) * 4 + c];
        }
      }
    [a, b] = [b, a];
  }
  return a;
}

/** One region (px, clipped to the image) with one style: blur or VHS, blended in through a soft mask. */
export function faceFx(px: Px, rx: number, ry: number, rw: number, rh: number, style: MirrorFaceStyle, seed: number): void {
  const x0 = Math.max(0, rx);
  const y0 = Math.max(0, ry);
  const x1 = Math.min(px.width, rx + rw);
  const y1 = Math.min(px.height, ry + rh);
  const w = x1 - x0;
  const h = y1 - y0;
  if (w < 4 || h < 4) return;
  const src = new Float64Array(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      for (let c = 0; c < 4; c++) src[(y * w + x) * 4 + c] = px.data[((y0 + y) * px.width + x0 + x) * 4 + c];

  const id = STYLE_ID[style];
  let fx: Float64Array;
  let oval: boolean;
  let feather: number;
  if (id === 0) {
    fx = blur3(src, w, h, boxRadius(Math.max(1, w * 0.035)));
    oval = true;
    feather = w * 0.2;
  } else {
    const s = id === 1 ? 0.5 : 1;
    const shifted = new Float64Array(src.length);
    const amp = w * 0.04 * s;
    const dark = Math.max(0.2, 1 - 0.55 * s);
    const k = Math.max(1, Math.floor(w * 0.04 * s));
    for (let y = 0; y < h; y++) {
      // Sideways jitter per row: sum of three uniforms ≈ normal(0, 1).
      const nrm = (hash01(y, 1, seed) + hash01(y, 2, seed) + hash01(y, 3, seed) - 1.5) * 2;
      const shift = Math.round(nrm * amp);
      for (let x = 0; x < w; x++) {
        const sx = (((x - shift) % w) + w) % w;
        const rxs = (((sx - k) % w) + w) % w; // red channel shifted again (colour bleed)
        const f = y % 2 === 0 ? dark : 1;
        const o = (y * w + x) * 4;
        shifted[o] = Math.floor(src[(y * w + rxs) * 4] * f);
        shifted[o + 1] = Math.floor(src[(y * w + sx) * 4 + 1] * f);
        shifted[o + 2] = Math.floor(src[(y * w + sx) * 4 + 2] * f);
        shifted[o + 3] = src[o + 3];
      }
    }
    fx = blur3(shifted, w, h, boxRadius(Math.max(1, w * 0.015 * s)));
    oval = false;
    feather = w * 0.04;
  }

  // Soft mask: an oval (inset 10%) or a rectangle (inset 6%), edges feathered.
  const f = Math.max(1, feather);
  const cx = w / 2;
  const cy = h / 2;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      let sd: number;
      if (oval) {
        const ax = w * 0.4;
        const ay = h * 0.4;
        sd = (Math.sqrt((dx / ax) * (dx / ax) + (dy / ay) * (dy / ay)) - 1) * Math.min(ax, ay);
      } else {
        sd = Math.max(Math.abs(dx) - w * 0.44, Math.abs(dy) - h * 0.44);
      }
      const a = Math.min(1, Math.max(0, 0.5 - sd / (2.5 * f)));
      if (a <= 0) continue;
      const o = (y * w + x) * 4;
      const d = ((y0 + y) * px.width + x0 + x) * 4;
      for (let c = 0; c < 3; c++) px.data[d + c] = Math.round(src[o + c] * (1 - a) + fx[o + c] * a);
    }
}

/**
 * Applies the style to every hidden-face box of a mirrored image drawn at `px` size from `crop`
 * (photo coordinates; boxes from `floorBlurBoxes`, grown like the samples the user picked from).
 */
export function mirrorFaces(px: Px, crop: Crop, boxes: Crop[], style: MirrorFaceStyle, seed: number): void {
  for (const [i, b] of boxes.entries()) {
    const gx = b.x - 0.35 * b.w;
    const gy = b.y - 0.25 * b.h;
    const rx = Math.floor(((gx - crop.x) / crop.w) * px.width);
    const ry = Math.floor(((gy - crop.y) / crop.h) * px.height);
    const rw = Math.round(((1.7 * b.w) / crop.w) * px.width);
    const rh = Math.round(((1.5 * b.h) / crop.h) * px.height);
    faceFx(px, rx, ry, rw, rh, style, (seed + i * 101) >>> 0);
  }
}
