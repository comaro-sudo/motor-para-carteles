/**
 * Faces vs text blocks on a flyer (plan P4: never cover a face with text or the logo).
 * Pure geometry in artboard pixels; used by templates to choose a layout, by the
 * gallery to mark flyers that still cover a face, and by the editor to warn.
 */
import type { Measure } from './showLayout';
import { wrapCount } from './wrap';
import type { Asset, Crop, FlyerDoc, FlyerElement, ImageElement, TextElement } from './types';
import { facesWithHeads } from './heads';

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
  // Members' heads with no face found count as faces here (model/heads.ts; off until the user OKs it).
  const faces = facesWithHeads(asset);
  if (!faces.length || el.rotation || el.softFill) return []; // nobody to recognise in a blurred background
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
  // Text on an arc takes more height (the curve's rise or dip).
  const arcExtra = el.arc ? Math.abs(el.arc) * boxW * 0.25 : 0;
  return { x, y: el.y * H, w: widest, h: fontPx * el.lineHeight * lines + arcExtra };
}

/** Blocks that must not cover faces: every visible text, and every image that isn't a face-carrying photo. */
export function blockBoxes(doc: FlyerDoc, measure: Measure): { el: FlyerElement; rect: Rect }[] {
  const { width: W, height: H } = doc.artboard;
  const out: { el: FlyerElement; rect: Rect }[] = [];
  for (const e of doc.elements) {
    if (!e.visible) continue;
    if (e.type === 'text') {
      if (e.text.trim()) out.push({ el: e, rect: textBox(e, W, H, measure) });
    } else if (!facesWithHeads(doc.assets[e.assetId]).length || e.bind === 'headliner' || e.bind?.startsWith('logo:')) {
      if (e.bind === 'mainPhoto' || e.softFill) continue;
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
/** Faces with the index of their photo in the stacking order (text below a photo can't cover its faces). */
function facesByLayer(doc: FlyerDoc): { rect: Rect; layer: number }[] {
  const { width: W, height: H } = doc.artboard;
  return doc.elements.flatMap((e, layer) => (e.type === 'image' && e.visible ? facesOfPhoto(e, doc.assets[e.assetId], W, H).map((rect) => ({ rect, layer })) : []));
}

/**
 * A thin top-bar `eventName` / `presenter` may graze hair at the top edge of a face box
 * (docs/design-rules.md §1, BRAILLE 257/258), as long as it stays clear of the actual face.
 * Trims the +30% top hair margin (30 / 140 ≈ 0.215 of the padded height) for those elements only.
 */
function faceRectFor(el: FlyerElement, rect: Rect): Rect {
  if (el.type === 'text' && (el.bind === 'eventName' || el.bind === 'presenter') && el.y < 0.12) {
    const hair = rect.h * 0.215;
    return { x: rect.x, y: rect.y + hair, w: rect.w, h: Math.max(0, rect.h - hair) };
  }
  return rect;
}

export function faceOverlaps(doc: FlyerDoc, measure: Measure): FaceOverlap[] {
  const faces = facesByLayer(doc);
  if (!faces.length) return [];
  const out: FaceOverlap[] = [];
  for (const { el, rect } of blockBoxes(doc, measure)) {
    const layer = doc.elements.indexOf(el);
    let covered = 0;
    let total = 0;
    for (const f of faces) {
      if (layer < f.layer) continue; // drawn under the photo (text behind a cut-out band)
      const fr = faceRectFor(el, f.rect);
      covered += intersection(rect, fr);
      total += area(fr);
    }
    if (covered > 0) out.push({ elementId: el.id, share: covered / total });
  }
  return out.sort((a, b) => b.share - a.share);
}

/** Total covered face area (px²), for comparing candidate layouts. */
export function coveredFaceArea(doc: FlyerDoc, measure: Measure): number {
  const faces = facesByLayer(doc);
  if (!faces.length) return 0;
  let s = 0;
  for (const { el, rect } of blockBoxes(doc, measure)) {
    const layer = doc.elements.indexOf(el);
    for (const f of faces) if (layer > f.layer) s += intersection(rect, faceRectFor(el, f.rect));
  }
  return s;
}

/** Boxes in a photo's fractions → artboard px inside that photo element's visible frame (no margin). */
export function photoBoxesOnArtboard(el: ImageElement, boxes: Crop[], W: number, H: number): Rect[] {
  if (el.rotation) return [];
  const crop = el.crop ?? { x: 0, y: 0, w: 1, h: 1 };
  const fx = el.x * W;
  const fy = el.y * H;
  const fw = el.w * W;
  const fh = fw * el.aspect;
  const out: Rect[] = [];
  for (const b of boxes) {
    const x0 = Math.max(fx + ((b.x - crop.x) / crop.w) * fw, fx);
    const y0 = Math.max(fy + ((b.y - crop.y) / crop.h) * fh, fy);
    const x1 = Math.min(fx + ((b.x + b.w - crop.x) / crop.w) * fw, fx + fw);
    const y1 = Math.min(fy + ((b.y + b.h - crop.y) / crop.h) * fh, fy + fh);
    if (x1 > x0 && y1 > y0) out.push({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
  }
  return out;
}

/**
 * Area (px²) of extra photo boxes (e.g. soft faces, `mirror.ts`) covered by blocks drawn above the main
 * photo. `boxesOf` gives the boxes of an asset in photo fractions.
 */
export function coveredBoxArea(doc: FlyerDoc, measure: Measure, boxesOf: (a: Asset) => Crop[]): number {
  const { width: W, height: H } = doc.artboard;
  const boxes = doc.elements.flatMap((e, layer) => {
    if (e.type !== 'image' || !e.visible || e.bind !== 'mainPhoto') return [];
    const a = doc.assets[e.assetId];
    return a ? photoBoxesOnArtboard(e, boxesOf(a), W, H).map((rect) => ({ rect, layer })) : [];
  });
  if (!boxes.length) return 0;
  let s = 0;
  for (const { el, rect } of blockBoxes(doc, measure)) {
    const layer = doc.elements.indexOf(el);
    for (const b of boxes) if (layer > b.layer) s += intersection(rect, b.rect);
  }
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

/** One detected (or hand-marked) face as drawn on the flyer: the photo it belongs to, its index there, its box (px, no margin). */
export interface FaceBox {
  /** The photo whose face list holds it (for a `_mirrors` image: the original photo). */
  assetId: string;
  index: number;
  rect: Rect;
}

/**
 * Every face of every visible photo element, as boxes on the artboard (px), for the editor's
 * "mark faces" tool. Faces of a `_mirrors` companion are reported against the original photo.
 */
export function faceBoxes(doc: FlyerDoc): FaceBox[] {
  const { width: W, height: H } = doc.artboard;
  const out: FaceBox[] = [];
  for (const el of doc.elements) {
    if (el.type !== 'image' || !el.visible || el.rotation) continue;
    const a = doc.assets[el.assetId];
    const original = a?.mirrorOf ? doc.assets[a.mirrorOf] : a;
    const faces = original?.analysis?.faces;
    if (!a || !original || !faces?.length) continue;
    const crop = el.crop ?? { x: 0, y: 0, w: 1, h: 1 };
    const fx = el.x * W;
    const fy = el.y * H;
    const fw = el.w * W;
    const fh = fw * el.aspect;
    faces.forEach((f0, index) => {
      // In the mirrored image the original is the middle third (vertical or horizontal).
      const f = a.mirrorOf
        ? a.mirrorAxis === 'h'
          ? { x: (f0.x + 1) / 3, y: f0.y, w: f0.w / 3, h: f0.h }
          : { x: f0.x, y: (f0.y + 1) / 3, w: f0.w, h: f0.h / 3 }
        : f0;
      const rect = { x: fx + ((f.x - crop.x) / crop.w) * fw, y: fy + ((f.y - crop.y) / crop.h) * fh, w: (f.w / crop.w) * fw, h: (f.h / crop.h) * fh };
      if (rect.x + rect.w < fx || rect.y + rect.h < fy || rect.x > fx + fw || rect.y > fy + fh) return;
      out.push({ assetId: original.id, index, rect });
    });
  }
  return out;
}

/**
 * A box drawn on the artboard (px) → a face on the photo shown under it, as fractions of the ORIGINAL
 * photo (undoing the crop, and the `_mirrors` layout when the companion is shown). Undefined when the
 * box isn't over a photo with pixels analysed.
 */
export function boxToFace(doc: FlyerDoc, box: Rect): { assetId: string; face: Crop } | undefined {
  const { width: W, height: H } = doc.artboard;
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  // Topmost photo element under the box centre (logos and other images with no faces analysis are skipped).
  const els = doc.elements.filter((e): e is ImageElement => e.type === 'image' && e.visible && !e.rotation && !e.tint && !e.softFill);
  for (let k = els.length - 1; k >= 0; k--) {
    const el = els[k];
    const a = doc.assets[el.assetId];
    const original = a?.mirrorOf ? doc.assets[a.mirrorOf] : a;
    if (!a || !original) continue;
    const fx = el.x * W;
    const fy = el.y * H;
    const fw = el.w * W;
    const fh = fw * el.aspect;
    if (cx < fx || cx > fx + fw || cy < fy || cy > fy + fh) continue;
    const crop = el.crop ?? { x: 0, y: 0, w: 1, h: 1 };
    let f: Crop = { x: crop.x + ((box.x - fx) / fw) * crop.w, y: crop.y + ((box.y - fy) / fh) * crop.h, w: (box.w / fw) * crop.w, h: (box.h / fh) * crop.h };
    if (a.mirrorOf) {
      f = a.mirrorAxis === 'h' ? { x: f.x * 3 - 1, y: f.y, w: f.w * 3, h: f.h } : { x: f.x, y: f.y * 3 - 1, w: f.w, h: f.h * 3 };
    }
    const clamp = (v: number) => Math.min(1, Math.max(0, v));
    const x0 = clamp(f.x);
    const y0 = clamp(f.y);
    const x1 = clamp(f.x + f.w);
    const y1 = clamp(f.y + f.h);
    if (x1 - x0 < 0.005 || y1 - y0 < 0.005) return undefined;
    return { assetId: original.id, face: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } };
  }
  return undefined;
}
