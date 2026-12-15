/** face-learning-plan.md §2.2: the member guess learned from the user's Faces-dialog labels. */
import { afterEach, describe, expect, it } from 'vitest';
import { makeAsset } from '../doc';
import { labelFaces } from '../faceLabels';
import { fitMemberModel, MIN_PHOTOS, setMemberModel } from '../memberModel';
import { memberFaces } from '../mirror';
import type { Asset, Crop } from '../types';

afterEach(() => setMemberModel(undefined));

/** A photo with 2 big band faces in front and 3 small crowd faces behind (no subject mask: the rules call all 5 members). */
function photo(seed: number) {
  const j = (k: number) => ((seed * 7 + k * 13) % 10) / 100;
  const band: Crop[] = [
    { x: 0.15 + j(1), y: 0.45 + j(2), w: 0.14, h: 0.15 },
    { x: 0.55 + j(3), y: 0.47 + j(4), w: 0.13, h: 0.14 },
  ];
  const crowd: Crop[] = [
    { x: 0.1 + j(5), y: 0.15 + j(6), w: 0.035, h: 0.04 },
    { x: 0.45 + j(7), y: 0.12 + j(8), w: 0.03, h: 0.035 },
    { x: 0.8 - j(9), y: 0.18 + j(1), w: 0.04, h: 0.045 },
  ];
  const faces = [...band, ...crowd];
  const a: Asset = { ...makeAsset({ width: 1000, height: 1000, analysis: { faces } as unknown as Asset['analysis'] }), id: `p${seed}` };
  return { a, faces, band, crowd };
}

describe('learned member guess', () => {
  const shows = Array.from({ length: 8 }, (_, i) => photo(i));
  const learned = shows.map(({ a, faces, band, crowd }) => ({ labels: labelFaces(a, faces, band, crowd) }));

  it('the rules get the crowd wrong here; the learned guess gets it right and switches on', () => {
    const m = fitMemberModel(learned)!;
    expect(m.photos).toBe(8);
    expect(m.faces).toBe(40);
    expect(m.rulesAccuracy).toBeCloseTo(16 / 40, 6);
    expect(m.accuracy).toBeGreaterThan(0.9);
    expect(m.active).toBe(true);
  });

  it('memberFaces uses it once active: a new photo of the same kind keeps only the band', () => {
    const { a, faces, band } = photo(42);
    expect(memberFaces(faces, a)).toHaveLength(5); // the built-in rules
    setMemberModel(fitMemberModel(learned));
    expect(memberFaces(faces, a)).toEqual(band);
  });

  it('stays off with too few checked photos (the rules keep working)', () => {
    const m = fitMemberModel(learned.slice(0, MIN_PHOTOS - 1))!;
    expect(m.active).toBe(false);
    setMemberModel(m);
    const { a, faces } = photo(42);
    expect(memberFaces(faces, a)).toHaveLength(5);
  });

  it('detector sensitivity: drawn near misses lower the threshold, removed sure boxes keep it; needs evidence', async () => {
    const { fitFaceThreshold, DEFAULT_FACE_THRESHOLD } = await import('../memberModel');
    const lab = (label: 'member' | 'notFace', source: 'detected' | 'drawn', score: number) =>
      ({ box: { x: 0, y: 0, w: 0.1, h: 0.1 }, label, source, score, features: { relSize: 1, inMask: -1, cx: 0.5, cy: 0.5, edge: 0.4, faceCount: 2 } }) as const;
    // Five photos: the user drew faces the detector saw at 0.62–0.7, and kept its sure ones (0.9).
    const missed = Array.from({ length: 5 }, (_, i) => ({ labels: [lab('member', 'drawn', 0.62 + i * 0.02), lab('member', 'detected', 0.9)] }));
    const fit = fitFaceThreshold(missed);
    expect(fit.threshold).toBe(0.6);
    expect(fit.errors).toBeLessThan(fit.errorsDefault);
    // Too few corrections: stays at the default.
    expect(fitFaceThreshold(missed.slice(0, 2)).threshold).toBe(DEFAULT_FACE_THRESHOLD);
    // Removed boxes at 0.76–0.8: raise it.
    const fakes = Array.from({ length: 5 }, (_, i) => ({ labels: [lab('notFace', 'detected', 0.76 + i * 0.01), lab('member', 'detected', 0.95)] }));
    expect(fitFaceThreshold(fakes).threshold).toBeGreaterThan(DEFAULT_FACE_THRESHOLD);
  });

  it("the user's own picks always win over the learned guess", () => {
    setMemberModel(fitMemberModel(learned));
    const { a, faces } = photo(42);
    const manual: Asset = { ...a, analysis: { ...a.analysis!, facesManual: true } };
    expect(memberFaces(faces, manual)).toHaveLength(5);
  });
});
