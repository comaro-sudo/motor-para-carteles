/**
 * Palette order and ties (docs/plans/performance/hash-and-palette-ties-plan.md, part 2).
 *
 * `analyze` counts the saturated pixels of a 48 × 48 sample per 30° hue bucket and keeps the top 5
 * buckets as the photo's palette. When two buckets have almost the same count, a level or two of
 * decoding noise decides their order, and with it the colours of the photo's flyers (the generator
 * picks palette colours by position). So:
 * - buckets whose counts are within PALETTE_TIE of each other are ordered by hue (bucket index), not by
 *   count: the browser and the Rust import then agree on the order;
 * - when the top two are tied, the photo's colour flyers come in both versions (`Style.mainColor`).
 * The same rules are in src-tauri/src/imaging.rs (`rank_buckets`).
 */
import type { PhotoAnalysis } from './types';

/** Two counts are tied when the smaller is at least (1 − PALETTE_TIE) of the larger. */
export const PALETTE_TIE = 0.08;

export interface HueBucket {
  /** Hue bucket index 0–11 (30° each). */
  k: number;
  n: number;
  r: number;
  g: number;
  b: number;
}

const tied = (a: number, b: number) => Math.min(a, b) >= Math.max(a, b) * (1 - PALETTE_TIE);

/**
 * The palette buckets in order: at least `minCount` pixels, by count (most first), and within a run of
 * tied counts by hue. A run starts at the first bucket and holds every following bucket tied with that
 * first one. At most `max` buckets.
 */
export function rankBuckets(buckets: HueBucket[], minCount: number, max = 5): HueBucket[] {
  const sorted = buckets.filter((b) => b.n >= minCount).sort((a, b) => b.n - a.n || a.k - b.k);
  const out: HueBucket[] = [];
  for (let i = 0; i < sorted.length; ) {
    let j = i + 1;
    while (j < sorted.length && tied(sorted[i].n, sorted[j].n)) j++;
    out.push(...sorted.slice(i, j).sort((a, b) => a.k - b.k));
    i = j;
  }
  return out.slice(0, max);
}

/** The photo's two main colours are tied (its colour flyers come in both versions). */
export function topColoursTied(a: Pick<PhotoAnalysis, 'palette' | 'paletteCounts'> | undefined): boolean {
  const c = a?.paletteCounts;
  return !!c && c.length >= 2 && (a?.palette?.length ?? 0) >= 2 && tied(c[0], c[1]);
}

/** The palette with the two main colours exchanged (the second version), or as is. */
export function paletteFor(palette: string[], mainColor: 1 | 2 | undefined): string[] {
  return mainColor === 2 && palette.length >= 2 ? [palette[1], palette[0], ...palette.slice(2)] : palette;
}
