/**
 * "_mirrors" photos (user, 2026-11-19): a photo that is too square (or wide) for a tall frame
 * gets a companion image three times as tall: the original in the middle, flipped copies above
 * and below. When a normal crop of the original can't show every member, the frame uses the
 * mirrored image at full width instead: all members fit, the original stays in view, and the
 * mirrored wall fills the space above and below.
 */
import type { Asset, Crop } from './types';
import { coverCrop } from './templates/common';
import { SUBJECT_H, SUBJECT_W, subjectIn } from './subject';

/** Photos less tall than this (height / width) get a `_mirrors` companion: anything flatter than the 3:4 poster frame. */
export const MIRROR_BELOW = 1.3;
/** Photos taller than this (height / width) can get a horizontal `_mirrors_h` companion for wide strips (`lineup`). */
export const MIRROR_H_ABOVE = 0.65;

/** Whether a photo should get a `_mirrors` companion. */
export function needsMirror(a: Asset): boolean {
  return !a.mirrorOf && a.mime !== 'image/svg+xml' && a.aspect < MIRROR_BELOW;
}

/**
 * Distinguishes real band members from wall-poster faces:
 * - When a subject mask exists, faces outside the mask (posters on walls, album art) are dropped,
 * - unless they line up with a face inside the mask: about the same size (½–2× the area) and at the
 *   same height (centres within 1.5 face heights). The mask can miss most of a band in front of a busy
 *   wall (BRAILLE's 213 Quintas photo against graffiti: only 2 of 4 members in the mask, so the other
 *   two were dropped, no `_mirrors` companion was made and a tall crop cut a member off; user,
 *   2026-11-24). A row of similar faces is a band; a poster face is a different size or elsewhere.
 */
export function memberFaces(faces: Crop[] | undefined, a?: Asset): Crop[] {
  if (!faces || !faces.length) return [];
  if (faces.length === 1) return faces;
  if (a?.analysis?.subject) {
    const s = a.analysis.subject;
    const inSubject = faces.filter((f) => (subjectIn(s, f) ?? 1) >= 0.2);
    if (inSubject.length > 0) {
      const cy = (f: Crop) => f.y + f.h / 2;
      const groupMate = (f: Crop) =>
        inSubject.some((m) => {
          const ratio = (f.w * f.h) / (m.w * m.h);
          return ratio >= 0.5 && ratio <= 2 && Math.abs(cy(f) - cy(m)) <= 1.5 * Math.max(f.h, m.h);
        });
      return faces.filter((f) => inSubject.includes(f) || groupMate(f));
    }
  }
  return faces;
}

/**
 * Worth making the companion at all: the photo is flatter than the frames, has faces, and the
 * faces don't fit a normal crop for the tallest frame (`frameAspect`, the artboard's h/w). Frames
 * less tall crop less, so they fit too. Skipping the rest saves encoding big 3×-tall images.
 */
export function mirrorUseful(a: Asset, frameAspect: number): boolean {
  const faces = memberFaces(a.analysis?.faces, a);
  return needsMirror(a) && !!faces.length && !facesFit(coverCrop(a.aspect, frameAspect, faces), faces);
}

/** Faces of the original, as fractions of the vertically mirrored image (the original is its middle third). */
export function mirroredFaces(faces: Crop[]): Crop[] {
  return faces.map((f) => ({ x: f.x, y: (f.y + 1) / 3, w: f.w, h: f.h / 3 }));
}

/** Faces of the original, as fractions of the horizontally mirrored image (the original is its middle third). */
export function mirroredFacesH(faces: Crop[]): Crop[] {
  return faces.map((f) => ({ x: (f.x + 1) / 3, y: f.y, w: f.w / 3, h: f.h }));
}

