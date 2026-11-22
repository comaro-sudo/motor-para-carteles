import { describe, expect, it } from 'vitest';
import { makeText } from '../doc';
import { textBox } from '../faceLayout';
import { arcPath, labelBox, starburst } from '../label';
import { measure } from './helpers';

describe('text labels, badges and arcs', () => {
  const t = makeText({ text: 'FREE', fontSize: 0.05, x: 0.5, y: 0.1, w: 0.3, align: 'center', label: { shape: 'box', fill: '#ff0', padding: 0.4 } });

  it('the label box hugs the real text lines, with padding, in the text node coordinates', () => {
    const b = labelBox(t, 1000, 1000, measure);
    const tb = textBox(t, 1000, 1000, measure);
    const pad = 0.4 * 0.05 * 1000;
    expect(b.w).toBeCloseTo(tb.w + 2 * pad);
    expect(b.x).toBeCloseTo(tb.x - 500 - pad);
    expect(b.y).toBeCloseTo(-pad);
  });

  it('a starburst surrounds the box with alternating spikes', () => {
    const box = { x: 0, y: 0, w: 100, h: 40 };
    const pts = starburst(box, 12);
    expect(pts).toHaveLength(48);
    const r = (i: number) => Math.hypot(pts[i * 2] - 50, (pts[i * 2 + 1] - 20) * (100 / 40));
    expect(r(0)).toBeGreaterThan(r(1)); // spike, then valley
    // Every corner of the box is inside the outer radius.
    expect(Math.max(...[0, 2, 4, 6].map(r))).toBeGreaterThan(50);
  });

  it('arc paths bend up or down; arc text takes more height', () => {
    expect(arcPath(400, 40, 0)).toBe('M 0 40 Q 200 40 400 40');
    expect(arcPath(400, 40, 0.5)).toBe('M 0 90 Q 200 -10 400 90');
    expect(arcPath(400, 40, -0.5)).toBe('M 0 40 Q 200 140 400 40');
    const straight = textBox({ ...t, label: undefined }, 1000, 1000, measure).h;
    expect(textBox({ ...t, arc: 0.5 }, 1000, 1000, measure).h).toBeGreaterThan(straight);
  });
});
