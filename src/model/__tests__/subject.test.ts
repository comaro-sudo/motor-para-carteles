import { describe, expect, it } from 'vitest';
import { makeAsset, makeImage, makeText, newDoc } from '../doc';
import { subjectCovered, subjectIn, SUBJECT_H, SUBJECT_W } from '../subject';
import type { FlyerDoc } from '../types';
import { measure } from './helpers';

/** Subject in the middle third (columns 8–15), everywhere else background. */
const middle = Array.from({ length: SUBJECT_W * SUBJECT_H }, (_, i) => (i % SUBJECT_W >= 8 && i % SUBJECT_W < 16 ? 1 : 0));

describe('subject mask', () => {
  it('subjectIn: share of subject in an area of the photo', () => {
    expect(subjectIn(middle, { x: 1 / 3, y: 0, w: 1 / 3, h: 1 })).toBeCloseTo(1);
    expect(subjectIn(middle, { x: 0, y: 0, w: 1 / 3, h: 1 })).toBeCloseTo(0);
    expect(subjectIn(middle, { x: 0, y: 0, w: 1, h: 1 })).toBeCloseTo(1 / 3, 1);
    expect(subjectIn(undefined, { x: 0, y: 0, w: 1, h: 1 })).toBeUndefined();
  });

  it('subjectCovered: text over the band counts, text beside it does not; no mask → 0', () => {
    const photo = { ...makeAsset({ width: 1080, height: 1440, analysis: { avg: '#000000', palette: [], lumaTop: 0, lumaMid: 0, lumaBottom: 0, subject: middle } }), id: 'p' };
    const doc = (x: number): FlyerDoc => ({
      ...newDoc(),
      assets: { p: photo },
      elements: [{ ...makeImage(photo, { bind: 'mainPhoto', x: 0, y: 0, w: 1, aspect: 1440 / 1080, crop: { x: 0, y: 0, w: 1, h: 1 } }), assetId: 'p' }, makeText({ text: 'ABC', x, y: 0.5, w: 0.3, fontSize: 0.05 })],
    });
    const over = subjectCovered(doc(0.36), measure);
    const beside = subjectCovered(doc(0.02), measure);
    expect(over).toBeGreaterThan(0);
    expect(beside).toBeCloseTo(0, 4);
    const noMask = { ...doc(0.36), assets: { p: { ...photo, analysis: { ...photo.analysis!, subject: undefined } } } };
    expect(subjectCovered(noMask, measure)).toBe(0);
  });
});
