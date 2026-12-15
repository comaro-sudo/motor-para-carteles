/** face-learning-plan.md §5.1: a Faces-dialog save becomes labelled examples. */
import { describe, expect, it } from 'vitest';
import { makeAsset } from '../doc';
import { labelFaces } from '../faceLabels';
import type { Asset } from '../types';

describe('labelFaces', () => {
  // Four detected faces: two band members, a crowd face, and a false box (a pattern).
  const band1 = { x: 0.2, y: 0.4, w: 0.1, h: 0.1 };
  const band2 = { x: 0.5, y: 0.42, w: 0.1, h: 0.1 };
  const crowd = { x: 0.7, y: 0.2, w: 0.04, h: 0.04 };
  const pattern = { x: 0.05, y: 0.9, w: 0.05, h: 0.05 };
  const missed = { x: 0.82, y: 0.45, w: 0.09, h: 0.1 }; // the detector missed this member
  const a: Asset = { ...makeAsset({ width: 1000, height: 1000, analysis: { faces: [band1, band2, crowd, pattern] } as unknown as Asset['analysis'] }), id: 'p' };

  const labels = labelFaces(a, [band1, band2, crowd, pattern], [band1, band2, missed], [crowd]);
  const of = (b: object) => labels.find((l) => l.box === b || JSON.stringify(l.box) === JSON.stringify(b))!;

  it('labels every detected box (member / other / removed) and every drawn one', () => {
    expect(labels).toHaveLength(5);
    expect(of(band1)).toMatchObject({ label: 'member', source: 'detected' });
    expect(of(crowd)).toMatchObject({ label: 'other', source: 'detected' });
    expect(of(pattern)).toMatchObject({ label: 'notFace', source: 'detected' });
    expect(of(missed)).toMatchObject({ label: 'member', source: 'drawn' });
    expect(of(missed).guess).toBeUndefined();
  });

  it("keeps the engine's own guess, so corrections can be counted", () => {
    // Without a mask the engine takes every detected face as a member: the crowd face was a wrong guess.
    expect(of(crowd).guess).toBe('member');
    expect(of(band1).guess).toBe('member');
  });

  it('records simple facts (no pixels)', () => {
    const f = of(crowd).features;
    expect(f.relSize).toBeLessThan(0.2);
    expect(f.inMask).toBe(-1);
    expect(f.faceCount).toBe(4);
    expect(f.edge).toBeCloseTo(0.2, 3);
  });
});
