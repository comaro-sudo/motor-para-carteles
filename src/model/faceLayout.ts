/**
 * Faces vs text blocks on a flyer (plan P4: never cover a face with text or the logo).
 * Pure geometry in artboard pixels; used by templates to choose a layout, by the
 * gallery to mark flyers that still cover a face, and by the editor to warn.
 */
import type { Measure } from './showLayout';
import { wrapCount } from './wrap';
import type { Asset, FlyerDoc, FlyerElement, ImageElement, TextElement } from './types';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Faces smaller than this share of the flyer are ignored (crowds, posters on a wall)...
 * unless they are the main faces of the photo: a full-body band shot has only small faces,
 * and those must still be kept clear (BRAILLE 421/422, 2026-11-21: logo over four ~45 px faces).
 */
export const TINY_FACE = 0.004;
/** A face below TINY_FACE still counts when it is at least this share of the photo's biggest face. */
export const MAIN_FACE_SHARE = 0.25;
/** Below this share of the flyer a face never counts (detector noise). */
export const MIN_FACE = 0.0005;

const area = (r: Rect) => Math.max(0, r.w) * Math.max(0, r.h);

export function intersection(a: Rect, b: Rect): number {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

/**
 * Faces of one photo element on the artboard (px), with a safety margin
 * (+15% each side, +30% above for hair). Faces outside the visible crop are dropped.
 */
export function facesOfPhoto(el: ImageElement, asset: Asset | undefined, W: number, H: number): Rect[] {
  const faces = asset?.analysis?.faces;
  if (!faces?.length || el.rotation) return [];
  const crop = el.crop ?? { x: 0, y: 0, w: 1, h: 1 };
  const fx = el.x * W;
  const fy = el.y * H;
  const fw = el.w * W;
  const fh = fw * el.aspect;
  const out: Rect[] = [];
  const biggest = Math.max(...faces.map((f) => f.w * f.h));
  for (const f of faces) {
    const main = f.w * f.h >= biggest * MAIN_FACE_SHARE;
    // Source fractions → frame fractions → artboard px.
    const x = fx + ((f.x - crop.x) / crop.w) * fw;
    const y = fy + ((f.y - crop.y) / crop.h) * fh;
    const w = (f.w / crop.w) * fw;
    const h = (f.h / crop.h) * fh;
    if (x + w < fx || y + h < fy || x > fx + fw || y > fy + fh) continue; // cropped away
    const share = (w * h) / (W * H);
    if (share < MIN_FACE || (share < TINY_FACE && !main)) continue;
    // Safety margin, then clipped to the visible frame (text outside the photo can't cover a face).
    const m = { x: x - w * 0.15, y: y - h * 0.3, w: w * 1.3, h: h * 1.45 };
    const x0 = Math.max(m.x, fx);
    const y0 = Math.max(m.y, fy);
    const x1 = Math.min(m.x + m.w, fx + fw);
    const y1 = Math.min(m.y + m.h, fy + fh);
    if (x1 > x0 && y1 > y0) out.push({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
  }
  return out;
}

/** Every face visible on the flyer (px). */
export function facesOnFlyer(doc: FlyerDoc): Rect[] {
  const { width: W, height: H } = doc.artboard;
  return doc.elements.flatMap((e) => (e.type === 'image' && e.visible ? facesOfPhoto(e, doc.assets[e.assetId], W, H) : []));
}

/** The box a text element really covers (its lines, not its whole wrap width), in px. */
export function textBox(el: TextElement, W: number, H: number, measure: Measure): Rect {
  const fontPx = el.fontSize * W;
  const stretch = el.stretch && el.stretch > 0 ? el.stretch : 1;
  const boxW = el.w * W;
  let lines = 0;
  let widest = 0;
  const width1px = (t: string) => (measure(t, el.fontFamily, el.fontWeight, el.italic) + el.letterSpacing * t.length) * stretch;
  for (const line of el.text.split('\n')) {
    const lw = width1px(line) * fontPx;
    lines += wrapCount(line, width1px, fontPx, boxW);
    widest = Math.max(widest, Math.min(lw, boxW));
  }
  const x0 = el.x * W;
  const x = el.align === 'center' ? x0 + (boxW - widest) / 2 : el.align === 'right' ? x0 + boxW - widest : x0;
  return { x, y: el.y * H, w: widest, h: fontPx * el.lineHeight * lines };
}

/** Blocks that must not cover faces: every visible text, and every image that isn't a face-carrying photo. */
export function blockBoxes(doc: FlyerDoc, measure: Measure): { el: FlyerElement; rect: Rect }[] {
  const { width: W, height: H } = doc.artboard;
  const out: { el: FlyerElement; rect: Rect }[] = [];
  for (const e of doc.elements) {
    if (!e.visible) continue;
    if (e.type === 'text') {
      if (e.text.trim()) out.push({ el: e, rect: textBox(e, W, H, measure) });
    } else if (!doc.assets[e.assetId]?.analysis?.faces?.length || e.bind === 'headliner' || e.bind?.startsWith('logo:')) {
      if (e.bind === 'mainPhoto') continue;
      out.push({ el: e, rect: { x: e.x * W, y: e.y * H, w: e.w * W, h: e.w * W * e.aspect } });
    }
  }
  return out;
}

export interface FaceOverlap {
  elementId: string;
  /** Share of the covered face area (0–1). */
  share: number;
}

/** Which blocks cover a face, and how much (sorted, worst first). */
export function faceOverlaps(doc: FlyerDoc, measure: Measure): FaceOverlap[] {
  const faces = facesOnFlyer(doc);
  if (!faces.length) return [];
  const out: FaceOverlap[] = [];
  for (const { el, rect } of blockBoxes(doc, measure)) {
    let covered = 0;
    let total = 0;
    for (const f of faces) {
      covered += intersection(rect, f);
      total += area(f);
    }
    if (covered > 0) out.push({ elementId: el.id, share: covered / total });
  }
  return out.sort((a, b) => b.share - a.share);
}

/** Total covered face area (px²), for comparing candidate layouts. */
export function coveredFaceArea(doc: FlyerDoc, measure: Measure): number {
  const faces = facesOnFlyer(doc);
  if (!faces.length) return 0;
  let s = 0;
  for (const { rect } of blockBoxes(doc, measure)) for (const f of faces) s += intersection(rect, f);
  return s;
}

/**
 * Pairs of blocks (text, logo) that overlap each other by more than `tolerance` of the
 * smaller one (user, 2026-11-17: "text blocks overlapping"). Returns element ids.
 */
export function blockOverlaps(doc: FlyerDoc, measure: Measure, tolerance = 0.08): [string, string][] {
  const boxes = blockBoxes(doc, measure);
  const out: [string, string][] = [];
  for (let i = 0; i < boxes.length; i++)
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i].rect;
      const b = boxes[j].rect;
      const small = Math.min(area(a), area(b));
      if (small > 0 && intersection(a, b) / small > tolerance) out.push([boxes[i].el.id, boxes[j].el.id]);
    }
  return out;
}
