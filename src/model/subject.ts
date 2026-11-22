/**
 * Subject mask maths (subject-detection-plan.md). The mask is a SUBJECT_W × SUBJECT_H grid of 0–1
 * per photo (`analysis.subject`, from u2netp at import): how much each cell is the band (people +
 * instruments). Pure, unit-tested.
 *
 * - `subjectIn`: how much of an area of the photo is subject
 * - `clutterOf`: how busy the background is outside the subject (posters, gear, birthday clutter)
 * - `subjectCovered`: how much subject the text/logo blocks of a flyer sit on
 */
import { blockBoxes, intersection, type Rect } from './faceLayout';
import type { Measure } from './showLayout';
import { GRID_H, GRID_W, type Crop, type FlyerDoc, type ImageElement, type PhotoAnalysis } from './types';

export const SUBJECT_W = 24;
export const SUBJECT_H = 32;

/** Mean subject value inside `r` (fractions of the image). */
export function subjectIn(grid: number[] | undefined, r: Crop): number | undefined {
  if (!grid || grid.length !== SUBJECT_W * SUBJECT_H) return undefined;
  const x0 = Math.max(0, Math.floor(r.x * SUBJECT_W));
  const x1 = Math.min(SUBJECT_W, Math.ceil((r.x + r.w) * SUBJECT_W));
  const y0 = Math.max(0, Math.floor(r.y * SUBJECT_H));
  const y1 = Math.min(SUBJECT_H, Math.ceil((r.y + r.h) * SUBJECT_H));
  let s = 0;
  let n = 0;
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) (s += grid[y * SUBJECT_W + x]), n++;
  return n ? s / n : undefined;
}

/**
 * Busy background, 0 (calm) – 1 (cluttered): the mean local contrast of the brightness grid in the
 * cells that are NOT subject. A band in front of a plain wall scores low; a drummer surrounded by
 * posters and party decorations scores high. Undefined without a mask.
 */
export function clutterOf(a: PhotoAnalysis | undefined): number | undefined {
  const g = a?.grid;
  if (!a?.subject || !g || g.length !== GRID_W * GRID_H) return undefined;
  let s = 0;
  let n = 0;
  for (let y = 1; y < GRID_H - 1; y++)
    for (let x = 1; x < GRID_W - 1; x++) {
      const subj = subjectIn(a.subject, { x: x / GRID_W, y: y / GRID_H, w: 1 / GRID_W, h: 1 / GRID_H }) ?? 0;
      if (subj > 0.3) continue;
      const i = y * GRID_W + x;
      s += Math.abs(4 * g[i] - g[i - 1] - g[i + 1] - g[i - GRID_W] - g[i + GRID_W]);
      n++;
    }
  return n < 8 ? 0 : Math.min(1, s / n / CLUTTER_FULL);
}

/** Mean |Laplacian| of the background cells at which a photo counts as fully cluttered (calibrated on BRAILLE). */
export const CLUTTER_FULL = 0.25;

/**
 * How much subject the flyer's text and logo blocks cover: Σ block area × subject under it, as a share
 * of the artboard. 0 when the main photo has no mask. Used to prefer layouts that keep text off the band.
 */
export function subjectCovered(doc: FlyerDoc, measure: Measure): number {
  const { width: W, height: H } = doc.artboard;
  const main = doc.elements.find((e): e is ImageElement => e.type === 'image' && e.bind === 'mainPhoto' && e.visible);
  const a = main && doc.assets[main.assetId];
  const original = a?.mirrorOf ? undefined : a; // the mask is of the original photo, not its mirrors
  if (!main || !original?.analysis?.subject) return 0;
  const frame: Rect = { x: main.x * W, y: main.y * H, w: main.w * W, h: main.w * W * main.aspect };
  const crop = main.crop ?? { x: 0, y: 0, w: 1, h: 1 };
  let total = 0;
  for (const { rect } of blockBoxes(doc, measure)) {
    const inter = intersection(rect, frame);
    if (!inter) continue;
    const x0 = Math.max(rect.x, frame.x);
    const y0 = Math.max(rect.y, frame.y);
    const x1 = Math.min(rect.x + rect.w, frame.x + frame.w);
    const y1 = Math.min(rect.y + rect.h, frame.y + frame.h);
    const r: Crop = {
      x: crop.x + ((x0 - frame.x) / frame.w) * crop.w,
      y: crop.y + ((y0 - frame.y) / frame.h) * crop.h,
      w: ((x1 - x0) / frame.w) * crop.w,
      h: ((y1 - y0) / frame.h) * crop.h,
    };
    total += inter * (subjectIn(original.analysis.subject, r) ?? 0);
  }
  return total / (W * H);
}
