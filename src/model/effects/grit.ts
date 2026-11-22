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

export type Finish = 'clean' | 'grain';
export const FINISHES: Finish[] = ['clean', 'grain'];
/** A saved finish this version can draw (older files may name removed ones: shown clean). */
export const knownFinish = (f: string | undefined): Finish => (f === 'grain' ? 'grain' : 'clean');

/** Grain cell size in artboard pixels (1080 px wide flyer) and strength (share of full range). */
export const GRAIN_CELL = 1.4;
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
