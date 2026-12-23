/**
 * Heads from a pose model (face-detection-plan.md §2.4): members whose face the face detector can't see
 * (hair over the face, looking down or up, turned away, dark stage light). RTMO-s (8-bit, 10.5 MB) finds each
 * person with 17 body points at import; a head box comes from the nose, eyes and ears, or from above the
 * shoulders when none of those show. Tested on BRAILLE 2026-12-22 (§2.4a): 84 of 86 members, no boxes on
 * things that aren't people.
 *
 * Heads only fill gaps: a head with a detected face over it adds nothing. Pure, unit-tested.
 */
import type { Asset, Crop, Head } from './types';
import { CROWD_PEOPLE, crowdLimits, withoutCrowd } from './instruments';

/** RTMO input: a 640 × 640 BGR picture, the photo scaled into its top-left corner, grey (114) around it. */
export const POSE_SIZE = 640;
export const POSE_PAD = 114;
/** People and body points kept from this score up (the 8-bit model's best setting on BRAILLE, §2.4a). */
export const PERSON_SCORE = 0.3;
/**
 * A head counts as a member whose face wasn't found only from this score up. BRAILLE members score 0.94+ (the
 * barely lit green drummer 0.33); a railing behind punkis scored 0.2–0.3 and weak crowd people 0.3–0.5.
 */
export const MEMBER_SCORE = 0.5;
export const POINT_SCORE = 0.3;
/** Two heads overlapping this much (share of the smaller box) are one person. */
const SAME_HEAD = 0.5;
const MAX_HEADS = 20;

/** Size of the photo inside the 640 × 640 input. */
export function poseFit(w: number, h: number): { nw: number; nh: number } {
  const r = POSE_SIZE / Math.max(w, h);
  return { nw: Math.max(1, Math.round(w * r)), nh: Math.max(1, Math.round(h * r)) };
}

/** RGBA pixels of the 640 × 640 input (photo drawn at the top left, the rest any colour) → the model's 1×3×640×640 BGR floats. */
export function poseTensor(rgba: Uint8ClampedArray | Uint8Array, nw: number, nh: number): Float32Array {
  const n = POSE_SIZE * POSE_SIZE;
  const out = new Float32Array(3 * n).fill(POSE_PAD);
  for (let y = 0; y < nh; y++)
    for (let x = 0; x < nw; x++) {
      const i = y * POSE_SIZE + x;
      out[i] = rgba[i * 4 + 2];
      out[n + i] = rgba[i * 4 + 1];
      out[2 * n + i] = rgba[i * 4];
    }
  return out;
}

type Point = [x: number, y: number, score: number];

/** A head box (input px) from one person's 17 COCO body points, or null. */
export function headFromPoints(kp: Point[]): Crop | null {
  const pts = kp.slice(0, 5).filter((p) => p[2] >= POINT_SCORE);
  const sh = [kp[5], kp[6]].filter((p) => p && p[2] >= POINT_SCORE);
  const shw = sh.length === 2 ? Math.abs(sh[0][0] - sh[1][0]) : 0;
  if (pts.length) {
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
    const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
    const span = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
    const s = Math.max(span * 1.6, shw * 0.55);
    if (s < 1) return null;
    return { x: cx - s / 2, y: cy - s * 0.6, w: s, h: s * 1.1 };
  }
  if (shw > 4) {
    // Looking down or away: the head sits above the shoulders.
    const cx = (sh[0][0] + sh[1][0]) / 2;
    const top = Math.min(sh[0][1], sh[1][1]);
    const s = shw * 0.6;
    return { x: cx - s / 2, y: top - s * 1.1, w: s, h: s * 1.05 };
  }
  return null;
}

/** Share of the smaller box covered by the other. */
export function overlapOfSmaller(a: Crop, b: Crop): number {
  const ix = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
  const iy = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  return (ix * iy) / Math.max(1e-9, Math.min(a.w * a.h, b.w * b.h));
}

const r3 = (v: number) => Math.round(v * 1000) / 1000;

/**
 * Heads (boxes in fractions of the photo, rounded to 0.001; scores to 0.01; surest first) from RTMO's outputs: `dets` N×5
 * (x0, y0, x1, y1, score) and `points` N×17×3 (x, y, score), both in input px; `nw × nh` is the photo's size
 * in the input. Duplicates (one person found twice) are dropped.
 */
export function headsFromPose(dets: ArrayLike<number>, points: ArrayLike<number>, n: number, nw: number, nh: number): Head[] {
  const people: { score: number; kp: Point[] }[] = [];
  for (let i = 0; i < n; i++) {
    const score = dets[i * 5 + 4];
    if (!(score >= PERSON_SCORE)) continue;
    const kp: Point[] = [];
    for (let k = 0; k < 17; k++) kp.push([points[(i * 17 + k) * 3], points[(i * 17 + k) * 3 + 1], points[(i * 17 + k) * 3 + 2]]);
    people.push({ score, kp });
  }
  people.sort((a, b) => b.score - a.score);
  const heads: Head[] = [];
  for (const p of people) {
    const b = headFromPoints(p.kp);
    if (!b) continue;
    const x0 = Math.max(0, b.x / nw);
    const y0 = Math.max(0, b.y / nh);
    const x1 = Math.min(1, (b.x + b.w) / nw);
    const y1 = Math.min(1, (b.y + b.h) / nh);
    if (x1 - x0 < 0.005 || y1 - y0 < 0.005) continue;
    const box = { x: r3(x0), y: r3(y0), w: r3(x1 - x0), h: r3(y1 - y0) };
    if (heads.some((h) => overlapOfSmaller(h.box, box) >= SAME_HEAD)) continue;
    const hands = [p.kp[9], p.kp[10]]
      .filter((q) => q[2] >= POINT_SCORE)
      .map((q): [number, number] => [r3(Math.min(1, Math.max(0, q[0] / nw))), r3(Math.min(1, Math.max(0, q[1] / nh)))]);
    heads.push({ box, score: Math.round(p.score * 100) / 100, hands });
    if (heads.length >= MAX_HEADS) break;
  }
  return heads;
}

