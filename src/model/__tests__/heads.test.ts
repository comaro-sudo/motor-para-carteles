import { afterEach, describe, expect, it } from 'vitest';
import { makeAsset } from '../doc';
import { extraHeads, facesWithHeads, headFromPoints, headsFromPose, moveHeads, poseFit, poseTensor, POSE_PAD, POSE_SIZE, setHeads } from '../heads';
import { memberFaces } from '../mirror';
import type { Crop, Head, PhotoAnalysis } from '../types';

const photo = (an: Partial<PhotoAnalysis>) =>
  makeAsset({ name: 'band', width: 1440, height: 1920, analysis: { avg: '#555555', palette: [], lumaTop: 0.3, lumaMid: 0.3, lumaBottom: 0.3, ...an } });

/** 17 body points, all at score 0 except the ones given. */
const points = (given: Record<number, [number, number]>) => Array.from({ length: 17 }, (_, i): [number, number, number] => (given[i] ? [...given[i], 0.9] : [0, 0, 0]));

afterEach(() => setHeads(true));

describe('pose model input', () => {
  it('fits the photo into the top-left of 640 × 640', () => {
    expect(poseFit(1440, 1920)).toEqual({ nw: 480, nh: 640 });
    expect(poseFit(1920, 1080)).toEqual({ nw: 640, nh: 360 });
  });

  it('makes BGR planes with grey outside the photo', () => {
    const px = new Uint8ClampedArray(POSE_SIZE * POSE_SIZE * 4);
    px.set([10, 20, 30, 255], 0);
    px.set([40, 50, 60, 255], 4); // outside a 1 × 1 photo: ignored
    const x = poseTensor(px, 1, 1);
    const n = POSE_SIZE * POSE_SIZE;
    expect([x[0], x[n], x[2 * n]]).toEqual([30, 20, 10]);
    expect([x[1], x[n + 1], x[2 * n + 1]]).toEqual([POSE_PAD, POSE_PAD, POSE_PAD]);
  });
});

describe('head boxes from body points', () => {
  it('centres the head on the eyes, nose and ears', () => {
    const b = headFromPoints(points({ 0: [100, 100], 3: [80, 95], 4: [120, 95] }))!;
    expect(b.x + b.w / 2).toBeCloseTo(100);
    expect(b.w).toBeCloseTo(64); // ear to ear 40 px × 1.6
    expect(b.y).toBeLessThan(95);
  });

  it('puts the head above the shoulders when no face point shows (looking down)', () => {
    const b = headFromPoints(points({ 5: [60, 200], 6: [140, 200] }))!;
    expect(b.x + b.w / 2).toBeCloseTo(100);
    expect(b.y + b.h).toBeLessThan(200);
  });

  it('gives nothing without face points or shoulders', () => {
    expect(headFromPoints(points({ 9: [10, 10] }))).toBeNull();
  });

  it('keeps sure people, drops unsure ones and the same person found twice', () => {
    const person = (x: number, score: number) => ({ det: [x - 50, 50, x + 50, 400, score], kp: points({ 0: [x, 100], 3: [x - 20, 95], 4: [x + 20, 95] }) });
    const people = [person(100, 0.9), person(102, 0.6), person(300, 0.8), person(500, 0.2)];
    const dets = people.flatMap((p) => p.det);
    const kps = people.flatMap((p) => p.kp.flat());
    const heads = headsFromPose(dets, kps, people.length, 640, 480);
    expect(heads).toHaveLength(2);
    expect(heads[0].box.x + heads[0].box.w / 2).toBeCloseTo(100 / 640, 2);
    expect(heads[0].score).toBe(0.9);
    expect(heads[1].box.x + heads[1].box.w / 2).toBeCloseTo(300 / 640, 2);
  });
});

describe('member heads', () => {
  const face: Crop = { x: 0.2, y: 0.2, w: 0.1, h: 0.1 };
  const sure = (box: Crop, score = 0.95): Head => ({ box, score });
  const headOverFace = sure({ x: 0.19, y: 0.18, w: 0.12, h: 0.13 });
  const hidden: Crop = { x: 0.6, y: 0.22, w: 0.11, h: 0.12 };
  const smallBehind = sure({ x: 0.45, y: 0.1, w: 0.03, h: 0.03 });

  it('adds nothing while the switch is off', () => {
    setHeads(false);
    const a = photo({ faces: [face], heads: [headOverFace, sure(hidden)] });
    expect(extraHeads(a)).toEqual([]);
    expect(memberFaces(a.analysis!.faces, a)).toEqual([face]);
  });

  it('adds sure heads with no face over them, about member size', () => {
    setHeads(true);
    const a = photo({ faces: [face], heads: [headOverFace, sure(hidden), smallBehind] });
    expect(extraHeads(a)).toEqual([hidden]);
    expect(memberFaces(a.analysis!.faces, a)).toEqual([face, hidden]);
    expect(facesWithHeads(a)).toEqual([face, hidden]);
  });

  it('leaves out unsure heads (a railing, weak crowd people)', () => {
    setHeads(true);
    expect(extraHeads(photo({ faces: [face], heads: [headOverFace, sure(hidden, 0.3)] }))).toEqual([]);
  });

  it('keeps a member further back: 40% of the members\u2019 head size is enough', () => {
    setHeads(true);
    const back: Crop = { x: 0.6, y: 0.3, w: 0.06, h: 0.06 };
    expect(extraHeads(photo({ faces: [face], heads: [headOverFace, sure(back)] }))).toEqual([back]);
  });

  it('uses the heads alone when no face was found', () => {
    setHeads(true);
    const a = photo({ heads: [sure(hidden), smallBehind] });
    expect(memberFaces(a.analysis!.faces, a)).toEqual([hidden]);
  });

  it("trusts the user's picked faces, and faces they marked as not members", () => {
    setHeads(true);
    expect(extraHeads(photo({ faces: [face], facesManual: true, heads: [sure(hidden)] }))).toEqual([]);
    const crowd: Crop = { x: 0.61, y: 0.24, w: 0.08, h: 0.08 };
    expect(extraHeads(photo({ faces: [face], otherFaces: [crowd], heads: [sure(hidden)] }))).toEqual([]);
  });

  it('only adds heads to the photo\u2019s own faces, not to other face lists', () => {
    setHeads(true);
    const a = photo({ faces: [face], heads: [sure(hidden)] });
    expect(memberFaces([face], a)).toEqual([face]);
  });

  it('moves heads with their boxes (mirrored copies)', () => {
    expect(moveHeads([sure(hidden, 0.8)], (b) => b.map((c) => ({ ...c, y: c.y / 3 })))).toEqual([{ box: { ...hidden, y: hidden.y / 3 }, score: 0.8 }]);
  });
});
