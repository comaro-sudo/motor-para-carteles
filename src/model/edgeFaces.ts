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
