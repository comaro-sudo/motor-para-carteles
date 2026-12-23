/**
 * Masking-tape strips over a photo's corners (Phase 3 texture, procedural: no image files).
 * Pure geometry in the photo's own frame (origin = its top-left, unrotated; it rotates with the photo),
 * plus a corner picker that leaves faces alone. Drawn by canvas/attrs.ts `tapeAttrs`.
 */
import type { Rect } from './faceLayout';
import { rngFrom } from './templates/common';
import type { Asset, ImageElement, TapeCorner } from './types';
import { facesWithHeads } from './heads';

export const TAPE_COLOR = '#efe4c4';
export const TAPE_OPACITY = 0.86;

/** Torn-end strip polygons (flat [x, y, …] lists, px in the photo's frame), one per taped corner. */
export function tapeStrips(el: ImageElement, W: number): number[][] {
  if (!el.tape?.corners.length) return [];
  const fw = el.w * W;
  const fh = fw * el.aspect;
  const rng = rngFrom(el.tape.seed);
  const len = Math.max(W * 0.07, Math.min(W * 0.16, Math.min(fw, fh) * 0.34));
  const thick = len * 0.3;
  const at: Record<TapeCorner, [number, number, number]> = {
    tl: [0, 0, -45],
    tr: [fw, 0, 45],
    bl: [0, fh, 45],
    br: [fw, fh, -45],
  };
  return el.tape.corners.map((c) => {
    const [cx, cy, base] = at[c];
    const a = ((base + (rng() * 2 - 1) * 9) * Math.PI) / 180;
    const shift = (rng() * 2 - 1) * len * 0.08;
    // Strip outline in its own (u along, v across) coordinates, torn ends as small zigzags.
    const pts: [number, number][] = [];
    const half = len / 2;
    const teeth = 5;
    pts.push([-half, -thick / 2], [half, -thick / 2]);
    for (let i = 1; i < teeth; i++) pts.push([half + (i % 2 ? 1 : -1) * thick * 0.08 * (0.5 + rng()), -thick / 2 + (thick * i) / teeth]);
    pts.push([half, thick / 2], [-half, thick / 2]);
    for (let i = teeth - 1; i > 0; i--) pts.push([-half + (i % 2 ? 1 : -1) * thick * 0.08 * (0.5 + rng()), -thick / 2 + (thick * i) / teeth]);
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    return pts.flatMap(([u, v]) => [cx + (u + shift) * cos - v * sin, cy + (u + shift) * sin + v * cos]);
  });
}

/** Bounding box of a flat point list. */
export function boundsOf(pts: number[]): Rect {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < pts.length; i += 2) {
    x0 = Math.min(x0, pts[i]);
    x1 = Math.max(x1, pts[i]);
    y0 = Math.min(y0, pts[i + 1]);
    y1 = Math.max(y1, pts[i + 1]);
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** The photo's faces in its own frame (px), through the crop. */
export function facesInFrame(el: ImageElement, asset: Asset | undefined, W: number): Rect[] {
  const faces = facesWithHeads(asset);
  const crop = el.crop ?? { x: 0, y: 0, w: 1, h: 1 };
  const fw = el.w * W;
  const fh = fw * el.aspect;
  return faces.map((f) => ({ x: ((f.x - crop.x) / crop.w) * fw, y: ((f.y - crop.y) / crop.h) * fh, w: (f.w / crop.w) * fw, h: (f.h / crop.h) * fh }));
}

const hits = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/**
 * Tape for a photo: two corners (the top pair, else a diagonal, else any two), none touching a face;
 * fewer when faces are everywhere. Returns undefined when no corner is free.
 */
export function tapeFor(el: ImageElement, asset: Asset | undefined, W: number, seed: number): ImageElement['tape'] {
  const faces = facesInFrame(el, asset, W);
  const free = (c: TapeCorner) => {
    const [s] = tapeStrips({ ...el, tape: { corners: [c], seed } }, W);
    const b = boundsOf(s);
    return !faces.some((f) => hits(b, f));
  };
  const pairs: TapeCorner[][] = [['tl', 'tr'], ['tl', 'br'], ['tr', 'bl'], ['bl', 'br']];
  const pair = pairs.find((p) => p.every(free));
  if (pair) return { corners: pair, seed };
  const one = (['tl', 'tr', 'bl', 'br'] as TapeCorner[]).find(free);
  return one ? { corners: [one], seed } : undefined;
}
