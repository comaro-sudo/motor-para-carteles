/**
 * Recognising the same people across a show's photos (docs/plans/faces/face-learning-plan.md §2.1, step 4).
 * Pure: face fingerprints (SFace, 128 numbers, computed in lib/faceIds.ts) are stored per photo as int8
 * base64 strings; once the user has marked faces in some photos, faces in the other photos that look like
 * a marked member (or a marked "other" face) are guessed the same way. Fingerprints stay in the project
 * (never leave the PC), and are only compared within the open show.
 */
import { iou } from './memberModel';
import type { Asset, Crop } from './types';

/** Cosine similarity at which two aligned faces are taken as the same person (BRAILLE test 2026-12-14). */
export const SAME_PERSON = 0.45;
/** Kept pre-marked identity guesses before the engine applies them by itself (user Q3: "after 5"). */
export const AUTO_AFTER = 5;

/** A fingerprint as int8 base64 (128 bytes → 172 characters). */
export function encodeId(v: ArrayLike<number>): string {
  let n = 0;
  for (let i = 0; i < v.length; i++) n += v[i] * v[i];
  n = Math.sqrt(n) || 1;
  let s = '';
  for (let i = 0; i < v.length; i++) s += String.fromCharCode((Math.max(-127, Math.min(127, Math.round((v[i] / n) * 127))) + 256) % 256);
  return btoa(s);
}

/** Back to a unit vector. */
export function decodeId(s: string): Float32Array {
  const b = atob(s);
  const v = new Float32Array(b.length);
  let n = 0;
  for (let i = 0; i < b.length; i++) {
    const c = b.charCodeAt(i);
    v[i] = c > 127 ? c - 256 : c;
    n += v[i] * v[i];
  }
  n = Math.sqrt(n) || 1;
  for (let i = 0; i < v.length; i++) v[i] /= n;
  return v;
}

export function cosine(a: Float32Array, b: Float32Array): number {
  let s = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i++) s += a[i] * b[i];
  return s;
}

/** A face the user labelled (member or other) in a checked photo, with its fingerprint. */
export interface KnownPerson {
  id: Float32Array;
  member: boolean;
  /** The photo it was marked in (asset id + name, for "same person as in …"). */
  photoId: string;
  photoName: string;
}

/** The fingerprint stored for a face box (matched by overlap), if any. */
export function idOf(a: Asset | undefined, box: Crop): Float32Array | undefined {
  const hit = a?.analysis?.faceIds?.find((f) => iou(f.box, box) >= 0.4);
  return hit ? decodeId(hit.id) : undefined;
}

/** Everyone the user labelled in this show's checked photos (`facesManual`). */
export function knownPeople(assets: Record<string, Asset>): KnownPerson[] {
  const out: KnownPerson[] = [];
  for (const a of Object.values(assets)) {
    if (a.mirrorOf || !a.analysis?.facesManual || !a.analysis.faceIds?.length) continue;
    for (const [list, member] of [
      [a.analysis.faces ?? [], true],
      [a.analysis.otherFaces ?? [], false],
    ] as const)
      for (const f of list) {
        const id = idOf(a, f);
        if (id) out.push({ id, member, photoId: a.id, photoName: a.name });
      }
  }
  return out;
}

export interface IdentityGuess {
  member: boolean;
  similarity: number;
  photoName: string;
}

/** Who this face looks like among the people marked in OTHER photos (best match ≥ `SAME_PERSON`). */
export function identityGuess(a: Asset, box: Crop, people: KnownPerson[]): IdentityGuess | undefined {
  const id = idOf(a, box);
  if (!id) return undefined;
  let best: IdentityGuess | undefined;
  for (const p of people) {
    if (p.photoId === a.id) continue;
    const s = cosine(id, p.id);
    if (s >= SAME_PERSON && (!best || s > best.similarity)) best = { member: p.member, similarity: s, photoName: p.photoName };
  }
  return best;
}

// The open show's known people, and whether guesses apply by themselves (set by lib/faceLearning.ts).
let state: { people: KnownPerson[]; auto: boolean } = { people: [], auto: false };
export const setIdentityState = (s: { people: KnownPerson[]; auto: boolean }) => (state = s);
export const getIdentityState = () => state;