/** Topmost fraction (0–1) of the band in the 24×32 subject mask, or undefined if no mask / no band pixels. */
export function subjectTop(a: Asset | undefined): number | undefined {
  const s = a?.analysis?.subject;
  if (!s || s.length !== SUBJECT_W * SUBJECT_H) return undefined;
  for (let gy = 0; gy < SUBJECT_H; gy++) {
    let rowMax = 0;
    for (let gx = 0; gx < SUBJECT_W; gx++) {
      const v = s[gy * SUBJECT_W + gx];
      if (v > rowMax) rowMax = v;
    }
    if (rowMax >= 0.45) return gy / SUBJECT_H;
  }
  return undefined;
}

/**
 * True when a wide frame (`frameAspect`, e.g. `lineup` strip ≈ 0.37) cropping `a` vertically would
 * chop off either a detected band face OR the top of the band in the subject mask (e.g. a tilted /
 * hair-covered head that UltraFace missed, like the guitarist in BRAILLE 409–412 `dependientes.jpg`).
 */
export function wideCropCutsBand(a: Asset, frameAspect: number, crop: Crop): boolean {
  if (frameAspect >= a.aspect * 0.92) return false;
  const faces = memberFaces(a.analysis?.faces, a);
  if (faces.length >= 2 && !facesFit(crop, faces)) return true;
  const top = subjectTop(a);
  if (top !== undefined && crop.y > top + 0.05) return true;
  return false;
}

/** Worth making a 3×-wide `_mirrors_h` companion for wide frames (`lineup` strip ≈ 0.37). */
export function wideMirrorUseful(a: Asset, wideFrameAspect = 0.37): boolean {
  if (a.mirrorOf || a.mime === 'image/svg+xml' || a.aspect <= MIRROR_H_ABOVE) return false;
  const faces = memberFaces(a.analysis?.faces, a);
  const crop = coverCrop(a.aspect, wideFrameAspect, faces);
  return wideCropCutsBand(a, wideFrameAspect, crop);
}

/** Folds a normalized coordinate in [-1, 2] back into [0, 1] across the 0 and 1 mirror seams. */
export function mirrorCoord(t: number): number {
  const m = t < 0 ? -t : t > 1 ? 2 - t : t;
  return Math.max(0, Math.min(1, m));
}

/** True when `crop` extends outside the original [0, 1]×[0, 1] photo (needs virtual 3×3 mirror). */
export function cropNeedsMirror(c: Crop | undefined): boolean {
  if (!c) return false;
  const eps = 1e-4;
  return c.x < -eps || c.y < -eps || c.x + c.w > 1 + eps || c.y + c.h > 1 + eps;
}

/**
 * Unified virtual 3×3 mirror crop in original photo coordinates ([0, 1]×[0, 1] is the original,
 * [-1, 0] and [1, 2] are seamlessly flipped neighbor tiles). Keeps the band zoomed in and stays
 * inside face-free rooms in all 4 directions so no duplicated faces appear (mirror-3x3-plan.md).
 */
