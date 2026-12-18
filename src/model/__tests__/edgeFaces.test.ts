/** Edge face search geometry (docs/plans/faces/edge-faces-plan.md). */
import { describe, expect, it } from 'vitest';
import { addTileFaces, edgeWindows, fromWindow, newEdgeFaces } from '../edgeFaces';

const netScale = (w: number, h: number) => Math.min(320 / w, 240 / h);

describe('edgeWindows', () => {
  for (const [name, w, h] of [['portrait', 1920, 2560], ['square', 2000, 2000], ['landscape', 2560, 1440]] as const)
    it(`${name}: every window is shown twice as large, they stay inside and cover all four edges`, () => {
      const wins = edgeWindows(w, h, 2);
      for (const t of wins) {
        expect(netScale(t.w * w, t.h * h) / netScale(w, h)).toBeGreaterThan(1.99);
        expect(Math.min(t.x, t.y)).toBeGreaterThanOrEqual(0);
        expect(Math.max(t.x + t.w, t.y + t.h)).toBeLessThanOrEqual(1 + 1e-9);
      }
      for (let i = 0; i <= 50; i++) {
        const p = i / 50;
        for (const [x, y] of [[0, p], [1, p], [p, 0], [p, 1]])
          expect(wins.some((t) => x >= t.x - 1e-9 && x <= t.x + t.w + 1e-9 && y >= t.y - 1e-9 && y <= t.y + t.h + 1e-9)).toBe(true);
      }
    });
  it('a full-height strip would gain nothing on a portrait photo (why these are windows)', () => {
    expect(netScale(0.3 * 1920, 2560)).toBeCloseTo(netScale(1920, 2560), 9);
  });
});

describe('newEdgeFaces', () => {
  const f = (x: number, y: number, score = 0.9, s = 0.1) => ({ box: { x, y, w: s, h: s }, score });
  it('keeps faces near an edge, not central ones', () => {
    expect(newEdgeFaces([f(0, 0.5), f(0.45, 0.45)], [], 0.6).map((r) => r.box.x)).toEqual([0]);
  });
  it('drops known faces, duplicates from overlapping windows and low scores', () => {
    expect(newEdgeFaces([f(0, 0.5), f(0.01, 0.51, 0.8), f(0.9, 0.2), f(0, 0.1, 0.4)], [{ x: 0.89, y: 0.2, w: 0.11, h: 0.1 }], 0.6)).toEqual([f(0, 0.5)]);
  });
  it('maps a window box back to the photo', () => {
    expect(fromWindow({ x: 0.5, y: 0, w: 0.5, h: 0.5 }, { x: 0.5, y: 0.5, w: 0.5, h: 0.5 })).toEqual({ x: 0.75, y: 0.5, w: 0.25, h: 0.25 });
  });
});
describe('addTileFaces', () => {
  const b = (x: number, s = 0.1) => ({ x, y: 0.3, w: s, h: s });
  const found = (x: number, score = 0.9, s = 0.1) => ({ box: b(x, s), score });
  it('adds only what the detector missed and keeps its boxes as they were', () => {
    const known = [b(0.1)];
    const r = addTileFaces(known, [found(0.11, 0.99), found(0.6)], 0.75);
    expect(r.faces).toEqual([b(0.1), b(0.6)]);
    expect(addTileFaces(known, [found(0.11, 0.99)], 0.75).faces).toBe(known);
  });
  it('works when the detector found nobody (punkis 4 (1))', () => {
    expect(addTileFaces([], [found(0.2), found(0.7, 0.8, 0.2)], 0.75).faces).toEqual([b(0.7, 0.2), b(0.2)]);
  });
  it('ignores weak finds, tiny background faces and crowds', () => {
    expect(addTileFaces([b(0.1)], [found(0.6, 0.7), found(0.8, 0.9, 0.04)], 0.75).added).toEqual([]);
    const crowd = Array.from({ length: 7 }, (_, i) => b(i * 0.12));
    expect(addTileFaces(crowd, [found(0.9)], 0.75).faces).toBe(crowd);
  });
});
