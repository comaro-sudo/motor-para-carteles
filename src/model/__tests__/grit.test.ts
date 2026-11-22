import { describe, expect, it } from 'vitest';
import { folds, grain, knownFinish, paper, seedOf } from '../effects/grit';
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

  it('handles folds and paper finishes', () => {
    const a = img(120, 120, grey(128));
    const b = img(120, 120, grey(128));
    folds(a, 42);
    folds(b, 42);
    expect([...a.data]).toEqual([...b.data]);
    expect(a.data.some((v) => v !== 128)).toBe(true);

    const p = img(120, 120, grey(200));
    paper(p, 10);
    expect(p.data.some((v) => v !== 200)).toBe(true);
  });

  it('known finishes include folds and paper_folds, removed finishes drawn clean', () => {
    expect(knownFinish('halftone')).toBe('clean');
    expect(knownFinish('dither')).toBe('clean');
    expect(knownFinish('grain')).toBe('grain');
    expect(knownFinish('folds')).toBe('folds');
    expect(knownFinish('paper_folds')).toBe('paper_folds');
    expect(knownFinish('paper+folds')).toBe('paper_folds');
    expect(knownFinish(undefined)).toBe('clean');
  });

  it('seedOf is stable', () => {
    expect(seedOf('photo-1')).toBe(seedOf('photo-1'));
    expect(seedOf('photo-1')).not.toBe(seedOf('photo-2'));
  });
});