export function mirrorCrop3x3(
  photoAspect: number,
  frameAspect: number,
  faces?: Crop[],
  subTop?: number,
  faceY = 0.4,
): Crop {
  const main = faces?.length ? mainFaces(faces) : [];
  if (frameAspect >= photoAspect) {
    // Tall frame (poster / 9:16): keep full width, extend vertically into top headroom + bottom reflection.
    let h = frameAspect / photoAspect;
    if (h >= 3) {
      // Extreme aspect ratio: cover-crop the 3×-tall strip.
      const c = coverCrop(photoAspect * 3, frameAspect, main.length ? mirroredFaces(main) : undefined, { faceY });
      return { x: c.x, y: c.y * 3 - 1, w: c.w, h: c.h * 3 };
    }
    const top = main.length ? Math.min(...main.map((f) => f.y)) : (subTop ?? 0.25);
    const faceH = main[0]?.h ?? 0;
    const headroom = Math.min(1, Math.max(0, top - faceH * 0.6));
    const y = Math.max(-1, Math.min(0, Math.max(1 - h, -headroom)));
    return { x: 0, y, w: 1, h };
  }
  // Wide frame (lineup / house): zoom in vertically to the band, extend horizontally into face-free wings.
  let yTop: number;
  let yBot: number;
  if (main.length) {
    const faceTop = Math.min(...main.map((f) => f.y));
    const faceBot = Math.max(...main.map((f) => f.y + f.h));
    yTop = Math.max(0, Math.min(faceTop - 0.06, subTop !== undefined ? subTop - 0.04 : 1));
    yBot = Math.min(1, faceBot + 0.08);
  } else if (subTop !== undefined) {
    yTop = Math.max(0, subTop - 0.04);
    yBot = Math.min(1, yTop + 0.58);
  } else {
    yTop = 0.05;
    yBot = 0.7;
  }
  const minH = frameAspect / photoAspect;
  let h = Math.min(1, Math.max(yBot - yTop, minH));
  let w = h * (photoAspect / frameAspect);
  if (w > 3) {
    w = 3;
    h = Math.min(1, (3 * frameAspect) / photoAspect);
  }
  const y = Math.max(0, Math.min(1 - h, yTop));
  const extraX = Math.max(0, w - 1);
  let x = (1 - w) / 2;
  if (main.length && extraX > 0) {
    const leftRoom = Math.max(0, Math.min(...main.map((f) => f.x)) - 0.02);
    const rightRoom = Math.max(0, 1 - Math.max(...main.map((f) => f.x + f.w)) - 0.02);
    let addLeft = extraX / 2;
    let addRight = extraX / 2;
    if (addRight > rightRoom) {
      const shift = Math.min(addRight - rightRoom, Math.max(0, leftRoom - addLeft));
      addRight -= shift;
      addLeft += shift;
    } else if (addLeft > leftRoom) {
      const shift = Math.min(addLeft - leftRoom, Math.max(0, rightRoom - addRight));
      addLeft -= shift;
      addRight += shift;
    }
    x = Math.max(-1, Math.min(2 - w, -addLeft));
  }
  return { x, y, w, h };
}

/**
 * Crop of the horizontally mirrored image (3× wide) for a wide frame of `frameAspect` (h/w):
 * zooms in vertically to just the band (faces + `subTop` with margin) rather than the full photo
 * height, so the mirrored wings stay narrow and don't show duplicated faces (BRAILLE 409–412).
 * Shifts horizontally away from faces near the left/right edges so mirrored copies stay off-frame.
 */
export function mirrorCropH(photoAspect: number, frameAspect: number, faces?: Crop[], subTop?: number): Crop {
  const mirrorAspect = photoAspect / 3;
  const main = faces?.length ? mainFaces(faces) : [];
  let yTop: number;
  let yBot: number;
  if (main.length) {
    const faceTop = Math.min(...main.map((f) => f.y));
    const faceBot = Math.max(...main.map((f) => f.y + f.h));
    yTop = Math.max(0, Math.min(faceTop - 0.06, subTop !== undefined ? subTop - 0.04 : 1));
    yBot = Math.min(1, faceBot + 0.08);
  } else if (subTop !== undefined) {
    yTop = Math.max(0, subTop - 0.04);
    yBot = Math.min(1, yTop + 0.58);
  } else {
    yTop = 0.05;
    yBot = 0.7;
  }
  const minH = frameAspect / photoAspect;
  let h = Math.min(1, Math.max(yBot - yTop, minH));
  let w = h * (mirrorAspect / frameAspect);
  if (w > 1) {
    w = 1;
    h = Math.min(1, frameAspect / mirrorAspect);
  }
  const y = Math.max(0, Math.min(1 - h, yTop));
  const extra = Math.max(0, w - 1 / 3);
  let x = (1 - w) / 2;
  if (main.length && extra > 0) {
    const leftRoom = Math.max(0, Math.min(...main.map((f) => f.x)) - 0.02) / 3;
    const rightRoom = Math.max(0, 1 - Math.max(...main.map((f) => f.x + f.w)) - 0.02) / 3;
    let addLeft = extra / 2;
    let addRight = extra / 2;
    if (addRight > rightRoom) {
      const shift = Math.min(addRight - rightRoom, Math.max(0, leftRoom - addLeft));
      addRight -= shift;
      addLeft += shift;
    } else if (addLeft > leftRoom) {
      const shift = Math.min(addLeft - leftRoom, Math.max(0, rightRoom - addRight));
      addLeft -= shift;
      addRight += shift;
    }
    x = Math.max(0, Math.min(1 - w, 1 / 3 - addLeft));
  }
  return { x, y, w, h };
}

