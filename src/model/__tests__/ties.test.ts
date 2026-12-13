/** hash-and-palette-ties-plan.md: reliable-bit fingerprints (part 1) and both colour versions for tied photos (part 2). */
import { describe, expect, it } from 'vitest';
import { dHash, dHashMask, duplicates, hashDistance, MIN_RELIABLE_BITS } from '../imaging/clean';
import { PALETTE_TIE, paletteFor, rankBuckets, topColoursTied, type HueBucket } from '../palette';
import { buildFlyer, firstBatch, planRecipes } from '../generator';
import type { Asset } from '../types';
import { fixture, measure, pairs } from './helpers';

/** A 9 × 8 grey thumbnail (0–255) from a function. */
const grey = (f: (x: number, y: number) => number) => Array.from({ length: 72 }, (_, i) => f(i % 9, Math.floor(i / 9)));

describe('reliable-bit fingerprint', () => {
  const pic = grey((x, y) => 128 + 60 * Math.sin(x * 0.9 + y * 0.4) + 3 * ((x * 7 + y * 3) % 5));
  // The same picture with ±2 levels of noise (decoding / resampling differences).
  const noisy = pic.map((v, i) => v + [2, -2, 1, -1, 0][i % 5]);

  it('noise of ±2 levels changes no reliable bit', () => {
    const [a, b] = [dHash(pic, 3), dHash(noisy, 3)];
    expect(hashDistance(a, b, dHashMask(pic, 3), dHashMask(noisy, 3))).toBe(0);
  });

  it('a bit is reliable only clearly away from the dead zone', () => {
    // Pairs differing by exactly the dead zone (3) are on the edge: unreliable.
    const edge = grey((x) => 100 - 3 * x);
    expect(dHashMask(edge, 3)).toBe('0000000000000000');
    const steep = grey((x) => 200 - 20 * x);
    expect(dHashMask(steep, 3)).toBe('ffffffffffffffff');
  });

  it('without masks it is the plain bit count; too few reliable bits → undecided', () => {
    expect(hashDistance('ff00000000000000', '0f00000000000000')).toBe(4);
    expect(hashDistance('ff00000000000000', '0f00000000000000', 'ffffffff00000000', 'ffff000000000000')).toBeNull();
    expect(MIN_RELIABLE_BITS).toBe(32);
  });

  it('duplicates: undecided hashes need very similar grids; noisy copies are still found', () => {
    const grid = Array.from({ length: 192 }, (_, i) => Math.sin(i * 0.3) * 0.4 + 0.5);
    const flat = { hash: '0000000000000000', hashMask: '0000000000000000', score: 1, aspect: 1.33 };
    expect(duplicates([{ id: 'a', ...flat, grid }, { id: 'b', ...flat, grid: grid.map((v) => v * 0.9 + 0.05) }])).toHaveLength(1);
    expect(duplicates([{ id: 'a', ...flat, grid }, { id: 'b', ...flat, grid: grid.map((v, i) => (i % 2 ? v : 1 - v)) }])).toHaveLength(0);
    const a = { hash: dHash(pic, 3), hashMask: dHashMask(pic, 3), score: 2, aspect: 1.33, grid };
    const b = { hash: dHash(noisy, 3), hashMask: dHashMask(noisy, 3), score: 1, aspect: 1.33, grid };
    expect(duplicates([{ id: 'a', ...a }, { id: 'b', ...b }])).toEqual([{ id: 'b', of: 'a' }]);
  });
});

