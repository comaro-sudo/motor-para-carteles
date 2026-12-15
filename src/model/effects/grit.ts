/**
 * Grit finishes (grit-effects-plan.md). Pure pixel maths on RGBA arrays, so they are unit-tested
 * without a browser; the Konva filter in canvas/attrs.ts is a thin wrapper. Sizes are given in pixels
 * of the array being processed, which the caller computes from artboard units, so a thumbnail and the
 * full-size export show the same pattern, just smaller. Deterministic (seeded).
 *
 * Halftone and dither were built and then removed (user, 2026-11-22: "didn't like" them, in colour or
 * B&W). Grain is the one finish left.
 */
import type { Pixels } from '../imaging/clean';

export type Finish = 'clean' | 'grain' | 'folds' | 'paper_folds';
export const FINISHES: Finish[] = ['clean', 'grain', 'folds', 'paper_folds'];
/** A saved finish this version can draw (older files may name removed ones: shown clean). */
export const knownFinish = (f: string | undefined): Finish => {
  if (f === 'grain') return 'grain';
  if (f === 'folds') return 'folds';
  if (f === 'paper_folds' || f === 'paper+folds') return 'paper_folds';
  return 'clean';
};

/** Grain cell size in artboard pixels (1080 px wide flyer) and strength (share of full range). */
export const GRAIN_CELL = 1.4;
export const GRAIN_STRENGTH = 0.09;

/** Small deterministic hash → 0..1 (integer inputs). */
export function hash01(x: number, y: number, seed: number): number {
  let h = (x * 374761393 + y * 668265263 + seed * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}

/** Smooth value noise, 0–1, with cells of `cell` px. */
function valueNoise(x: number, y: number, cell: number, seed: number): number {
  const gx = x / cell;
  const gy = y / cell;
  const x0 = Math.floor(gx);
  const y0 = Math.floor(gy);
  const fx = gx - x0;
  const fy = gy - y0;
  const s = (t: number) => t * t * (3 - 2 * t);
  const a = hash01(x0, y0, seed);
  const b = hash01(x0 + 1, y0, seed);
  const c = hash01(x0, y0 + 1, seed);
  const d = hash01(x0 + 1, y0 + 1, seed);
  return a + (b - a) * s(fx) + (c - a) * s(fy) + (a - b - c + d) * s(fx) * s(fy);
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

/** Paper: low-frequency mottling and faint fibres, multiplied in (5–8%). */
export function paper(px: Pixels, seed: number): void {
  const { data: d, width: W, height: H } = px;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      const m = 0.94 + 0.06 * (0.6 * valueNoise(x, y, W * 0.08, seed) + 0.4 * valueNoise(x, y, W * 0.02, seed + 1));
      const fibre = hash01(Math.floor(x / 3), Math.floor(y / (W * 0.01)), seed + 2) > 0.985 ? 0.96 : 1;
      for (let c = 0; c < 3; c++) d[i + c] = Math.round(d[i + c] * m * fibre + (c === 2 ? -2 : 2) * (1 - m) * 20);
    }
}

/** Folds: one horizontal and one vertical crease (thin highlight + soft shadow), seeded positions. */
export function folds(px: Pixels, seed: number): void {
  const { data: d, width: W, height: H } = px;
  const fy = H * (0.45 + hash01(7, 1, seed) * 0.1);
  const fx = W * (0.45 + hash01(8, 1, seed) * 0.1);
  const w = W * 0.012;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      const crease = (dist: number) => {
        const a = Math.abs(dist);
        if (a < 1.5) return 1.18; // bright ridge
        return dist > 0 ? 1 - 0.2 * Math.exp(-a / w) : 1 + 0.07 * Math.exp(-a / w); // shadow on one side
      };
      const f = crease(y - fy) * crease(x - fx);
      for (let c = 0; c < 3; c++) d[i + c] = Math.max(0, Math.min(255, Math.round(d[i + c] * f)));
    }
}
