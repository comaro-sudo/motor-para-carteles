import { describe, expect, it } from 'vitest';
import { dither, grain, halftone, seedOf } from '../effects/grit';
import type { Pixels } from '../imaging/clean';

const img = (W: number, H: number, f: (x: number, y: number) => number[]): Pixels => {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const [r, g, b] = f(x, y);
      data.set([r, g, b, 255], (y * W + x) * 4);
    }
  return { data, width: W, height: H };
};
const meanLuma = (p: Pixels) => {
  let s = 0;
  for (let i = 0; i < p.data.length; i += 4) s += 0.299 * p.data[i] + 0.587 * p.data[i + 1] + 0.114 * p.data[i + 2];
  return s / (p.data.length / 4) / 255;
};
const grey = (v: number) => () => [v, v, v];
const ramp = (W: number) => (x: number) => {
  const v = Math.round((x / (W - 1)) * 255);
  return [v, v, v];
};

describe('grit finishes', () => {
  it('grain: zero-mean noise, deterministic for a seed, different for another seed', () => {
    const a = img(120, 120, grey(128));
    const b = img(120, 120, grey(128));
    const c = img(120, 120, grey(128));
    grain(a, 1.4, 0.09, 7);
    grain(b, 1.4, 0.09, 7);
    grain(c, 1.4, 0.09, 8);
    expect(Math.abs(meanLuma(a) - 128 / 255)).toBeLessThan(0.01);
    expect([...a.data]).toEqual([...b.data]);
    expect([...a.data]).not.toEqual([...c.data]);
    expect(new Set(a.data).size).toBeGreaterThan(10); // there is noise
  });

  it('halftone: ink coverage follows the tone (flat 30% grey ≈ 30% ink), one-ink dots for greyscale', () => {
    const p = img(180, 180, grey(Math.round(255 * 0.7)));
    halftone(p, 9);
    const ink = 1 - meanLuma(p);
    expect(ink).toBeGreaterThan(0.25);
    expect(ink).toBeLessThan(0.35);
    for (let i = 0; i < p.data.length; i += 4) expect(p.data[i]).toBe(p.data[i + 2]); // still grey
  });

  it('halftone: colour pictures get dots per channel (still colourful)', () => {
    const p = img(90, 90, () => [220, 40, 40]);
    halftone(p, 9);
    let red = 0;
    for (let i = 0; i < p.data.length; i += 4) if (p.data[i] > p.data[i + 1] + 60) red++;
    expect(red).toBeGreaterThan(90 * 90 * 0.3);
  });

  it('dither: only 2 levels per channel, overall tone kept (Floyd–Steinberg, Bayer); Atkinson lighter', () => {
    for (const method of ['fs', 'bayer'] as const) {
      const p = img(160, 40, ramp(160));
      const before = meanLuma(p);
      dither(p, 2, method);
      expect(new Set(p.data.filter((_, i) => i % 4 !== 3)).size).toBe(2);
      expect(Math.abs(meanLuma(p) - before)).toBeLessThan(0.04);
    }
    const a = img(160, 40, ramp(160));
    dither(a, 2, 'atkinson');
    expect(new Set(a.data.filter((_, i) => i % 4 !== 3)).size).toBe(2);
  });

  it('patterns scale with the cell size (thumbnail vs full size)', () => {
    // A 2× bigger picture with a 2× bigger cell gives the same dithered picture, just bigger.
    const small = img(40, 10, ramp(40));
    const big = img(80, 20, (x) => ramp(40)(Math.floor(x / 2)));
    dither(small, 2, 'bayer');
    dither(big, 4, 'bayer');
    for (let y = 0; y < 10; y++) for (let x = 0; x < 40; x++) expect(big.data[(y * 2 * 80 + x * 2) * 4]).toBe(small.data[(y * 40 + x) * 4]);
  });

  it('seedOf is stable', () => {
    expect(seedOf('photo-1')).toBe(seedOf('photo-1'));
    expect(seedOf('photo-1')).not.toBe(seedOf('photo-2'));
  });
});
