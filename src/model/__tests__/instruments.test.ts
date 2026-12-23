import { afterEach, describe, expect, it } from 'vitest';
import type { Asset, Crop, Head, Instrument } from '../types';
import {
  crowdLimits, INSTR_SIZE, instrumentHolders, instrumentsFromDetector, instrumentTensor, moveInstruments, setCrowdRule, withoutCrowd,
} from '../instruments';
import { extraHeads, facesWithHeads, mayBeCrowd, moveHeads } from '../heads';
import { FACELESS_STRIP, facesUnsure, holdBackFor, memberFaces, mirroredFaces } from '../mirror';

afterEach(() => setCrowdRule(true));

const C = 366;
const logit = (p: number) => Math.log(p / (1 - p));
function detector(found: { cls: number; p: number; box: [number, number, number, number] }[], q = 300) {
  const logits = new Float32Array(q * C).fill(-10);
  const boxes = new Float32Array(q * 4).fill(0.5);
  found.forEach((f, i) => {
    logits[i * C + f.cls] = logit(f.p);
    boxes.set(f.box, i * 4);
  });
  return { logits, boxes, q };
}

describe('instrumentTensor', () => {
  it('makes RGB planes from 0 to 1', () => {
    const px = new Uint8ClampedArray(INSTR_SIZE * INSTR_SIZE * 4);
    px.set([255, 51, 0, 255]);
    const t = instrumentTensor(px);
    const n = INSTR_SIZE * INSTR_SIZE;
    expect(t[0]).toBe(1);
    expect(t[n]).toBeCloseTo(0.2, 6);
    expect(t[2 * n]).toBe(0);
  });
});

describe('instrumentsFromDetector', () => {
  it('keeps instruments from 0.4, surest first, rounded, one per place', () => {
    const d = detector([
      { cls: 60, p: 0.75, box: [0.3, 0.7, 0.2, 0.3] },
      { cls: 60, p: 0.6, box: [0.31, 0.7, 0.2, 0.3] }, // the same guitar again
      { cls: 32, p: 0.9, box: [0.5, 0.3, 0.04, 0.05] },
      { cls: 54, p: 0.3, box: [0.8, 0.8, 0.1, 0.1] }, // too unsure
      { cls: 107, p: 0.95, box: [0.1, 0.1, 0.1, 0.1] }, // a computer keyboard: not an instrument
    ]);
    const list = instrumentsFromDetector(d.logits, d.boxes, d.q, C);
    expect(list.map((i) => [i.kind, i.score])).toEqual([['mic', 0.9], ['guitar', 0.75]]);
    expect(list[1].box).toEqual({ x: 0.2, y: 0.55, w: 0.2, h: 0.3 });
  });

  it('clips boxes to the photo', () => {
    const d = detector([{ cls: 60, p: 0.8, box: [0.95, 0.5, 0.2, 0.2] }]);
    expect(instrumentsFromDetector(d.logits, d.boxes, d.q, C)[0].box).toEqual({ x: 0.85, y: 0.4, w: 0.15, h: 0.2 });
  });
});

const head = (x: number, y: number, w: number, hands?: [number, number][]): Head => ({ box: { x, y, w, h: w * 1.1 }, score: 0.9, ...(hands ? { hands } : {}) });
const guitar = (x: number, y: number, w: number, h: number, score = 0.8): Instrument => ({ kind: 'guitar', score, box: { x, y, w, h } });

describe('instrumentHolders', () => {
  it('gives a guitar to the head whose hand is on it', () => {
    const a = head(0.2, 0.3, 0.1, [[0.3, 0.7]]);
    const b = head(0.5, 0.3, 0.1, [[0.55, 0.5]]);
    expect(instrumentHolders([a, b], [guitar(0.2, 0.6, 0.3, 0.3)])).toEqual([a]);
  });

  it('without saved hands, gives it to the head just above it', () => {
    const a = head(0.25, 0.4, 0.1);
    const far = head(0.8, 0.1, 0.05);
    expect(instrumentHolders([a, far], [guitar(0.2, 0.55, 0.3, 0.3)])).toEqual([a]);
  });

  it('gives a mic to the mouth next to it', () => {
    const singer = head(0.4, 0.2, 0.1, []);
    const mic: Instrument = { kind: 'mic', score: 0.6, box: { x: 0.44, y: 0.28, w: 0.03, h: 0.03 } };
    expect(instrumentHolders([singer, head(0.8, 0.2, 0.1, [])], [mic])).toEqual([singer]);
  });

  it('ignores unsure guitars and drums', () => {
    const a = head(0.2, 0.3, 0.1, [[0.3, 0.7]]);
    expect(instrumentHolders([a], [guitar(0.2, 0.6, 0.3, 0.3, 0.45), { kind: 'drum', score: 0.9, box: { x: 0.2, y: 0.6, w: 0.3, h: 0.3 } }])).toEqual([]);
  });
});

