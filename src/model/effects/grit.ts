/**
 * Grit finishes (grit-effects-plan.md M1): grain, halftone, dithering. Pure pixel maths on RGBA
 * arrays, so they are unit-tested without a browser; the Konva filters in canvas/attrs.ts are thin
 * wrappers. Sizes are given in pixels of the array being processed, which the caller computes from
 * artboard units, so a thumbnail and the full-size export show the same pattern, just smaller.
 * Every effect is deterministic (seeded).
 */
import type { Pixels } from '../imaging/clean';

export type Finish = 'clean' | 'grain' | 'halftone' | 'dither';
export const FINISHES: Finish[] = ['clean', 'grain', 'halftone', 'dither'];

/** Pattern sizes in artboard pixels (1080 px wide flyer): halftone dot pitch, grain cell, dither cell. */
export const HALFTONE_PITCH = 9;
export const GRAIN_CELL = 1.4;
export const DITHER_CELL = 2;
export const GRAIN_STRENGTH = 0.09;

/** Small deterministic hash → 0..1 (integer inputs). */
function hash01(x: number, y: number, seed: number): number {
  let h = (x * 374761393 + y * 668265263 + seed * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}

/** A stable seed from any string (e.g. the photo's id). */
export function seedOf(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

const luma = (r: number, g: number, b: number) => 0.299 * r + 0.587 * g + 0.114 * b;

/**
 * Film-like grain: luminance noise in cells of `cellPx`, a little stronger in the shadows, zero-mean
 * (the picture's brightness doesn't change). Alpha is kept.
 */
export function grain(px: Pixels, cellPx: number, strength: number, seed: number): void {
  const { data: d, width: W, height: H } = px;
  const cell = Math.max(1, cellPx);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      const n = hash01(Math.floor(x / cell), Math.floor(y / cell), seed) * 2 - 1; // −1..1
      const l = luma(d[i], d[i + 1], d[i + 2]) / 255;
      const amp = strength * 255 * (1.15 - 0.3 * l);
      for (let c = 0; c < 3; c++) d[i + c] = Math.max(0, Math.min(255, Math.round(d[i + c] + n * amp)));
    }
}

/**
 * Halftone: round dots on a grid rotated by `angle` (degrees), `pitchPx` apart. Each channel gets
 * its own screen angle (like CMY plates: angle, +60°, +30°), and dot area = how dark that channel is,
 * on white paper. A greyscale picture (all channels equal) gives one-ink black dots. Dot edges are
 * anti-aliased over one pixel.
 */
export function halftone(px: Pixels, pitchPx: number, angle = 45): void {
  const { data: d, width: W, height: H } = px;
  const p = Math.max(2, pitchPx);
  const src = new Uint8ClampedArray(d);
  const grey = (() => {
    for (let i = 0; i < src.length; i += 4) if (src[i] !== src[i + 1] || src[i] !== src[i + 2]) return false;
    return true;
  })();
  const angles = grey ? [angle] : [angle + 60, angle, angle + 30];
  // Value of channel c at the centre of a screen cell (nearest pixel).
  const at = (x: number, y: number, c: number) => {
    const xi = Math.min(W - 1, Math.max(0, Math.round(x)));
    const yi = Math.min(H - 1, Math.max(0, Math.round(y)));
    return src[(yi * W + xi) * 4 + c];
  };
  for (const [k, deg] of angles.entries()) {
    const a = (deg * Math.PI) / 180;
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        // Into screen space, find the cell centre, back to image space to sample the tone there.
        const u = x * cos + y * sin;
        const v = -x * sin + y * cos;
        const cu = (Math.floor(u / p) + 0.5) * p;
        const cv = (Math.floor(v / p) + 0.5) * p;
        const sx = cu * cos - cv * sin;
        const sy = cu * sin + cv * cos;
        const ink = 1 - at(sx, sy, grey ? 0 : k) / 255;
        const r = p * Math.sqrt(ink / Math.PI); // dot area = ink × cell area
        const dist = Math.hypot(u - cu, v - cv);
        const cover = Math.max(0, Math.min(1, r - dist + 0.5));
        const i = (y * W + x) * 4;
        const val = Math.round(255 * (1 - cover));
        if (grey) d[i] = d[i + 1] = d[i + 2] = val;
        else d[i + k] = val;
      }
  }
}

/** Error-diffusion kernels: [dx, dy, weight] (weights over the divisor). */
const KERNELS = {
  fs: { div: 16, taps: [[1, 0, 7], [-1, 1, 3], [0, 1, 5], [1, 1, 1]] },
  atkinson: { div: 8, taps: [[1, 0, 1], [2, 0, 1], [-1, 1, 1], [0, 1, 1], [1, 1, 1], [0, 2, 1]] },
} as const;
const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

/**
 * Dithering to 2 levels per channel (black/white for a greyscale picture; 8 colours otherwise), on a
 * coarse grid of `cellPx` so the pattern reads like a print. `method`: Floyd–Steinberg, Atkinson
 * (lighter, loses some tone on purpose) or ordered Bayer 4×4.
 */
export function dither(px: Pixels, cellPx: number, method: 'fs' | 'atkinson' | 'bayer' = 'fs'): void {
  const { data: d, width: W, height: H } = px;
  const cell = Math.max(1, cellPx);
  const gw = Math.max(1, Math.round(W / cell));
  const gh = Math.max(1, Math.round(H / cell));
  // Average each cell (box downsample).
  const g = new Float32Array(gw * gh * 3);
  const n = new Float32Array(gw * gh);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const gx = Math.min(gw - 1, Math.floor((x * gw) / W));
      const gy = Math.min(gh - 1, Math.floor((y * gh) / H));
      const k = gy * gw + gx;
      const i = (y * W + x) * 4;
      g[k * 3] += d[i];
      g[k * 3 + 1] += d[i + 1];
      g[k * 3 + 2] += d[i + 2];
      n[k]++;
    }
  for (let k = 0; k < gw * gh; k++) for (let c = 0; c < 3; c++) g[k * 3 + c] /= n[k] || 1;
  const out = new Uint8Array(gw * gh * 3);
  for (let c = 0; c < 3; c++) {
    if (method === 'bayer') {
      for (let y = 0; y < gh; y++)
        for (let x = 0; x < gw; x++) {
          const k = y * gw + x;
          out[k * 3 + c] = g[k * 3 + c] > ((BAYER4[(y % 4) * 4 + (x % 4)] + 0.5) / 16) * 255 ? 255 : 0;
        }
      continue;
    }
    const ker = KERNELS[method];
    const e = new Float32Array(gw * gh);
    for (let k = 0; k < gw * gh; k++) e[k] = g[k * 3 + c];
    for (let y = 0; y < gh; y++)
      for (let x = 0; x < gw; x++) {
        const k = y * gw + x;
        const v = e[k] >= 128 ? 255 : 0;
        const err = e[k] - v;
        out[k * 3 + c] = v;
        for (const [dx, dy, w] of ker.taps) {
          const xx = x + dx;
          const yy = y + dy;
          if (xx >= 0 && xx < gw && yy < gh) e[yy * gw + xx] += (err * w) / ker.div;
        }
      }
  }
  // Back to full size (nearest), alpha kept.
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const k = Math.min(gh - 1, Math.floor((y * gh) / H)) * gw + Math.min(gw - 1, Math.floor((x * gw) / W));
      const i = (y * W + x) * 4;
      d[i] = out[k * 3];
      d[i + 1] = out[k * 3 + 1];
      d[i + 2] = out[k * 3 + 2];
    }
}
