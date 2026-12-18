/**
 * Second face search along a photo's edges (docs/plans/faces/edge-faces-plan.md): pure geometry. The detector
 * sees the whole photo letterboxed into 320×240, so a face cut by the edge can be a handful of pixels. Here the
 * photo is cut into overlapping windows that are `zoom` times larger to the detector.
 *
 * Windows, not strips: a full-height side strip of a portrait photo is limited by its height and shrinks exactly
 * as much as the whole photo, so it gains nothing.
 *
 * Edge faces are only for hiding mirrored copies (user, 2026-12-15): they never count as members, so crops and
 * text don't move on their account.
 */
import type { Crop } from './types';

/** The detector's input, px. */
const NET_W = 320;
const NET_H = 240;
/** A find counts as an edge face when its box comes this close to the photo's edge (fraction of that side). */
export const EDGE_BAND = 0.12;

/** Overlapping windows (photo fractions) shown `zoom`× larger to the detector than the whole photo; only those touching an edge. */
export function edgeWindows(w: number, h: number, zoom = 2): Crop[] {
  const fit = Math.min(NET_W / w, NET_H / h);
  const ww = Math.min(1, NET_W / (fit * zoom) / w);
  const wh = Math.min(1, NET_H / (fit * zoom) / h);
  // Neighbours overlap by at least a quarter, so a face on a window border is whole in the next one.
  const starts = (size: number) => {
    if (size >= 1) return [0];
    const n = Math.ceil((1 - size) / (size * 0.75)) + 1;
    return Array.from({ length: n }, (_, i) => (i * (1 - size)) / (n - 1));
  };
  const eps = 1e-6;
  return starts(wh).flatMap((y) => starts(ww).map((x) => ({ x, y, w: ww, h: wh }))).filter((t) => t.x < eps || t.y < eps || t.x + t.w > 1 - eps || t.y + t.h > 1 - eps);
}

/** A box in a window's fractions → photo fractions. */
export const fromWindow = (b: Crop, win: Crop): Crop => ({ x: win.x + b.x * win.w, y: win.y + b.y * win.h, w: b.w * win.w, h: b.h * win.h });

const inter = (a: Crop, b: Crop) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));

/** Same face: half of the smaller box is shared (a cut-off view of a face is much smaller than the whole one, so IoU alone misses it). */
export const sameFace = (a: Crop, b: Crop) => inter(a, b) >= 0.5 * Math.min(a.w * a.h, b.w * b.h);

/** The new faces near an edge: best score first, without duplicates or faces already known. */
export function newEdgeFaces(found: { box: Crop; score: number }[], known: Crop[], minScore: number): { box: Crop; score: number }[] {
  const out: { box: Crop; score: number }[] = [];
  for (const f of [...found].sort((a, b) => b.score - a.score)) {
    const b = f.box;
    if (f.score < minScore) continue;
    const near = b.x < EDGE_BAND || b.y < EDGE_BAND || b.x + b.w > 1 - EDGE_BAND || b.y + b.h > 1 - EDGE_BAND;
    if (!near || known.some((k) => sameFace(k, b)) || out.some((o) => sameFace(o.box, b))) continue;
    out.push(f);
  }
  return out;
}

/** How much of its own mirror image a photo is extended with, per side, to make faces cut by the edge whole. */
export const MIRROR_PAD = 0.25;

/** A box on the extended photo → the part of it inside the photo, or undefined when it's only in the mirror. */
export function fromMirrorPad(b: Crop): Crop | undefined {
  const k = 1 + 2 * MIRROR_PAD;
  const x0 = Math.max(0, b.x * k - MIRROR_PAD);
  const y0 = Math.max(0, b.y * k - MIRROR_PAD);
  const x1 = Math.min(1, (b.x + b.w) * k - MIRROR_PAD);
  const y1 = Math.min(1, (b.y + b.h) * k - MIRROR_PAD);
  return x1 - x0 > 0.01 && y1 - y0 > 0.01 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : undefined;
}

/** Faces found on the extended photo that the edge really cuts, and that aren't known faces. */
export function cutFaces(found: { box: Crop; score: number }[], known: Crop[], minScore: number): Crop[] {
  const touches = (b: Crop) => b.x < 0.005 || b.y < 0.005 || b.x + b.w > 0.995 || b.y + b.h > 0.995;
  const inside = found.flatMap((f) => {
    const box = fromMirrorPad(f.box);
    return box && touches(box) ? [{ box, score: f.score }] : [];
  });
  return newEdgeFaces(inside, known, minScore).map((f) => f.box);
}

/** More faces than this from the normal search is a crowd (as `facesUnsure`): looking closer only adds audience. */
const CROWD = 6;
/** A find much smaller than every known face is background (a poster, someone far away). */
const MIN_AREA_SHARE = 0.25;

/**
 * The detector's faces plus the ones only the enlarged windows show (user, 2026-12-18: "yes to the face search").
 * Known faces keep their exact boxes, so photos with nothing new to find don't change.
 */
export function addTileFaces(known: Crop[], found: { box: Crop; score: number }[], minScore: number): { faces: Crop[]; added: { box: Crop; score: number }[] } {
  if (known.length > CROWD) return { faces: known, added: [] };
  const area = (b: Crop) => b.w * b.h;
  const least = known.length ? MIN_AREA_SHARE * Math.min(...known.map(area)) : 0;
  const added: { box: Crop; score: number }[] = [];
  for (const f of [...found].sort((a, b) => b.score - a.score)) {
    if (f.score < minScore || area(f.box) < least) continue;
    if (known.some((k) => sameFace(k, f.box)) || added.some((a) => sameFace(a.box, f.box))) continue;
    added.push(f);
  }
  if (!added.length) return { faces: known, added };
  return { faces: [...known, ...added.map((a) => a.box)].sort((a, b) => area(b) - area(a)).slice(0, 12), added };
}
