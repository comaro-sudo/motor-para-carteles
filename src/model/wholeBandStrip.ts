/**
 * Set-times strip without doubled people (docs/plans/mirror/set-times-doubles-plan.md), used by
 * templates/settimes.ts.
 *
 * A tall photo in the wide strip on top of a set-times image gets mirrored sides to keep every member in. Hiding
 * the copies' faces isn't enough there: the bodies still read as extra people.
 */
import type { Crop } from './types';

/** True when `crop` shows a member's copy in the mirror at the left or right. */
export function showsSideDoubles(crop: Crop, faces: Crop[]): boolean {
  const eps = 1e-6;
  return faces.some(
    (f) =>
      f.y < crop.y + crop.h && f.y + f.h > crop.y &&
      // The copies sit at −(x + w) … −x and 2 − (x + w) … 2 − x.
      (-f.x > crop.x + eps || 2 - (f.x + f.w) < crop.x + crop.w - eps),
  );
}

/**
 * The widest part of the strip the photo can fill with every member in and no mirror: `width` is a share of the
 * strip's width, `crop` the photo's full width and only the height the band needs. `stripAspect` is the strip's
 * height / width. Undefined without faces.
 */
export function wholeBandStrip(photoAspect: number, stripAspect: number, faces: Crop[], subTop?: number): { width: number; crop: Crop } | undefined {
  if (!faces.length) return undefined;
  const faceTop = Math.min(...faces.map((f) => f.y));
  const faceBot = Math.max(...faces.map((f) => f.y + f.h));
  // Same margins as the guarded mirror's strip (`safeMirrorCrop3x3`).
  const top = Math.max(0, Math.min(faceTop - 0.06, subTop !== undefined ? subTop - 0.04 : 1));
  const need = Math.min(1, faceBot + 0.08) - top;
  const width = Math.min(1, stripAspect / (need * photoAspect));
  const h = Math.min(1, stripAspect / (width * photoAspect));
  if (stripAspect / (width * photoAspect) > 1 + 1e-9) return undefined; // flatter than the strip: no side mirror there
  return { width, crop: { x: 0, y: Math.max(0, Math.min(1 - h, top)), w: 1, h } };
}