/** IMPERIO-like crowd photo: 4 band members in front (2 with guitars), 7 small crowd faces behind. */
function crowdPhoto(): Asset {
  const band: Crop[] = [
    { x: 0.46, y: 0.65, w: 0.061, h: 0.08 }, { x: 0.23, y: 0.62, w: 0.056, h: 0.075 },
    { x: 0.61, y: 0.59, w: 0.054, h: 0.07 }, { x: 0.385, y: 0.56, w: 0.045, h: 0.06 },
  ];
  const crowd: Crop[] = Array.from({ length: 7 }, (_, i) => ({ x: 0.05 + i * 0.12, y: 0.42, w: 0.015 + (i % 3) * 0.003, h: 0.02 }));
  const heads: Head[] = [
    head(0.448, 0.623, 0.09, [[0.5, 0.85]]), head(0.216, 0.593, 0.101, [[0.3, 0.8], [0.35, 0.82]]),
    head(0.6, 0.562, 0.098, [[0.75, 0.8]]), head(0.375, 0.542, 0.08, []),
    ...crowd.map((c) => head(c.x - 0.01, c.y - 0.01, 0.04, [])),
  ];
  return {
    id: 'p', name: 'crowd', kind: 'photo', mime: 'image/jpeg', aspect: 0.75, width: 2048, height: 1536,
    analysis: {
      faces: [...band, ...crowd], heads,
      instruments: [guitar(0.17, 0.75, 0.3, 0.2, 0.84), guitar(0.7, 0.7, 0.25, 0.25, 0.75)],
    },
  } as unknown as Asset;
}

describe('crowd rule', () => {
  it('runs the instrument model only on photos with enough people', () => {
    const a = crowdPhoto();
    expect(mayBeCrowd(a)).toBe(true);
    a.analysis!.faces = a.analysis!.faces!.slice(0, 3);
    a.analysis!.heads = a.analysis!.heads!.slice(0, 4);
    expect(mayBeCrowd(a)).toBe(false); // 3 faces + 1 faceless head
  });

  it('is on by default, and the switch turns it off', () => {
    expect(crowdLimits(crowdPhoto())).not.toBeNull();
    setCrowdRule(false);
    expect(crowdLimits(crowdPhoto())).toBeNull();
  });

  it('keeps the band (also the members holding nothing) and drops the crowd', () => {
    setCrowdRule(true);
    const a = crowdPhoto();
    const lim = crowdLimits(a)!;
    // Half the (smaller) players' face: above every crowd face, below the smallest member's.
    expect(lim.face).toBeGreaterThan(0.021);
    expect(lim.face).toBeLessThan(0.045);
    const kept = withoutCrowd(a.analysis!.faces!, a);
    expect(kept).toEqual(a.analysis!.faces!.slice(0, 4));
    expect(memberFaces(a.analysis!.faces, a)).toHaveLength(4);
  });

  it('does nothing with few people, user-picked faces, or nobody playing', () => {
    setCrowdRule(true);
    const few = crowdPhoto();
    few.analysis!.faces = few.analysis!.faces!.slice(0, 5);
    few.analysis!.heads = few.analysis!.heads!.slice(0, 5);
    expect(crowdLimits(few)).toBeNull();
    const manual = crowdPhoto();
    manual.analysis!.facesManual = true;
    expect(crowdLimits(manual)).toBeNull();
    const none = crowdPhoto();
    none.analysis!.instruments = [];
    expect(crowdLimits(none)).toBeNull();
  });

  it('keeps faceless heads of member size, not the crowd heads', () => {
    setCrowdRule(true);
    const a = crowdPhoto();
    a.analysis!.faces = a.analysis!.faces!.filter((f) => f.w !== 0.045); // the member holding nothing: no face found
    a.analysis!.faces = a.analysis!.faces!.filter((f) => f.y !== 0.42).concat([{ x: 0.9, y: 0.1, w: 0.016, h: 0.02 }, { x: 0.02, y: 0.1, w: 0.017, h: 0.02 }, { x: 0.1, y: 0.15, w: 0.015, h: 0.02 }]);
    const extra = extraHeads(a);
    expect(extra).toContainEqual(a.analysis!.heads![3].box);
    expect(extra.every((b) => b.w >= 0.045)).toBe(true);
  });
});

describe('moving into mirror copies', () => {
  it('moves instruments and hands like faces', () => {
    const ins = moveInstruments([guitar(0.2, 0.3, 0.3, 0.6)], mirroredFaces);
    expect(ins[0].box).toEqual(mirroredFaces([{ x: 0.2, y: 0.3, w: 0.3, h: 0.6 }])[0]);
    const [h] = moveHeads([head(0.1, 0.4, 0.1, [[0.5, 0.7]])], mirroredFaces);
    expect(h.hands).toEqual([[0.5, (0.7 + 1) / 3]]);
    expect(moveHeads([head(0.1, 0.4, 0.1)], mirroredFaces)[0].hands).toBeUndefined();
  });
});

describe('fewer "check faces" questions', () => {
  it('a crowd the rule settled is not asked about, and its faces may be covered by text', () => {
    const a = crowdPhoto();
    expect(facesUnsure(a)).toBeUndefined();
    expect(facesWithHeads(a).filter((f) => f.w < 0.03)).toEqual([]);
    setCrowdRule(false);
    expect(facesUnsure(a)).toMatch(/a crowd\?/);
    expect(facesWithHeads(a).length).toBeGreaterThanOrEqual(11);
  });

  it('a photo where the pose model found nobody is not asked about', () => {
    const gear = { id: 'g', name: 'gear', kind: 'photo', aspect: 1, width: 1000, height: 1000, analysis: { faces: [], heads: [] } } as unknown as Asset;
    expect(facesUnsure(gear)).toBeUndefined();
  });

  it('faceless strips are dropped, not held, unless the photo is unsure; user-picked photos are never held', () => {
    const sure = crowdPhoto();
    expect(holdBackFor(FACELESS_STRIP, sure)).toBe(false);
    expect(holdBackFor('a band member would be cut off in this layout', sure)).toBe(true);
    setCrowdRule(false); // now "a crowd?"
    expect(holdBackFor(FACELESS_STRIP, sure)).toBe(true);
    sure.analysis!.facesManual = true;
    expect(holdBackFor('a band member would be cut off in this layout', sure)).toBe(false);
  });
});