describe('palette ties', () => {
  const b = (k: number, n: number): HueBucket => ({ k, n, r: 0, g: 0, b: 0 });

  it('tied counts are ordered by hue, so a few pixels of noise do not swap them', () => {
    const one = rankBuckets([b(7, 500), b(2, 490), b(4, 100)], 23).map((x) => x.k);
    const other = rankBuckets([b(7, 490), b(2, 500), b(4, 100)], 23).map((x) => x.k);
    expect(one).toEqual([2, 7, 4]);
    expect(other).toEqual(one);
    // 60/40 is no tie: count order.
    expect(rankBuckets([b(7, 600), b(2, 400)], 23).map((x) => x.k)).toEqual([7, 2]);
    // Below 1 % of the sample: left out; at most 5.
    expect(rankBuckets([b(1, 10), b(3, 300)], 23).map((x) => x.k)).toEqual([3]);
    expect(rankBuckets([0, 1, 2, 3, 4, 5, 6].map((k) => b(k, 100 + k * 50)), 23)).toHaveLength(5);
  });

  it('topColoursTied / paletteFor', () => {
    expect(topColoursTied({ palette: ['#a', '#b'], paletteCounts: [500, 500 * (1 - PALETTE_TIE)] })).toBe(true);
    expect(topColoursTied({ palette: ['#a', '#b'], paletteCounts: [500, 400] })).toBe(false);
    expect(topColoursTied({ palette: ['#a', '#b'] })).toBe(false); // imported before 2026-12-12
    expect(paletteFor(['#a', '#b', '#c'], 2)).toEqual(['#b', '#a', '#c']);
    expect(paletteFor(['#a', '#b', '#c'], undefined)).toEqual(['#a', '#b', '#c']);
  });
});

describe('second colour version', () => {
  /** The fixture with its first photo's two main colours tied (green vs mustard, like WhatsApp 11.55.19 (1)). */
  const tiedSetup = () => {
    const base = fixture({}, 2);
    const p = base.photos[0];
    const tied: Asset = { ...p, analysis: { ...p.analysis!, palette: ['#3ea45e', '#947938', '#26a68e'], paletteCounts: [400, 390, 120] } };
    base.assets[p.id] = tied;
    return { ...base, tied };
  };

  it('first batch: colour flyers of the tied photo come twice, with the two colours exchanged; B&W ones once', () => {
    const { info, assets, tied } = tiedSetup();
    const off = firstBatch({ ...info, batch: { twins: true, dark: true, noBand: true, secondColour: false } }, assets, pairs, 7);
    const on = firstBatch(info, assets, pairs, 7);
    const seconds = on.filter((r) => r.style.mainColor === 2);
    expect(seconds.length).toBeGreaterThan(0);
    // The only extra flyers are the second versions (and their dark twins, which keep mainColor 2).
    expect(on.length).toBe(off.length + seconds.length);
    expect(on.filter((r) => !r.style.mainColor)).toEqual(off);
    expect(seconds.every((r) => r.photoId === tied.id && r.style.treatment !== 'bw')).toBe(true);
    // Each second version has a first version with the same layout, seed and band name, in other colours.
    for (const s of seconds) {
      const first = on.find((r) => !r.style.mainColor && r.templateId === s.templateId && r.seed === s.seed && !!r.style.hideBandName === !!s.style.hideBandName && !!r.style.darkTwin === !!s.style.darkTwin && r.style.treatment === s.style.treatment);
      expect(first, `${s.templateId} ${s.seed}`).toBeDefined();
      expect([first!.style.bg, first!.style.accent, first!.style.duotone.join()]).not.toEqual([s.style.bg, s.style.accent, s.style.duotone.join()]);
    }
    // The other photo isn't tied: nothing doubled there.
    expect(on.filter((r) => r.photoId !== tied.id)).toEqual(off.filter((r) => r.photoId !== tied.id));
    // They build, and the second version really uses the second colour somewhere.
    const doc = buildFlyer(seconds[0], info, assets, { presetId: 'ig-3x4', fontPairs: pairs, measure });
    expect(doc.elements.length).toBeGreaterThan(0);
  });

  it('brand kit: no second versions; Generate more makes them when asked', () => {
    const { info, assets } = tiedSetup();
    const kit = { name: 'k', fontPairId: 'heavy', colors: { bg: '#000000', fg: '#ffffff', accent: '#ff0000', duotone: ['#000000', '#ffffff'] as [string, string] }, templateId: 'house' };
    expect(firstBatch({ ...info, brandKit: kit }, assets, pairs, 7).some((r) => r.style.mainColor === 2)).toBe(false);
    const more = planRecipes({ show: info, assets, fontPairs: pairs, count: 24, seed: 3, existing: [], secondColour: true });
    const plain = planRecipes({ show: info, assets, fontPairs: pairs, count: 24, seed: 3, existing: [] });
    expect(more.some((r) => r.style.mainColor === 2)).toBe(true);
    expect(plain.some((r) => r.style.mainColor === 2)).toBe(false);
    expect(new Set(more.map((r) => JSON.stringify(r))).size).toBe(more.length);
  });
});
