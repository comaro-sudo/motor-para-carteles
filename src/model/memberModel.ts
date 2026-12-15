/**
 * The learned "band member or other face" guess (docs/plans/faces/face-learning-plan.md §2.2). Pure maths:
 * a small logistic regression over simple facts about each face (`FaceFeatures`), trained on the user's
 * Faces-dialog labels. It replaces the fixed rules in `memberFaces` only when, checked photo by photo
 * (each photo predicted by a model trained on the others), it beats the rules on the same faces.
 * Until then the engine behaves exactly as before.
 */
import { subjectIn } from './subject';
import type { Crop, FaceFeatures, FaceLabel } from './types';

/** Overlap (intersection over union) of two boxes. */
export function iou(a: Crop, b: Crop): number {
  const x0 = Math.max(a.x, b.x);
  const y0 = Math.max(a.y, b.y);
  const x1 = Math.min(a.x + a.w, b.x + b.w);
  const y1 = Math.min(a.y + a.h, b.y + b.h);
  const inter = Math.max(0, x1 - x0) * Math.max(0, y1 - y0);
  return inter / (a.w * a.h + b.w * b.h - inter || 1);
}

/** Facts about one box among the photo's faces (what both training and guessing see). */
export function faceFeatures(box: Crop, faces: Crop[], subject?: number[]): FaceFeatures {
  const biggest = Math.max(box.w * box.h, ...faces.map((f) => f.w * f.h));
  const r = (n: number) => Math.round(n * 1000) / 1000;
  return {
    relSize: r((box.w * box.h) / (biggest || 1)),
    inMask: r(subjectIn(subject, box) ?? -1),
    cx: r(box.x + box.w / 2),
    cy: r(box.y + box.h / 2),
    edge: r(Math.max(0, Math.min(box.x, box.y, 1 - box.x - box.w, 1 - box.y - box.h))),
    faceCount: faces.length,
  };
}

/** Inputs of the model (all roughly 0–1). */
export function featureVector(f: FaceFeatures): number[] {
  const hasMask = f.inMask >= 0;
  return [f.relSize, Math.sqrt(f.relSize), hasMask ? f.inMask : 0.5, hasMask ? 0 : 1, f.cy, f.edge * 4, Math.min(1, f.faceCount / 10)];
}

export interface MemberModel {
  w: number[];
  b: number;
  /** Labelled faces and photos it learned from. */
  faces: number;
  photos: number;
  /** Photo-by-photo check: share of faces it got right vs the fixed rules on the same faces. */
  accuracy: number;
  rulesAccuracy: number;
  /** In use by `memberFaces` (beats the rules with enough examples). */
  active: boolean;
}

/** Enough examples to trust it at all, and the margin it must beat the rules by. */
export const MIN_PHOTOS = 5;
export const MIN_FACES = 30;
const MARGIN = 0.02;

const sigmoid = (z: number) => 1 / (1 + Math.exp(-z));
export const memberProbability = (m: Pick<MemberModel, 'w' | 'b'>, f: FaceFeatures) => sigmoid(featureVector(f).reduce((s, x, i) => s + x * m.w[i], m.b));

/** Plain gradient-descent logistic regression with a little L2 (deterministic: starts at zero). */
export function trainLogistic(xs: number[][], ys: number[], iters = 400, rate = 0.5, l2 = 0.01): { w: number[]; b: number } {
  const d = xs[0]?.length ?? 0;
  const w = new Array(d).fill(0);
  let b = 0;
  const n = xs.length || 1;
  for (let it = 0; it < iters; it++) {
    const gw = new Array(d).fill(0);
    let gb = 0;
    for (let k = 0; k < xs.length; k++) {
      const p = sigmoid(xs[k].reduce((s, x, i) => s + x * w[i], b));
      const e = p - ys[k];
      for (let i = 0; i < d; i++) gw[i] += e * xs[k][i];
      gb += e;
    }
    for (let i = 0; i < d; i++) w[i] -= rate * (gw[i] / n + l2 * w[i]);
    b -= rate * (gb / n);
  }
  return { w, b };
}

/** The labels a model can learn from: detected faces the user called member or other (not removed boxes). */
const usable = (labels: FaceLabel[]) => labels.filter((l) => l.source === 'detected' && l.label !== 'notFace');

