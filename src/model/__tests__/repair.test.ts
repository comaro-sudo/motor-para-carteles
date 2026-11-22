import { describe, expect, it } from 'vitest';
import { alignTwin, detectScreenshotUi, detectTags, keyGradient, patchFill, regionMask, repairTwin, type Pixels } from '../imaging/repair';

function pixels(w = 60, h = 60): Pixels {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    data[i] = data[i + 1] = data[i + 2] = (x * 7 + y * 11 + x * y) % 200 + 20; data[i + 3] = 255;
  }
  return { width: w, height: h, data };
}

describe('manual image repair', () => {
  it('suggests story bands only with matching UI at both edges', () => {
    const p = pixels(100, 180);
    expect(detectScreenshotUi(p)).toBeNull();
    const band = (y0: number, y1: number) => {
      for (let y = y0; y < y1; y++) for (let x = 0; x < p.width; x++) {
        const i = (y * p.width + x) * 4;
        p.data.fill(y % 7 === 0 && x > 10 && x < 35 ? 240 : 20, i, i + 3);
      }
    };
    band(0, 20);
    expect(detectScreenshotUi(p)).toBeNull();
    band(151, 180);
    expect(detectScreenshotUi(p)?.kind).toBe('story');
  });

  it('detects Instagram post screenshot UI with top header and bottom action bar', () => {
    const p = pixels(100, 100); // aspect 1.0 = post
    expect(detectScreenshotUi(p)).toBeNull();
    const band = (y0: number, y1: number) => {
      for (let y = y0; y < y1; y++) for (let x = 0; x < p.width; x++) {
        const i = (y * p.width + x) * 4;
        p.data.fill(x % 10 === 0 && y > y0 + 2 && y < y1 - 2 ? 20 : 240, i, i + 3);
      }
    };
    band(0, 12);
    expect(detectScreenshotUi(p)).toBeNull();
    band(82, 100);
    expect(detectScreenshotUi(p)?.kind).toBe('post');
  });

  it('detects a dark pill tag with bright lettering', () => {
    const p = pixels(100, 100);
    p.data.fill(180); // lighter background
    for (let i = 3; i < p.data.length; i += 4) p.data[i] = 255;
    // Draw dark pill tag at x: 30..60, y: 40..50 (w: 31, h: 11)
    for (let y = 40; y <= 50; y++) {
      for (let x = 30; x <= 60; x++) {
        const i = (y * 100 + x) * 4;
        p.data.fill(20, i, i + 3); // dark tag background
      }
    }
    // Draw bright lettering inside tag (x: 35..55, y: 44..46)
    for (let y = 44; y <= 46; y++) {
      for (let x = 35; x <= 55; x += 2) {
        const i = (y * 100 + x) * 4;
        p.data.fill(240, i, i + 3);
      }
    }
    const tags = detectTags(p);
    expect(tags.length).toBeGreaterThan(0);
    expect(tags[0].x).toBeCloseTo(0.28, 1);
    expect(tags[0].y).toBeCloseTo(0.38, 1);
  });

  it('does not falsely detect tags on uniform dark clothing or gradients', () => {
    const p = pixels(100, 100);
    // Dark jacket filling large region (w: 50, h: 60) without lettering
    for (let y = 20; y <= 80; y++) {
      for (let x = 25; x <= 75; x++) {
        const i = (y * 100 + x) * 4;
        p.data.fill(25, i, i + 3);
      }
    }
    const tags = detectTags(p);
    expect(tags.length).toBe(0);
  });
  it('aligns a duplicate excluding damage, repairs it and keeps pixels outside the mask', () => {
    const donor = pixels(), target = pixels();
    const boxes = [{ x: 0.4, y: 0.4, w: 0.15, h: 0.15 }];
    const mask = regionMask(target, boxes);
    for (let i = 0; i < mask.length; i++) if (mask[i]) target.data.fill(255, i * 4, i * 4 + 3);
    const before = target.data.slice();
    expect(alignTwin(target, donor, boxes).score).toBeGreaterThan(0.98);
    repairTwin(target, donor, boxes);
    expect(target.data[(29 * 60 + 29) * 4]).toBe(donor.data[(29 * 60 + 29) * 4]);
    for (let i = 0; i < mask.length; i++) if (!mask[i]) expect(target.data.slice(i * 4, i * 4 + 4)).toEqual(before.slice(i * 4, i * 4 + 4));
  });
  it('fills a small damaged patch on a flat surface without changing surrounding pixels', () => {
    const p = pixels(); p.data.fill(80); for (let i = 3; i < p.data.length; i += 4) p.data[i] = 255;
    const box = { x: 0.4, y: 0.4, w: 0.1, h: 0.1 };
    const mask = regionMask(p, [box]);
    for (let i = 0; i < mask.length; i++) if (mask[i]) p.data[i * 4] = 255;
    patchFill(p, [box]);
    expect(p.data[(26 * 60 + 26) * 4]).toBe(80);
    expect(p.data[0]).toBe(80);
  });
  it('keys a gradient to transparency while retaining contrasting logo content', () => {
    const p = pixels();
    for (let y = 0; y < 60; y++) for (let x = 0; x < 60; x++) {
      const i = (y * 60 + x) * 4;
      p.data[i] = p.data[i + 1] = p.data[i + 2] = x + y;
    }
    for (let y = 24; y < 36; y++) for (let x = 24; x < 36; x++) p.data.fill(255, (y * 60 + x) * 4, (y * 60 + x) * 4 + 3);
    keyGradient(p);
    expect(p.data[3]).toBe(0);
    expect(p.data[(30 * 60 + 30) * 4 + 3]).toBe(255);
  });
});