/** The faces a crop must show: like `coverCrop`, every face at least a quarter the size of the biggest. */
function mainFaces(faces: Crop[]): Crop[] {
  const biggest = Math.max(...faces.map((f) => f.w * f.h));
  return faces.filter((f) => f.w * f.h >= biggest * 0.25);
}

/** True when every main face is inside the crop (a little tolerance at the edges). */
export function facesFit(crop: Crop, faces: Crop[]): boolean {
  const t = 0.01;
  return mainFaces(faces).every(
    (f) => f.x >= crop.x - t && f.x + f.w <= crop.x + crop.w + t && f.y >= crop.y - t && f.y + f.h <= crop.y + crop.h + t,
  );
}

/**
 * Crop of the mirrored image for a frame of `frameAspect` (h/w): the full width (every member),
 * faces at `faceY` of the window, but kept so the whole original stays in view when the window
 * is tall enough, so the mirrored parts only fill the margins above and below.
 */
export function mirrorCrop(photoAspect: number, frameAspect: number, faces: Crop[], faceY = 0.4): Crop {
  const mirrorAspect = photoAspect * 3;
  const mf = mirroredFaces(faces);
  // Even three photos tall isn't enough (a very wide photo in a very tall frame): best cover crop.
  if (mirrorAspect <= frameAspect) return coverCrop(mirrorAspect, frameAspect, mf, { faceY });
  const h = frameAspect / mirrorAspect;
  const main = mainFaces(mf);
  const top = Math.min(...main.map((f) => f.y));
  const cy = (top + Math.max(...main.map((f) => f.y + f.h))) / 2;
  if (h < 1 / 3) {
    // Shorter than the original: stay inside it (aim for the faces).
    return { x: 0, y: Math.max(1 / 3, Math.min(2 / 3 - h, cy - h * faceY)), w: 1, h };
  }
  // Taller: the whole original stays in view. Above it, only as much mirror as there is empty space
  // over the heads (more would show the members upside down); the rest goes below, where a mirror
  // reads like a reflection on the floor (BRAILLE 413/429, 2026-11-19).
  const headroom = Math.max(0, top - 1 / 3 - (main[0]?.h ?? 0) * 0.6);
  const y = Math.max(2 / 3 - h, 1 / 3 - headroom);
  return { x: 0, y: Math.max(0, Math.min(1 / 3, y)), w: 1, h };
}

/** A crop of the mirrored image that stays inside its middle third, as the same crop of the original. */
export function inOriginal(crop: Crop): Crop | null {
  const e = 1e-9;
  if (crop.y < 1 / 3 - e || crop.y + crop.h > 2 / 3 + e) return null;
  return { x: crop.x, y: (crop.y - 1 / 3) * 3, w: crop.w, h: crop.h * 3 };
}

/**
 * True when a photo element's crop cuts off a main band face: the photo's shape and the frame's don't
 * allow every member (tall photos with people at different heights in the wide house band or lineup
 * strip). Such flyers are skipped when batches are generated (user, 2026-11-24: "skip that photo
 * there"). One face always fits (crops aim for it), so only group photos are checked.
 */
export function cropCutsFaces(el: { assetId: string; crop?: Crop }, assets: Record<string, Asset>): boolean {
  const a = assets[el.assetId];
  const original = a?.mirrorOf ? assets[a.mirrorOf] : a;
  if (!a || !original) return false;
  const faces = memberFaces(original.analysis?.faces, original);
  if (faces.length < 2) return false;
  const mapped = a.mirrorOf ? (a.mirrorAxis === 'h' ? mirroredFacesH(faces) : mirroredFaces(faces)) : faces;
  return !facesFit(el.crop ?? { x: 0, y: 0, w: 1, h: 1 }, mapped);
}
