import { describe, expect, it } from 'vitest';
import { detectorSize, textBoxes } from '../imaging/textBoxes';

describe('text boxes from the detector map', () => {
  it('one box per text line, grown back around the kernel, biggest first; specks ignored', () => {
    const w = 100;
    const h = 50;
    const p = new Float32Array(w * h);
    const fill = (x0: number, y0: number, x1: number, y1: number, v = 0.9) => {
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) p[y * w + x] = v;
    };
    fill(10, 10, 60, 16); // a line of text (kernel 50 × 6)
    fill(70, 30, 90, 33); // a smaller one
    fill(5, 40, 7, 42); // a speck
    const boxes = textBoxes(p, w, h);
    expect(boxes).toHaveLength(2);
    const [a, b] = boxes;
    expect(a.x * w).toBeCloseTo(10 - 4.8, 5);
    expect(a.w * w).toBeCloseTo(50 + 9.6, 5);
    expect(a.y * h).toBeCloseTo(10 - 4.8, 5);
    expect(b.w * w).toBeLessThan(a.w * w);
  });

  it('detector input: multiples of 32, longest side capped', () => {
    expect(detectorSize(1440, 1440)).toEqual({ w: 960, h: 960 });
    expect(detectorSize(1080, 1920)).toEqual({ w: 544, h: 960 });
    expect(detectorSize(300, 200)).toEqual({ w: 288, h: 192 });
  });
});
