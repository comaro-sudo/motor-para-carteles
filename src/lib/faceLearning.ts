/**
 * Face labels learned on this PC, across shows (docs/plans/faces/face-learning-plan.md §2.2–2.3, user 2026-12-14:
 * "yes" to learning across shows). Stored in the app's local storage like brand kits: box numbers and
 * simple facts only, no images and no face fingerprints. One entry per photo (re-saving replaces it).
 */
import { DEFAULT_FACE_THRESHOLD, fitFaceThreshold, fitMemberModel, getMemberModel, setMemberModel, type ThresholdFit } from '../model/memberModel';
import type { Asset, FaceLabel } from '../model/types';
import { AUTO_AFTER, idOf, knownPeople, setIdentityState } from '../model/faceIds';
import { fingerprintFaces } from './faces';
import { getBlob } from './assets';

/**
 * Refits the learned member guess from this PC's labels (face-learning-plan.md §2.2). Used by the engine
 * only when it beats the fixed rules; called at start-up and after every Faces-dialog save or Reset.
 */
export function refreshMemberModel(list = loadFaceLabels()) {
  setMemberModel(fitMemberModel(list));
  threshold = fitFaceThreshold(list);
  return getMemberModel();
}

// --- Same people across a show's photos (face-learning-plan.md §2.1) --------------------------------------

const KEPT_KEY = 'flyer-engine.face-id-kept';

/** Pre-marked identity guesses the user kept so far (they apply by themselves after `AUTO_AFTER`). */
export function keptIdentityGuesses(): number {
  try {
    return Number(localStorage.getItem(KEPT_KEY) ?? '0') || 0;
  } catch {
    return 0;
  }
}

export function recordKeptIdentityGuesses(n: number) {
  if (n <= 0) return;
  try {
    localStorage.setItem(KEPT_KEY, String(keptIdentityGuesses() + n));
  } catch {
    /* ignore */
  }
}

/** The open show's known people (faces the user marked) and whether their matches apply by themselves. */
export function refreshIdentities(assets: Record<string, Asset>) {
  setIdentityState({ people: knownPeople(assets), auto: keptIdentityGuesses() >= AUTO_AFTER });
}

/**
 * Fingerprints for photos that don't have them yet (projects made before 2026-12-14, faces drawn by hand):
 * every face and "other" face without a matching fingerprint. Returns the updated assets (unchanged if none).
 */
export async function ensureFaceIds(assets: Record<string, Asset>, ids: string[]): Promise<Record<string, Asset>> {
  let next = assets;
  for (const id of ids) {
    const a = next[id];
    const an = a?.analysis;
    if (!a || a.mirrorOf || !an) continue;
    const boxes = [...(an.faces ?? []), ...(an.otherFaces ?? [])].filter((b) => !idOf(a, b));
    if (!boxes.length) continue;
    try {
      const blob = getBlob(id);
      if (!blob) continue;
      // Not `getImage`: its decoded photos stay for the whole session (about 300 MB for 29 photos, 2026-12-19).
      const bmp = await createImageBitmap(blob);
      const made = await fingerprintFaces(bmp, bmp.width, bmp.height, boxes).finally(() => bmp.close());
      if (made.length) next = { ...next, [id]: { ...a, analysis: { ...an, faceIds: [...(an.faceIds ?? []), ...made] } } };
    } catch (e) {
      console.warn('face fingerprints failed for', a.name, e);
    }
  }
  return next;
}

/** The detector threshold learned from the user's corrections (0.75 until there is evidence; §2.3). */
let threshold: ThresholdFit = { threshold: DEFAULT_FACE_THRESHOLD, evidence: 0, errors: 0, errorsDefault: 0 };
export const learnedFaceThreshold = () => threshold.threshold;
export const learnedThresholdFit = () => threshold;

const KEY = 'flyer-engine.face-labels';
/** Keep the newest entries only (a few thousand faces is plenty for a small model). */
const MAX_PHOTOS = 2000;

export interface LearnedPhoto {
  /** The photo's fingerprint (`analysis.hash`) or, without one, its asset id. */
  photo: string;
  /** ISO date of the save. */
  at: string;
  labels: FaceLabel[];
}

export function loadFaceLabels(): LearnedPhoto[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((e) => e && typeof e.photo === 'string' && Array.isArray(e.labels)) : [];
  } catch {
    return [];
  }
}

/** Records one photo's labels (replacing an earlier save of the same photo). Returns the list. */
export function recordFaceLabels(photo: string, labels: FaceLabel[]): LearnedPhoto[] {
  const list = [...loadFaceLabels().filter((e) => e.photo !== photo), { photo, at: new Date().toISOString(), labels }].slice(-MAX_PHOTOS);
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    /* storage unavailable: the labels still live in the project */
  }
  refreshMemberModel(list);
  return list;
}

/** About → "What the engine has learned" → Reset. */
export function resetFaceLabels(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
  setMemberModel(undefined);
  threshold = { threshold: DEFAULT_FACE_THRESHOLD, evidence: 0, errors: 0, errorsDefault: 0 };
  try {
    localStorage.removeItem(KEPT_KEY);
  } catch {
    /* ignore */
  }
  setIdentityState({ people: [], auto: false });
}

/** Counts for the About dialog. */
export function learnedSummary(list = loadFaceLabels()) {
  const all = list.flatMap((e) => e.labels);
  return {
    photos: list.length,
    faces: all.length,
    members: all.filter((l) => l.label === 'member').length,
    others: all.filter((l) => l.label === 'other').length,
    notFaces: all.filter((l) => l.label === 'notFace').length,
    drawn: all.filter((l) => l.source === 'drawn').length,
    guessFixed: all.filter((l) => l.source === 'detected' && l.label !== 'notFace' && l.guess && l.guess !== l.label).length,
  };
}
