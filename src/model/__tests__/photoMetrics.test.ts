import { describe, expect, it } from 'vitest';
import { makeAsset } from '../doc';
import { planRecipes } from '../generator';
import { photoWeight, regionLuma, textColorForLuma, treatedLuma } from '../photoMetrics';
import { emptyShow } from '../doc';
import { GRID_H, GRID_W, type PhotoAnalysis } from '../types';
import { pairs } from './helpers';

/** Photo whose top half is white (1) and bottom half black (0). */
const split: PhotoAnalysis = {
  avg: '#808080',
  palette: [],
  lumaTop: 1,
  lumaMid: 0.5,
  lumaBottom: 0,
  grid: Array.from({ length: GRID_W * GRID_H }, (_, i) => (Math.floor(i / GRID_W) < GRID_H / 2 ? 1 : 0)),
};

describe('regionLuma', () => {
  it('reads the visible area through the crop', () => {
    expect(regionLuma(split, undefined, { x: 0, y: 0, w: 1, h: 0.3 })).toBeCloseTo(1);
    expect(regionLuma(split, undefined, { x: 0, y: 0.7, w: 1, h: 0.3 })).toBeCloseTo(0);
    // Crop showing only the bottom half: even the top of the frame is dark.
    expect(regionLuma(split, { x: 0, y: 0.5, w: 1, h: 0.5 }, { x: 0, y: 0, w: 1, h: 0.3 })).toBeCloseTo(0);
  });

  it('falls back to thirds without a grid', () => {
    const { grid: _g, ...old } = split;
    void _g;
    expect(regionLuma(old, undefined, { x: 0, y: 0, w: 1, h: 0.2 })).toBe(1);
    expect(regionLuma(old, undefined, { x: 0, y: 0.8, w: 1, h: 0.2 })).toBe(0);
  });

  it('duotone maps brightness between the inks; text colour flips', () => {
    expect(treatedLuma(0.9, { treatment: 'duotone', duotone: ['#000000', '#333333'] })).toBeLessThan(0.3);
    expect(textColorForLuma(0.9)).toBe('#111111');
    expect(textColorForLuma(0.1)).toBe('#ffffff');
  });
});

describe('photo ranking', () => {
  const photo = (name: string, sharpness: number, w: number, h: number, blown = 0, mean = 0.3) =>
    makeAsset({ name, width: w, height: h, analysis: { avg: '#777777', palette: ['#cc3344'], lumaTop: 0.3, lumaMid: 0.3, lumaBottom: 0.3, quality: { sharpness, blown, crushed: 0, mean } } });

  it('prefers sharp, well-exposed photos that fit the frame', () => {
    const sharpPortrait = photo('a', 0.02, 900, 1200);
    const blurryPortrait = photo('b', 0.002, 900, 1200);
    const sharpLandscape = photo('c', 0.02, 1400, 800);
    const blown = photo('d', 0.02, 900, 1200, 0.6);
    const pool = [sharpPortrait, blurryPortrait, sharpLandscape, blown];
    const w = (p: typeof sharpPortrait) => photoWeight(p, pool, 1.33);
    expect(w(sharpPortrait)).toBeGreaterThan(w(blurryPortrait));
    expect(w(sharpPortrait)).toBeGreaterThan(w(sharpLandscape));
    expect(w(sharpPortrait)).toBeGreaterThan(w(blown));
  });

  it('small files rank lower (soft when blown up)', () => {
    const big = photo('big', 0.02, 1440, 1920);
    const tiny = photo('tiny', 0.02, 443, 590);
    expect(photoWeight(tiny, [big, tiny], 1.33)).toBeLessThan(photoWeight(big, [big, tiny], 1.33) * 0.6);
  });

  it('penalizes photos with high background clutter', () => {
    const clean = photo('clean', 0.02, 900, 1200);
    const cluttered = photo('cluttered', 0.02, 900, 1200);
    // Add subject mask (centered subject) and high background contrast grid to cluttered photo
    cluttered.analysis = {
      ...cluttered.analysis!,
      subject: Array.from({ length: 24 * 32 }, (_, i) => (i % 24 > 6 && i % 24 < 18 ? 1 : 0)),
      grid: Array.from({ length: GRID_W * GRID_H }, (_, i) => (i % 2 === 0 ? 0 : 1)),
    };
    expect(photoWeight(cluttered, [clean, cluttered], 1.33)).toBeLessThan(photoWeight(clean, [clean, cluttered], 1.33));
    // Lineup penalizes clutter even more
    expect(photoWeight(cluttered, [clean, cluttered], 0.6, 'lineup')).toBeLessThan(photoWeight(cluttered, [clean, cluttered], 1.33));
  });

  it('very sharp (cluttered) photos get no bonus over merely sharp ones', () => {
    const a = photo('a', 0.015, 900, 1200); // above a third of the sharpest = "sharp enough"
    const b = photo('b', 0.04, 900, 1200);
    expect(photoWeight(a, [a, b], 1.33)).toBeCloseTo(photoWeight(b, [a, b], 1.33));
  });

  it('very dark photos keep their colours (no B&W, no duotone)', () => {
    const d = photo('dark', 0.02, 900, 1200, 0, 0.08);
    const show = { ...emptyShow(), headliner: 'X', date: '2027-01-16', venue: 'V', photoIds: [d.id] };
    const r = planRecipes({ show, assets: { [d.id]: d }, fontPairs: pairs, count: 30, seed: 4, existing: [] });
    expect(r.every((x) => x.style.treatment === 'color')).toBe(true);
  });

  it('planner gives strong photos more flyers and drops weak ones in big pools', () => {
    const good = Array.from({ length: 5 }, (_, i) => photo(`g${i}`, 0.02, 900, 1200));
    const weak = photo('weak', 0.0005, 1400, 700, 0.5);
    const assets = Object.fromEntries([...good, weak].map((a) => [a.id, a]));
    const show = { ...emptyShow(), headliner: 'X', date: '2027-01-16', venue: 'V', photoIds: [...good, weak].map((a) => a.id) };
    const r = planRecipes({ show, assets, fontPairs: pairs, count: 24, seed: 9, existing: [] });
    expect(r.filter((x) => x.photoId === weak.id).length).toBe(0);
    expect(new Set(r.map((x) => x.photoId)).size).toBe(5);
  });
});
