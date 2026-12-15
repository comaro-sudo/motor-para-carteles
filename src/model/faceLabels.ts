/**
 * The user's face choices as labelled examples (docs/plans/faces/face-learning-plan.md §5.1). Pure: given what
 * the detector found and what the user saved in the Faces dialog, says for every box whether it is a
 * member, another face, or not a face, whether the user drew it, what the engine had guessed, and a few
 * simple facts the member-guess model (§2.2) learns from. No pixels, no fingerprints.
 */
import { faceFeatures, iou } from './memberModel';
import { memberFaces } from './mirror';
import type { Asset, Crop, FaceLabel } from './types';

export { faceFeatures, iou };

const SAME = 0.4;

/**
 * Labels for a Faces-dialog save. `detected` = the detector's boxes (kept from before the user's first
 * change); `members` / `others` = what the user saved. A detected box matching nothing saved was removed.
 */
export function labelFaces(asset: Asset, detected: Crop[], members: Crop[], others: Crop[]): FaceLabel[] {
  const subject = asset.analysis?.subject;
  // The engine's own guess on the detected faces (as if the user had never touched them).
  const unchecked: Asset = { ...asset, analysis: asset.analysis ? { ...asset.analysis, facesManual: undefined } : asset.analysis };
  const guessed = memberFaces(detected, unchecked);
  const saved = [...members, ...others];
  const match = (b: Crop, list: Crop[]) => list.find((x) => iou(x, b) >= SAME);
  // The detector's score for a box, if it saw it at all (near misses down to 0.5 are kept at import).
  const cands = asset.analysis?.faceCandidates ?? [];
  const scoreOf = (b: Crop) => cands.filter((c) => iou(c.box, b) >= SAME).sort((p, q) => q.score - p.score)[0]?.score;
  const withScore = (l: FaceLabel): FaceLabel => {
    const s = scoreOf(l.source === 'detected' ? (detected.find((d) => match(d, [l.box])) ?? l.box) : l.box);
    return s === undefined ? l : { ...l, score: s };
  };
  const out: FaceLabel[] = [];
  for (const d of detected) {
    const guess = guessed.some((g) => iou(g, d) >= 0.99) ? 'member' : 'other';
    const m = match(d, members);
    const o = !m ? match(d, others) : undefined;
    const box = m ?? o ?? d;
    // Facts as the engine sees them when guessing: the detected box among the detected faces.
    out.push({ box, label: m ? 'member' : o ? 'other' : 'notFace', source: 'detected', guess, features: faceFeatures(d, detected, subject) });
  }
  for (const s of saved) {
    if (match(s, detected)) continue;
    out.push({ box: s, label: members.includes(s) ? 'member' : 'other', source: 'drawn', features: faceFeatures(s, saved, subject) });
  }
  return out.map(withScore);
}
