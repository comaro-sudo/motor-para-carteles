import { describe, expect, it } from 'vitest';
import { borderColour, dHash, duplicates, flatEdgeCrop, hamming, hoverOverlay, keyFlatBackground, undarken, HOVER_DIM, type Pixels } from '../imaging/clean';

/** A W×H image filled by f(x, y) → [r, g, b, a?]. */
function img(W: number, H: number, f: (x: number, y: number) => number[]): Pixels {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const [r, g, b, a = 255] = f(x, y);
      data.set([r, g, b, a], (y * W + x) * 4);
    }
  return { data, width: W, height: H };
}
/** Busy "photo" content: a deterministic texture. */
const tex = (x: number, y: number) => {
  const v = (Math.sin(x * 0.37) + Math.cos(y * 0.23) + Math.sin((x + y) * 0.11)) * 40 + 120;
  return [v, v * 0.8 + 20, 255 - v];
};

describe('flat strips at the edges', () => {
  it('finds a white page strip under a post and black letterbox bars', () => {
    const page = flatEdgeCrop(img(100, 120, (x, y) => (y >= 108 ? [255, 255, 255] : tex(x, y))))!;
    expect(page.y).toBe(0);
    expect(page.h).toBeCloseTo(108 / 120, 2);
    const bars = flatEdgeCrop(img(120, 100, (x, y) => (x < 10 || x >= 110 ? [0, 0, 0] : tex(x, y))))!;
    expect(bars.x).toBeCloseTo(10 / 120, 2);
    expect(bars.w).toBeCloseTo(100 / 120, 2);
  });
  it('never cuts a sky, a plain wall or a dark floor (gradual, not pure white/black)', () => {
    // Red sky fading to near-black at the bottom (like the test fixture band1.jpg), with a figure.
    const sky = img(90, 120, (x, y) => (x > 30 && x < 55 && y > 45 ? [28, 28, 30] : [200 - y * 1.6, 40 - y * 0.3, 60 - y * 0.45]));
    expect(flatEdgeCrop(sky)).toBeUndefined();
    const wall = img(100, 100, (x, y) => (y < 30 ? [235, 235, 232] : tex(x, y)));
    expect(flatEdgeCrop(wall)).toBeUndefined(); // light grey wall, not page white
  });
  it('leaves a normal photo (and a blank picture) alone', () => {
    expect(flatEdgeCrop(img(100, 100, tex))).toBeUndefined();
    expect(flatEdgeCrop(img(50, 50, () => [200, 200, 200]))).toBeUndefined();
  });
});

describe('Instagram grid hover overlay', () => {
  // A photo darkened to 70% with white "♥ 87 💬 6" in the middle.
  const counts = (x: number, y: number) => y >= 48 && y < 54 && ((x >= 35 && x < 42) || (x >= 46 && x < 50) || (x >= 56 && x < 62));
  const hovered = () => img(100, 100, (x, y) => (counts(x, y) ? [255, 255, 255] : tex(x, y).map((c) => Math.round(c * HOVER_DIM))));

  it('finds the counts in the middle of a darkened tile, then undoes the darkening', () => {
    const px = hovered();
    const box = hoverOverlay(px)!;
    expect(box.y).toBeLessThan(0.48);
    expect(box.y + box.h).toBeGreaterThan(0.54);
    undarken(px, box);
    const i = (20 * 100 + 20) * 4;
    const want = tex(20, 20);
    for (let c = 0; c < 3; c++) expect(Math.abs(px.data[i + c] - want[c])).toBeLessThanOrEqual(2);
  });
  it('a normal photo with white in it is not a hover overlay', () => {
    expect(hoverOverlay(img(100, 100, (x, y) => (counts(x, y) ? [255, 255, 255] : tex(x, y))))).toBeUndefined();
    expect(hoverOverlay(img(100, 100, tex))).toBeUndefined();
  });
});

describe('transparent logos', () => {
  // White lettering with anti-aliased edges on a black square.
  const logo = () => img(80, 40, (x, y) => {
    const inside = x >= 20 && x < 60 && y >= 12 && y < 28;
    const edge = (x === 19 || x === 60) && y >= 12 && y < 28;
    return inside ? [255, 255, 255] : edge ? [128, 128, 128] : [0, 0, 0];
  });
  it('keys the flat background out, removes the dark halo and trims', () => {
    const px = logo();
    const bg = borderColour(px);
    expect(bg.rgb).toEqual([0, 0, 0]);
    expect(bg.spread).toBe(0);
    const box = keyFlatBackground(px, bg.rgb);
    expect(px.data[3]).toBe(0); // corner: background gone
    expect(px.data[(20 * 80 + 40) * 4 + 3]).toBe(255); // lettering solid
    // Edge pixel: half transparent and decontaminated back to white, not grey.
    const e = (20 * 80 + 19) * 4;
    expect(px.data[e + 3]).toBeGreaterThan(40);
    expect(px.data[e + 3]).toBeLessThan(255);
    expect(px.data[e]).toBeGreaterThan(240);
    expect(box.x).toBeLessThan(19 / 80);
    expect(box.x + box.w).toBeGreaterThan(61 / 80);
    expect(box.w).toBeLessThan(0.65);
  });
});

describe('near-duplicates', () => {
  const grey = (f: (x: number, y: number) => number) => Array.from({ length: 72 }, (_, i) => f(i % 9, Math.floor(i / 9)));
  it('a B&W edit of a photo hashes close; a different photo far', () => {
    const a = dHash(grey((x, y) => Math.sin(x * 0.9) + y * 0.1));
    const b = dHash(grey((x, y) => (Math.sin(x * 0.9) + y * 0.1) * 0.8 + 0.05)); // same picture, other levels
    const c = dHash(grey((x, y) => Math.cos(y * 1.3 + x)));
    expect(hamming(a, b)).toBeLessThanOrEqual(2);
    expect(hamming(a, c)).toBeGreaterThan(10);
  });
  it('close hashes are not enough: shapes and brightness grids must match too', () => {
    const g1 = Array.from({ length: 192 }, (_, i) => Math.sin(i * 0.3));
    const g2 = Array.from({ length: 192 }, (_, i) => Math.cos(i * 0.7));
    const base = { hash: '00000000000000ff', score: 1 };
    expect(duplicates([{ id: 'a', ...base, grid: g1, aspect: 1.33 }, { id: 'b', ...base, grid: g1.map((v) => v * 0.8 + 0.1), aspect: 1.33 }])).toHaveLength(1);
    expect(duplicates([{ id: 'a', ...base, grid: g1, aspect: 1.33 }, { id: 'b', ...base, grid: g2, aspect: 1.33 }])).toHaveLength(0);
    expect(duplicates([{ id: 'a', ...base, grid: g1, aspect: 1.33 }, { id: 'b', ...base, grid: g1, aspect: 0.75 }])).toHaveLength(0);
  });
  it('keeps the best copy of each group', () => {
    const d = duplicates([
      { id: 'a', hash: 'ffff0000ffff0000', score: 0.5 },
      { id: 'b', hash: 'ffff0000ffff0001', score: 0.9 },
      { id: 'c', hash: '0123456789abcdef', score: 0.7 },
    ]);
    expect(d).toEqual([{ id: 'a', of: 'b' }]);
  });
});