/**
 * Fits the model on every learned photo and checks it photo by photo against the fixed rules (`guess`).
 * Returns undefined with too few examples.
 */
export function fitMemberModel(photos: { labels: FaceLabel[] }[]): MemberModel | undefined {
  const sets = photos.map((p) => usable(p.labels)).filter((l) => l.length > 0);
  const faces = sets.reduce((s, l) => s + l.length, 0);
  if (sets.length < 2 || faces < 4) return undefined;
  const toX = (l: FaceLabel[]) => l.map((x) => featureVector(x.features));
  const toY = (l: FaceLabel[]) => l.map((x) => (x.label === 'member' ? 1 : 0));
  let right = 0;
  let rulesRight = 0;
  sets.forEach((test, k) => {
    const train = sets.filter((_, j) => j !== k).flat();
    const m = trainLogistic(toX(train), toY(train));
    for (const l of test) {
      if ((memberProbability(m, l.features) >= 0.5) === (l.label === 'member')) right++;
      if (l.guess && l.guess === l.label) rulesRight++;
    }
  });
  const all = sets.flat();
  const m = trainLogistic(toX(all), toY(all));
  const accuracy = right / faces;
  const rulesAccuracy = rulesRight / faces;
  return {
    ...m,
    faces,
    photos: sets.length,
    accuracy,
    rulesAccuracy,
    active: sets.length >= MIN_PHOTOS && faces >= MIN_FACES && accuracy >= rulesAccuracy + MARGIN,
  };
}

// --- Detector sensitivity (face-learning-plan.md §2.3) ------------------------------------------------

/** The detector's built-in score threshold, and the range a learned one stays in. */
export const DEFAULT_FACE_THRESHOLD = 0.75;
const THRESHOLDS = [0.6, 0.65, 0.7, 0.75, 0.8, 0.85];
/** Corrections with a score (near misses the user drew + boxes the user removed) needed before it moves. */
export const MIN_THRESHOLD_EVIDENCE = 5;

export interface ThresholdFit {
  threshold: number;
  /** Drawn faces the detector had seen (near misses) and removed boxes: the corrections it learns from. */
  evidence: number;
  /** Mistakes the user's labels imply at the learned threshold and at the default one. */
  errors: number;
  errorsDefault: number;
}

/**
 * The score threshold that would have made the fewest mistakes on the user's corrected photos.
 * At threshold T: a real face (member / other, detected or drawn) scored under T would be missed; a box the
 * user removed scored at T or above would be kept. Only boxes with a score count. Stays at 0.75 until there
 * are `MIN_THRESHOLD_EVIDENCE` corrections and another threshold is strictly better.
 */
export function fitFaceThreshold(photos: { labels: FaceLabel[] }[]): ThresholdFit {
  const scored = photos.flatMap((p) => p.labels).filter((l) => typeof l.score === 'number');
  const real = scored.filter((l) => l.label !== 'notFace').map((l) => l.score!);
  const fake = scored.filter((l) => l.label === 'notFace').map((l) => l.score!);
  const evidence = scored.filter((l) => (l.source === 'drawn' && l.label !== 'notFace') || l.label === 'notFace').length;
  const errors = (t: number) => real.filter((s) => s < t).length + fake.filter((s) => s >= t).length;
  const errorsDefault = errors(DEFAULT_FACE_THRESHOLD);
  let best = DEFAULT_FACE_THRESHOLD;
  if (evidence >= MIN_THRESHOLD_EVIDENCE)
    for (const t of THRESHOLDS) {
      const e = errors(t);
      // Strictly fewer mistakes; on a tie, the one closer to the default.
      if (e < errors(best) || (e === errors(best) && Math.abs(t - DEFAULT_FACE_THRESHOLD) < Math.abs(best - DEFAULT_FACE_THRESHOLD))) best = t;
    }
  return { threshold: best, evidence, errors: errors(best), errorsDefault };
}

// The model in use (set by lib/faceLearning.ts from this PC's labels; none = the fixed rules).
let current: MemberModel | undefined;
export const setMemberModel = (m: MemberModel | undefined) => (current = m);
export const getMemberModel = () => current;
