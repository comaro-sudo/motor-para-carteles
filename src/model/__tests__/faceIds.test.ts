/** face-learning-plan.md §2.1: the same people across a show's photos, from face fingerprints. */
import { afterEach, describe, expect, it } from 'vitest';
import { makeAsset } from '../doc';
import { cosine, decodeId, encodeId, identityGuess, knownPeople, SAME_PERSON, setIdentityState } from '../faceIds';
import { memberFaces } from '../mirror';
import type { Asset, Crop } from '../types';

afterEach(() => setIdentityState({ people: [], auto: false }));

/** Seeded pseudo-random numbers in −1…1 (mulberry32). */
function rand(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (((t ^ (t >>> 14)) >>> 0) / 4294967296) * 2 - 1;
  };
}

/** A deterministic 128-number "face": person k (random direction) plus a little noise. */
function vec(person: number, noise = 0) {
  const p = rand(person * 7919);
  const n = rand(person * 104729 + Math.round(noise * 1000) + 17);
  return Array.from({ length: 128 }, () => p() + noise * n());
}

const box = (x: number, y = 0.4, s = 0.1): Crop => ({ x, y, w: s, h: s });

function photo(id: string, people: { box: Crop; person: number }[], extra: Partial<NonNullable<Asset['analysis']>> = {}): Asset {
  return {
    ...makeAsset({
      width: 1000,
      height: 1000,
      analysis: { faces: people.map((p) => p.box), faceIds: people.map((p) => ({ box: p.box, id: encodeId(vec(p.person, 0.15)) })), ...extra } as unknown as Asset['analysis'],
    }),
    id,
    name: id,
  };
}

describe('face fingerprints', () => {
  it('int8 base64 round trip keeps the direction', () => {
    const v = vec(3);
    const d = decodeId(encodeId(v));
    const n = Math.hypot(...v);
    expect(cosine(d, Float32Array.from(v.map((x) => x / n)))).toBeGreaterThan(0.999);
    expect(encodeId(v)).toHaveLength(172);
  });

  it('same person matches, different people do not', () => {
    expect(cosine(decodeId(encodeId(vec(1, 0.15))), decodeId(encodeId(vec(1, -0.15))))).toBeGreaterThan(SAME_PERSON);
    expect(cosine(decodeId(encodeId(vec(1))), decodeId(encodeId(vec(2))))).toBeLessThan(SAME_PERSON);
  });

  // Photo A: the user marked persons 1 and 2 as members, 9 (crowd) as other. Photo B: 1, 2 and 9 again, unchecked.
  const a = photo('A', [
    { box: box(0.1), person: 1 },
    { box: box(0.4), person: 2 },
    { box: box(0.8, 0.1, 0.03), person: 9 },
  ]);
  const checkedA: Asset = { ...a, analysis: { ...a.analysis!, facesManual: true, faces: [box(0.1), box(0.4)], otherFaces: [box(0.8, 0.1, 0.03)] } };
  const b = photo('B', [
    { box: box(0.2), person: 2 },
    { box: box(0.6), person: 1 },
    { box: box(0.05, 0.1, 0.03), person: 9 },
  ]);

  it('known people come from checked photos only, with what the user chose', () => {
    const people = knownPeople({ A: checkedA, B: b });
    expect(people).toHaveLength(3);
    expect(people.filter((p) => p.member)).toHaveLength(2);
    expect(knownPeople({ A: a, B: b })).toHaveLength(0);
  });

  it("in another photo, each face is guessed like the person it looks like (and never matches its own photo)", () => {
    const people = knownPeople({ A: checkedA, B: b });
    expect(identityGuess(b, box(0.2), people)).toMatchObject({ member: true, photoName: 'A' });
    expect(identityGuess(b, box(0.05, 0.1, 0.03), people)).toMatchObject({ member: false });
    expect(identityGuess(checkedA, box(0.1), people)).toBeUndefined();
  });

  it('memberFaces applies the matches only once they apply by themselves (after 5 kept guesses)', () => {
    const people = knownPeople({ A: checkedA, B: b });
    // No subject mask: the rules call all 3 members.
    expect(memberFaces(b.analysis!.faces, b)).toHaveLength(3);
    setIdentityState({ people, auto: false });
    expect(memberFaces(b.analysis!.faces, b)).toHaveLength(3);
    setIdentityState({ people, auto: true });
    expect(memberFaces(b.analysis!.faces, b)).toEqual([box(0.2), box(0.6)]);
  });
});