/** The same heads with their boxes moved (e.g. into a `_mirrors` copy, like its faces). */
export function moveHeads(heads: Head[], move: (boxes: Crop[]) => Crop[]): Head[] {
  const boxes = move(heads.map((h) => h.box));
  // Hands move as zero-size boxes.
  const hands = heads.map((h) => (h.hands ? move(h.hands.map(([x, y]) => ({ x, y, w: 0, h: 0 }))).map((b): [number, number] => [b.x, b.y]) : undefined));
  return heads.map((h, i) => (hands[i] ? { box: boxes[i], score: h.score, hands: hands[i] } : { box: boxes[i], score: h.score }));
}

/**
 * Head switch: on since the user OK'd the before/after flyers (2026-12-22). Off, layouts ignore the heads
 * (imports store `analysis.heads` either way).
 */
let headsOn = true;
export function setHeads(on: boolean): void {
  headsOn = on;
}
export function headsEnabled(): boolean {
  return headsOn;
}

const centreIn = (f: Crop, b: Crop, grow: number) => {
  const cx = f.x + f.w / 2;
  const cy = f.y + f.h / 2;
  return cx >= b.x - b.w * grow && cx <= b.x + b.w * (1 + grow) && cy >= b.y - b.h * grow && cy <= b.y + b.h * (1 + grow);
};

/**
 * The heads that count as members whose face wasn't found (photo fractions): sure ones (`MEMBER_SCORE`) with no
 * detected face over them (members, crowd, posters the user marked, faces cut by the edge), and about member
 * size: at least 40% of the median width of the heads that do have a main face over them (or 60% of the main
 * faces' median width when none do; half the biggest head's width when no face was found). That keeps out the
 * small people behind the band (punkis bench) and the crowd. None for photos whose faces the user picked: those
 * are exactly the members.
 */
const over = (f: Crop, h: Crop) => centreIn(f, h, 0.15) || centreIn(h, f, 0.5);

/** Sure heads with no known face (members, crowd, the user's other faces, edge faces) over them. */
function freeHeads(a: Asset | undefined): Head[] {
  const an = a?.analysis;
  if (!headsOn || !an?.heads?.length || an.facesManual) return [];
  const known = [...(an.faces ?? []), ...(an.otherFaces ?? []), ...(an.edgeFaces ?? [])];
  return an.heads.filter((h) => h.score >= MEMBER_SCORE && !known.some((f) => over(f, h.box)));
}

/** How many sure heads have no face over them (the crowd rule counts them as people). */
export function freeHeadCount(a: Asset | undefined): number {
  return freeHeads(a).length;
}

/**
 * Enough people for the crowd rule (faces + faceless member heads ≥ `CROWD_PEOPLE`): only these photos get the
 * instrument model (about 2 s a photo in a web worker), so most imports don't wait for it.
 */
export function mayBeCrowd(a: Asset | undefined): boolean {
  return (a?.analysis?.faces?.length ?? 0) + freeHeadCount(a) >= CROWD_PEOPLE;
}

export function extraHeads(a: Asset | undefined): Crop[] {
  const an = a?.analysis;
  const free = freeHeads(a);
  if (!an?.heads || !free.length) return [];
  const faces = an.faces ?? [];
  const median = (v: number[]) => [...v].sort((p, q) => p - q)[Math.floor(v.length / 2)];
  let minW: number;
  if (faces.length) {
    const big = Math.max(...faces.map((f) => f.w * f.h));
    const main = faces.filter((f) => f.w * f.h >= big * 0.25);
    const withFace = an.heads.filter((h) => main.some((f) => over(f, h.box)));
    minW = withFace.length ? 0.4 * median(withFace.map((h) => h.box.w)) : 0.6 * median(main.map((f) => f.w));
  } else {
    minW = 0.5 * Math.max(...an.heads.map((h) => h.box.w));
  }
  // Crowd photos: nobody much smaller than the players (model/instruments.ts).
  const crowd = crowdLimits(a, free.length);
  if (crowd) minW = Math.max(minW, crowd.head);
  return free.filter((h) => h.box.w >= minW).map((h) => h.box);
}

/**
 * The photo's faces plus its member heads (where text, tape and crops must keep clear). On crowd photos the
 * crowd's faces are left out (model/instruments.ts): text may sit over the audience, not over the band.
 */
export function facesWithHeads(a: Asset | undefined): Crop[] {
  const all = a?.analysis?.faces ?? [];
  const faces = all.length ? withoutCrowd(all, a, freeHeadCount(a)) : all;
  const heads = extraHeads(a);
  return heads.length ? [...faces, ...heads] : faces;
}
