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
import { faceFeatures, getMemberModel, memberProbability } from './memberModel';
import { getIdentityState, identityGuess } from './faceIds';
import { extraHeads, freeHeadCount, headsEnabled, MEMBER_SCORE } from './heads';
import { crowdFaces, crowdLimits, withoutCrowd } from './instruments';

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
  const members = memberFacesOnly(faces, a);
  // The photo's own faces: add the members whose face wasn't found but whose head the pose model did
  // (model/heads.ts; empty while the head switch is off).
  if (!a || faces !== a.analysis?.faces) return members;
  const heads = extraHeads(a);
  return heads.length ? [...members, ...heads] : members;
}

function memberFacesOnly(faces: Crop[] | undefined, a?: Asset): Crop[] {
  if (!faces || !faces.length) return [];
  // Faces the user picked (Faces dialog / Mark faces) are exactly the members: no guessing.
  if (a?.analysis?.facesManual) return faces;
  // Crowd photos: faces much smaller than the people holding the instruments aren't members (model/instruments.ts).
  if (a && faces === a.analysis?.faces) faces = withoutCrowd(faces, a, freeHeadCount(a));
  const guessed = guessMembers(faces, a);
  // The same people the user marked in the show's other photos (face fingerprints), once the user has
  // kept 5 such pre-marked guesses (face-learning-plan.md §2.1, Q3): a match follows the user's choice.
  const ids = getIdentityState();
  if (a && ids.auto && ids.people.length && a.analysis?.faceIds?.length) {
    const out = faces.filter((f) => identityGuess(a, f, ids.people)?.member ?? guessed.includes(f));
    if (out.length) return out;
  }
  return guessed;
}

/** The engine's own guess (no user input on this photo): the learned model if it's in use, else the rules. */
function guessMembers(faces: Crop[], a?: Asset): Crop[] {
  // A guess learned from the user's own picks, once it beats the rules below (face-learning-plan.md §2.2).
  const learned = getMemberModel();
  if (learned?.active && faces.length > 1) {
    const picked = faces.filter((f) => memberProbability(learned, faceFeatures(f, faces, a?.analysis?.subject)) >= 0.5);
    if (picked.length) return picked;
  }
  if (faces.length === 1) return faces;
  if (a?.analysis?.subject) {
    const s = a.analysis.subject;
    const inSubject = faces.filter((f) => (subjectIn(s, f) ?? 1) >= 0.2);
    if (inSubject.length > 0) {
      const cy = (f: Crop) => f.y + f.h / 2;
      // When the mask holds fewer than half of the faces it missed the band (dark photo), not the
      // other way round: then a face of similar size is a member wherever it is (user, 2026-12-13:
      // BRAILLE punkis 4 (2) has 5 members, the mask held 1 face, the one on top was cut off in 639/642/652).
      // Half is enough, and from 40 % of the size up: dependientes' drummer, behind the guitarist the mask did
      // hold, is 46 % of his size and was cut out of the posters (2026-12-18). Wall posters are smaller still.
      const maskMissed = inSubject.length * 2 <= faces.length;
      const groupMate = (f: Crop) =>
        inSubject.some((m) => {
          const ratio = (f.w * f.h) / (m.w * m.h);
          return ratio >= (maskMissed ? 0.4 : 0.5) && ratio <= 2 && (maskMissed || Math.abs(cy(f) - cy(m)) <= 1.5 * Math.max(f.h, m.h));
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

// --- Mirror guards (docs/plans/mirror/mirror-guards-plan.md, hide-all-copies-plan.md) ---------------------
// Used by `photoBox` (templates/common.ts) with `hideCopies: 'all'`; `mirrorCrop3x3` above is the old, unguarded crop.

/** Space kept around a face's mirrored copy: hair above the face box, a little on the other sides. */
const COPY_HAIR = 0.6;
const COPY_EDGE = 0.02;
const EPS = 1e-9;
/** Cap per side when hiding sideways face copies (docs/plans/mirror/hide-all-copies-plan.md §3.4). */
export const MAX_SIDE_MIRROR = 0.35;

/** A face box grown by the hair margin (above) and the edge margin (sides, chin). */
function paddedFace(f: Crop): Crop {
  const top = f.h * COPY_HAIR;
  return { x: f.x - COPY_EDGE, y: f.y - top, w: f.w + 2 * COPY_EDGE, h: f.h + top + COPY_EDGE };
}

/**
 * Where the mirrored copies of `faces` sit in the virtual 3×3 grid (original-photo coordinates;
 * flips across x = 0 / x = 1 and y = 0 / y = 1, plus the four corner tiles), margins included.
 */
export function mirrorCopies(faces: Crop[]): Crop[] {
  return tiledCopies(faces).map((c) => c.box);
}

/** The mirrored copies with the tile they sit in (tx, ty ∈ −1…1; (0, 1) is the floor reflection below). */
function tiledCopies(faces: Crop[]): { box: Crop; tx: number; ty: number }[] {
  const out: { box: Crop; tx: number; ty: number }[] = [];
  const flip = (a: number, len: number, t: -1 | 0 | 1) => (t === 0 ? a : t < 0 ? -(a + len) : 2 - (a + len));
  for (const face of faces) {
    const f = paddedFace(face);
    for (const tx of [-1, 0, 1] as const)
      for (const ty of [-1, 0, 1] as const) {
        if (tx === 0 && ty === 0) continue;
        out.push({ box: { x: flip(f.x, f.w, tx), y: flip(f.y, f.h, ty), w: f.w, h: f.h }, tx, ty });
      }
  }
  return out;
}

const overlaps = (c: Crop, crop: Crop) =>
  c.x < crop.x + crop.w - EPS && c.x + c.w > crop.x + EPS && c.y < crop.y + crop.h - EPS && c.y + c.h > crop.y + EPS;

/**
 * True when the crop would show (part of) a mirrored copy of any face. With `allowFloor`, copies in
 * the floor reflection straight below the photo don't count (they get blurred: `floorBlurBoxes`).
 */
export function mirrorShowsCopies(crop: Crop, faces: Crop[], allowFloor = false): boolean {
  return tiledCopies(faces).some((c) => !(allowFloor && c.tx === 0 && c.ty === 1) && overlaps(c.box, crop));
}

/**
 * Mirrored face copies that `crop` shows: the areas to hide (photo coordinates, hair margin
 * included). `scope === 'floor'` returns only copies in the floor reflection below; `scope === 'all'`
 * returns copies in every tile outside the centre (docs/plans/mirror/hide-all-copies-plan.md).
 */
export function copyBoxes(crop: Crop, faces: Crop[], scope: 'floor' | 'all' = 'floor'): Crop[] {
  // Each box is clipped to its own mirrored tile: with the hair margin, the copy of a face touching the
  // photo's edge would reach back across the seam and hide the real face (user, 2026-12-14: BRAILLE 017
  // "wrong face blurred", also 018–020, 227/228, 231/232: faces at the very top of the photo).
  const clip = (b: Crop, tx: number, ty: number): Crop | undefined => {
    const x0 = Math.max(b.x, tx);
    const y0 = Math.max(b.y, ty);
    const x1 = Math.min(b.x + b.w, tx + 1);
    const y1 = Math.min(b.y + b.h, ty + 1);
    return x1 - x0 > EPS && y1 - y0 > EPS ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : undefined;
  };
  return tiledCopies(faces)
    .filter((c) => scope === 'all' || (c.tx === 0 && c.ty === 1))
    .flatMap((c) => {
      const b = clip(c.box, c.tx, c.ty);
      return b && overlaps(b, crop) ? [b] : [];
    });
}

/**
 * Face copies in the floor reflection that the crop shows: the areas to blur (photo coordinates,
 * hair margin included). User, 2026-12-13: "blur faces of bottom mirrors".
 */
export function floorBlurBoxes(crop: Crop, faces: Crop[]): Crop[] {
  return copyBoxes(crop, faces, 'floor');
}

/** True when the crop stays inside the 3×3 grid ([−1, 2]²); beyond it the renderer smears edge pixels. */
export function mirrorCoordSafe(crop: Crop): boolean {
  const e = 1e-6;
  return crop.x >= -1 - e && crop.y >= -1 - e && crop.x + crop.w <= 2 + e && crop.y + crop.h <= 2 + e;
}

/**
 * Like `mirrorCrop3x3`, but never shows a copy of a face and never leaves the 3×3 grid. Returns
 * `undefined` when no such crop shows every member; the caller then keeps the normal cover crop,
 * which batches skip as "cuts a member" (user, 2026-12-13: "skip that photo for that layout").
 *
 * - Tall frame: the overhang goes above the photo up to the space over the heads, then below up to
 *   where the reflected faces would start (the old code had no limit below).
 * - Wide frame: same zoom and shifting as `mirrorCrop3x3`, but no mirroring past the face-free sides.
 * - `blurFloor`: the floor reflection may go past the reflected faces (down to the grid's edge);
 *   those face copies are then blurred (`floorBlurBoxes`). Copies above or at the sides still refuse.
 * - `noMirror`: sides where the photo must simply end, because the edge cuts a face there (`cutSides`).
 */
export function safeMirrorCrop3x3(
  photoAspect: number,
  frameAspect: number,
  faces: Crop[] = [],
  subTop?: number,
  opts: { blurFloor?: boolean; hideCopies?: 'none' | 'floor' | 'all'; noMirror?: CutSides } = {},
): Crop | undefined {
  const no = opts.noMirror ?? {};
  const hide: 'none' | 'floor' | 'all' = opts.hideCopies ?? (opts.blurFloor ? 'floor' : 'none');
  let crop: Crop;
  if (frameAspect >= photoAspect) {
    const h = frameAspect / photoAspect;
    const need = h - 1;
    let cleanTop: number;
    let botRoom: number;
    if (faces.length) {
      cleanTop = Math.max(0, Math.min(...faces.map((f) => f.y - f.h * COPY_HAIR)));
      botRoom = hide !== 'none' ? 1 : Math.max(0, 1 - Math.max(...faces.map((f) => f.y + f.h)) - COPY_EDGE);
    } else {
      cleanTop = subTop ?? 0.25;
      botRoom = 1;
    }
    cleanTop = Math.min(1, cleanTop);
    botRoom = Math.min(1, botRoom);
    if (no.top) cleanTop = 0;
    if (no.bottom) botRoom = 0;
    const topRoom = no.top ? 0 : hide === 'all' && faces.length ? 1 : cleanTop;
    if (need > topRoom + botRoom + EPS) return undefined;
    // Prefer clean face-free headroom first; only extend above the heads past `cleanTop` if the
    // full floor reflection below still isn't enough (e.g. very wide photo in 9:16).
    const above = need <= cleanTop + botRoom + EPS ? Math.min(cleanTop, need) : Math.min(topRoom, need - botRoom);
    crop = { x: 0, y: -above, w: 1, h };
  } else {
    let yTop: number;
    let yBot: number;
    if (faces.length) {
      const faceTop = Math.min(...faces.map((f) => f.y));
      const faceBot = Math.max(...faces.map((f) => f.y + f.h));
      yTop = Math.max(0, Math.min(faceTop - 0.06, subTop !== undefined ? subTop - 0.04 : 1));
      yBot = Math.min(1, faceBot + 0.08);
    } else if (subTop !== undefined) {
      // No detected faces, only the band's outline: start just above its top, at the strip's own
      // height, with no zoom-out. Without faces nothing can guard the mirror, and a wide mirror
      // fills the strip with doubled bodies (user, 2026-12-13: BRAILLE 171–174, 291–294, 433–436, 631–634).
      yTop = Math.max(0, subTop - 0.04);
      yBot = yTop;
    } else {
      yTop = 0.05;
      yBot = 0.7;
    }
    let h = Math.min(1, Math.max(yBot - yTop, frameAspect / photoAspect));
    let w = h * (photoAspect / frameAspect);
    if (no.left || no.right) {
      // All the extra width comes from the side(s) still allowed; a little less height when that's too much
      // (the check at the end still needs every face whole).
      const most = 1 + (no.left && no.right ? 0 : MAX_SIDE_MIRROR);
      if (w > most) {
        w = most;
        h = w * (frameAspect / photoAspect);
      }
    }
    const y = Math.max(0, Math.min(1 - h, yTop));
    const extraX = w - 1;
    if (extraX <= EPS) {
      // Fits inside the photo's width: centre on the faces (no mirror needed).
      const cx = faces.length
        ? (Math.min(...faces.map((f) => f.x)) + Math.max(...faces.map((f) => f.x + f.w))) / 2
        : 0.5;
      crop = { x: Math.max(0, Math.min(1 - w, cx - w / 2)), y, w, h };
    } else {
      let addLeft = no.left ? 0 : no.right ? extraX : extraX / 2;
      let addRight = extraX - addLeft;
      if (faces.length && !no.left && !no.right) {
        const cleanL = Math.max(0, Math.min(...faces.map((f) => f.x)) - COPY_EDGE);
        const cleanR = Math.max(0, 1 - Math.max(...faces.map((f) => f.x + f.w)) - COPY_EDGE);
        if (extraX <= cleanL + cleanR + EPS) {
          // Fits completely inside the face-free sides: shift away from the closer face.
          if (addRight > cleanR) {
            addLeft += addRight - cleanR;
            addRight = cleanR;
          } else if (addLeft > cleanL) {
            addRight += addLeft - cleanL;
            addLeft = cleanL;
          }
        } else if (hide === 'all') {
          // Allow sideways mirroring up to MAX_SIDE_MIRROR per side (or more if face-free);
          // face copies in the side wings will be hidden via `copyBoxes(crop, faces, 'all')`.
          const maxL = Math.max(cleanL, MAX_SIDE_MIRROR);
          const maxR = Math.max(cleanR, MAX_SIDE_MIRROR);
          if (extraX > maxL + maxR + EPS) return undefined;
          if (addRight > maxR) {
            addLeft += addRight - maxR;
            addRight = maxR;
          } else if (addLeft > maxL) {
            addRight += addLeft - maxL;
            addLeft = maxL;
          }
        } else {
          return undefined;
        }
      }
      crop = { x: -addLeft, y, w, h };
    }
  }
  if (!mirrorCoordSafe(crop)) return undefined;
  if (faces.length && !facesFit(crop, faces)) return undefined;
  if (faces.length && hide !== 'all' && mirrorShowsCopies(crop, faces, hide === 'floor')) return undefined;
  return crop;
}

/** Sides of a photo that must not be mirrored. */
export interface CutSides {
  left?: boolean;
  right?: boolean;
  top?: boolean;
  bottom?: boolean;
}

/**
 * The sides where the photo's edge cuts a face (`analysis.edgeFaces`). Mirroring there joins half a face to its
 * reflection into a symmetrical "alien" one, and blurring the copy doesn't help (user, 2026-12-18: BRAILLE 225,
 * punkis 2: "don't mirror on that side").
 */
export function cutSides(edgeFaces: Crop[] | undefined): CutSides {
  const any = (t: (f: Crop) => boolean) => !!edgeFaces?.some(t);
  return { left: any((f) => f.x < 0.005), right: any((f) => f.x + f.w > 0.995), top: any((f) => f.y < 0.005), bottom: any((f) => f.y + f.h > 0.995) };
}

/**
 * The guarded mirror (every copy hidden), then again without mirroring the sides where the photo's edge cuts a
 * face the crop shows. A cut face outside the crop doesn't matter (a passer-by in the corner above a lineup
 * strip, BRAILLE 217/218, 2026-12-18).
 */
export function safeCropAtEdges(photoAspect: number, frameAspect: number, faces: Crop[], subTop: number | undefined, edgeFaces: Crop[] | undefined): Crop | undefined {
  const crop = safeMirrorCrop3x3(photoAspect, frameAspect, faces, subTop, { hideCopies: 'all' });
  if (!crop || !cropNeedsMirror(crop)) return crop;
  const shown = (edgeFaces ?? []).filter((f) => f.x < crop.x + crop.w && f.x + f.w > crop.x && f.y < crop.y + crop.h && f.y + f.h > crop.y);
  return shown.length ? safeMirrorCrop3x3(photoAspect, frameAspect, faces, subTop, { hideCopies: 'all', noMirror: cutSides(shown) }) : crop;
}

/** Top and bottom (0–1) of the band in the subject mask (rows with a cell ≥ 0.45), or undefined. */
export function subjectExtentY(a: Asset | undefined): { y0: number; y1: number } | undefined {
  const s = a?.analysis?.subject;
  if (!s || s.length !== SUBJECT_W * SUBJECT_H) return undefined;
  let y0 = -1;
  let y1 = -1;
  for (let gy = 0; gy < SUBJECT_H; gy++) {
    let rowMax = 0;
    for (let gx = 0; gx < SUBJECT_W; gx++) rowMax = Math.max(rowMax, s[gy * SUBJECT_W + gx]);
    if (rowMax >= 0.45) {
      if (y0 < 0) y0 = gy;
      y1 = gy;
    }
  }
  return y0 < 0 ? undefined : { y0: y0 / SUBJECT_H, y1: (y1 + 1) / SUBJECT_H };
}

/**
 * Why the engine isn't sure which faces of this photo are the band (a short sentence for the "check faces"
 * tag; band-faces-plan.md §3.3, user 2026-12-14: "yes tag"), or undefined. Photos the user checked are trusted.
 */
export function facesUnsure(a: Asset): string | undefined {
  const an = a.analysis;
  if (!an || a.mirrorOf || an.facesManual) return undefined;
  const all = an.faces ?? [];
  // The crowd rule (players + people their size; model/instruments.ts) already told the band from the
  // crowd: those faces are settled, the rest is judged as usual.
  const crowd = crowdFaces(a, freeHeadCount(a));
  const faces = crowd.length ? all.filter((f) => !crowd.includes(f)) : all;
  if (faces.length > 6) return `${faces.length} faces found: a crowd?`;
  const members = memberFaces(an.faces, a);
  const dropped = faces.filter((f) => !members.includes(f)).length;
  if (dropped > 0) return `${dropped} face${dropped === 1 ? ' was' : 's were'} taken for a poster or the crowd`;
  if (faces.length >= 2) {
    const areas = faces.map((f) => f.w * f.h);
    if (Math.max(...areas) > 4 * Math.min(...areas)) return 'faces of very different sizes';
  }
  if (an.subject && members.length && bandFacelessShare(a, members) >= 0.5) return 'most of the band has no face found';
  if (an.subject && !members.length) {
    // The pose model looked and found nobody: gear or a stage, no one to mark.
    if (headsEnabled() && an.heads && !an.heads.some((h) => h.score >= MEMBER_SCORE)) return undefined;
    const ext = subjectExtentY(a);
    if (ext && ext.y1 - ext.y0 > 0.3) return 'no face was found on the band';
  }
  return undefined;
}

/**
 * Should the first batch hold this dropped flyer back and ask the user to check the photo's faces (band-faces-
 * plan.md §3.3b)? Not for photos whose faces the user set (trusted), and not for faceless lineup strips of a
 * photo the engine is sure about: the pose model found the members' heads, or nobody at all, so marking faces
 * wouldn't bring that strip back (user, 2026-12-22: "drop the faceless lineup strips").
 */
export function holdBackFor(reason: string, a: Asset | undefined): boolean {
  if (!a || a.analysis?.facesManual) return false;
  if (reason === FACELESS_STRIP && !facesUnsure(a)) return false;
  return true;
}

/**
 * `facelessShare` for the band: the crowd (faces and heads the crowd rule sets aside) is people already
 * accounted for, not members whose face wasn't found; and the outline over a found instrument (cymbals, a
 * drum kit) is gear, not a member. IMPERIO crowd's outline is a cymbal and a speaker at the left edge, over
 * a small crowd head.
 */
export function bandFacelessShare(a: Asset, members: Crop[]): number {
  const free = freeHeadCount(a);
  const lim = crowdLimits(a, free);
  const crowd = lim ? [...crowdFaces(a, free), ...(a.analysis?.heads ?? []).filter((h) => h.box.w < lim.head).map((h) => h.box)] : [];
  return facelessShare(a, crowd.length ? [...members, ...crowd] : members, a.analysis?.instruments?.map((i) => i.box));
}

/**
 * Share (0–1) of the band's outline (subject mask cells ≥ 0.45, weighted) in columns with no member
 * face over them (± about a face width): bodies whose face wasn't found. 0 without a mask. Cells whose
 * centre is inside a `skip` box (instruments) don't count.
 */
export function facelessShare(a: Asset, faces: Crop[], skip?: Crop[]): number {
  const s = a.analysis?.subject;
  if (!s || s.length !== SUBJECT_W * SUBJECT_H) return 0;
  let total = 0;
  let orphan = 0;
  for (let gy = 0; gy < SUBJECT_H; gy++)
    for (let gx = 0; gx < SUBJECT_W; gx++) {
      const v = s[gy * SUBJECT_W + gx];
      if (v < 0.45) continue;
      const cx = (gx + 0.5) / SUBJECT_W;
      if (skip?.length) {
        const cy = (gy + 0.5) / SUBJECT_H;
        if (skip.some((b) => cx >= b.x && cx <= b.x + b.w && cy >= b.y && cy <= b.y + b.h)) continue;
      }
      total += v;
      if (!faces.some((f) => cx >= f.x - f.w && cx <= f.x + 2 * f.w)) orphan += v;
    }
  return total ? orphan / total : 0;
}

/**
 * Soft-face switch (face-detection-plan.md §2.5; on by default since the user OK'd the preview,
 * 2026-12-15). On, a poster's text avoids `softFaces` and posters are no longer dropped just because
 * most of the band has no face found (only when no layout clears the soft faces either).
 */
let softFacesOn = true;
export function setSoftFaces(on: boolean): void {
  softFacesOn = on;
}
export function softFacesEnabled(): boolean {
  return softFacesOn;
}

/**
 * "Soft faces" (face-detection-plan.md §2.5; user, 2026-12-14: "don't drop those that easily"): a head
 * box over each part of the band outline that has no member face over it (members looking down, hair
 * over a face, dim faces). Same columns as `facelessShare`; each run of faceless columns is split into
 * people about 1.6 face widths wide, and each gets a box of about one face from the top of the outline
 * there. Photo fractions. Empty without a mask or a member face (no size to go by), and for photos whose
 * faces the user picked (they said who the members are).
 */
export function softFaces(a: Asset, members: Crop[]): Crop[] {
  const s = a.analysis?.subject;
  if (!s || s.length !== SUBJECT_W * SUBJECT_H || !members.length || a.analysis?.facesManual) return [];
  const med = (v: number[]) => [...v].sort((p, q) => p - q)[Math.floor(v.length / 2)];
  const fw = med(members.map((f) => f.w));
  const fh = med(members.map((f) => f.h));
  const lowest = Math.max(...members.map((f) => f.y + f.h));
  const on = (gx: number, gy: number) => s[gy * SUBJECT_W + gx] >= 0.45;
  // Faceless band columns: at least two outline cells, no member face over them (± about a face width).
  const orphan: boolean[] = [];
  for (let gx = 0; gx < SUBJECT_W; gx++) {
    let cells = 0;
    for (let gy = 0; gy < SUBJECT_H; gy++) if (on(gx, gy)) cells++;
    const cx = (gx + 0.5) / SUBJECT_W;
    orphan.push(cells >= 2 && !members.some((f) => cx >= f.x - f.w && cx <= f.x + 2 * f.w));
  }
  const out: Crop[] = [];
  for (let gx = 0; gx < SUBJECT_W; ) {
    if (!orphan[gx]) {
      gx++;
      continue;
    }
    let end = gx;
    while (end + 1 < SUBJECT_W && orphan[end + 1]) end++;
    const x0 = gx / SUBJECT_W;
    const x1 = (end + 1) / SUBJECT_W;
    gx = end + 1;
    if (x1 - x0 < Math.min(0.6 * fw, 1.5 / SUBJECT_W)) continue; // a sliver: an arm, a guitar neck
    const k = Math.max(1, Math.round((x1 - x0) / (1.6 * fw)));
    for (let i = 0; i < k; i++) {
      const c0 = x0 + ((x1 - x0) * i) / k;
      const c1 = x0 + ((x1 - x0) * (i + 1)) / k;
      let top = -1;
      for (let gy = 0; gy < SUBJECT_H && top < 0; gy++)
        for (let cx = Math.floor(c0 * SUBJECT_W); cx < Math.ceil(c1 * SUBJECT_W) && cx < SUBJECT_W; cx++)
          if (on(cx, gy)) {
            top = gy;
            break;
          }
      if (top < 0) continue;
      const y = top / SUBJECT_H;
      // Outline that starts well below every face is an amp or a guitar body, not a head.
      if (y > lowest + 2 * fh) continue;
      const w = Math.min(c1 - c0, 1.3 * fw);
      const h = 1.4 * fh;
      const x = (c0 + c1) / 2 - w / 2;
      out.push({ x: Math.max(0, x), y, w: Math.min(w, 1 - Math.max(0, x)), h: Math.min(h, 1 - y) });
    }
  }
  return out;
}

/**
 * Soft faces a poster's text avoids: only for photos whose posters would otherwise be dropped (2+ member
 * faces, most of the band outline faceless, the `posterHidesUnseenMembers` case). Elsewhere a guitar or a
 * drum kit in the outline would move text for nothing (BRAILLE preview 2026-12-14: 007, 023, 130…).
 */
export function posterSoftFaces(a: Asset): Crop[] {
  if (!softFacesOn || a.analysis?.facesManual) return [];
  const members = memberFaces(a.analysis?.faces, a);
  if (members.length < 2 || facelessShare(a, members) < 0.5) return [];
  return softFaces(a, members);
}

/**
 * The "zoomed in" version of a poster (user, 2026-12-13: "an additional more zoomed in version of 736
 * and 760, doesn't replace those"): the tightest window around every member (plus about a face width
 * of shoulder room each side) in the frame's shape. When that needs more height than the photo has, the
 * rest comes from the mirror above the heads (only into empty space) and the floor reflection below
 * (face copies hidden, `floorBlurBoxes`). Undefined when it wouldn't be tighter, or no safe crop exists.
 */
export function zoomedInCrop(photoAspect: number, frameAspect: number, faces: Crop[], faceY = 0.4): Crop | undefined {
  const main = mainFaces(faces);
  if (main.length < 2) return undefined;
  const m = Math.max(...main.map((f) => f.w));
  const fx0 = Math.min(...main.map((f) => f.x));
  const fx1 = Math.max(...main.map((f) => f.x + f.w));
  const w = Math.min(1, fx1 - fx0 + 2 * m);
  if (w >= 0.98) return undefined;
  const x = Math.max(0, Math.min(1 - w, (fx0 + fx1) / 2 - w / 2));
  const h = (w * frameAspect) / photoAspect;
  let y: number;
  if (h <= 1) {
    const cy = main.reduce((s, f) => s + f.y + f.h / 2, 0) / main.length;
    y = Math.max(0, Math.min(1 - h, cy - h * faceY));
  } else {
    const topRoom = Math.max(0, Math.min(...main.map((f) => f.y - f.h * COPY_HAIR)));
    y = -Math.min(topRoom, h - 1);
  }
  const crop = { x, y, w, h };
  if (!mirrorCoordSafe(crop) || mirrorShowsCopies(crop, faces, true) || !facesFit(crop, faces)) return undefined;
  return crop;
}

/**
 * One trigger for both frame directions (plan 2.4, used by `photoBox`): the crop cuts a member face
 * (any frame shape — a photo almost as tall as the frame used to slip through, BRAILLE dependientes 2
 * at zoom 1.3), or, in a frame clearly wider than the photo (8% tolerance), the top of the band in the
 * subject mask (a head the face detector missed).
 */
export function cropCutsBand(a: Asset, frameAspect: number, crop: Crop): boolean {
  const faces = memberFaces(a.analysis?.faces, a);
  if (faces.length > 0 && !facesFit(crop, faces)) return true;
  if (frameAspect < a.aspect * 0.92) {
    const top = subjectTop(a);
    if (top !== undefined && crop.y > top + 0.05) return true;
  }
  return false;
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

/**
 * The faces a crop must show: every face at least 15% the size of the biggest (tinier ones are
 * background people). Was 25% until 2026-12-13: a member standing further back (BRAILLE 732831580,
 * 20% of the front member's face) didn't count, so house and lineup flyers cut them off (029–044).
 */
const MAIN_FACE_SHARE = 0.15;
function mainFaces(faces: Crop[]): Crop[] {
  const biggest = Math.max(...faces.map((f) => f.w * f.h));
  return faces.filter((f) => f.w * f.h >= biggest * MAIN_FACE_SHARE);
}

/**
 * Left and right edges (0–1) of the band in the subject mask (columns where some cell is ≥ 0.45),
 * or undefined without a mask. Used to keep a poster zoom from cutting a member whose face the
 * detector missed (BRAILLE dependientes: the guitarist, hair over the face; user, 2026-12-13).
 */
export function subjectSpanX(a: Asset | undefined): { x0: number; x1: number } | undefined {
  const s = a?.analysis?.subject;
  if (!s || s.length !== SUBJECT_W * SUBJECT_H) return undefined;
  let x0 = -1;
  let x1 = -1;
  for (let gx = 0; gx < SUBJECT_W; gx++) {
    let colMax = 0;
    for (let gy = 0; gy < SUBJECT_H; gy++) colMax = Math.max(colMax, s[gy * SUBJECT_W + gx]);
    if (colMax >= 0.45) {
      if (x0 < 0) x0 = gx;
      x1 = gx;
    }
  }
  return x0 < 0 ? undefined : { x0: x0 / SUBJECT_W, x1: (x1 + 1) / SUBJECT_W };
}

/** A face wider than this share of the photo is a close-up portrait. */
const CLOSE_UP_W = 0.35;
/**
 * Extra room a close-up needs below its detected box: with the eyes hidden (beanie, hair) the detector's
 * box ends above the nose and mouth (user, 2026-12-13, BRAILLE punkis 4 (4) house 689: "no nose or mouth").
 */
const CLOSE_UP_CHIN = 0.45;

/** True when every main face is inside the crop (a little tolerance at the edges). */
export function facesFit(crop: Crop, faces: Crop[]): boolean {
  const t = 0.01;
  return mainFaces(faces).every((f) => {
    const bottom = f.y + f.h * (f.w >= CLOSE_UP_W ? 1 + CLOSE_UP_CHIN : 1);
    return f.x >= crop.x - t && f.x + f.w <= crop.x + crop.w + t && f.y >= crop.y - t && bottom <= crop.y + crop.h + t;
  });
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
  return !!cropCutReason(el, assets);
}

/**
 * Why a photo element's crop would lose a band member (a short sentence for the user), or undefined.
 * Photos whose faces the user set (`facesManual`) skip the guessing rules (no face found, faceless band):
 * their faces are the members, only a real cut counts (band-faces-plan.md §3.3b).
 */
/** `cropCutReason` for a narrow strip of a photo with no face found (only heads, or nobody). */
export const FACELESS_STRIP = 'no face was found, and this narrow strip can show only part of the band';

export function cropCutReason(el: { assetId: string; crop?: Crop }, assets: Record<string, Asset>): string | undefined {
  const a = assets[el.assetId];
  const original = a?.mirrorOf ? assets[a.mirrorOf] : a;
  if (!a || !original) return undefined;
  const faces = memberFaces(original.analysis?.faces, original);
  const manual = !!original.analysis?.facesManual;
  const crop = el.crop ?? { x: 0, y: 0, w: 1, h: 1 };
  // No face found but a band outline: in a narrow strip (less than 60% of the photo's height) the
  // engine can't tell where the people are, and the strip shows lights or one of three members
  // (user, 2026-12-13: BRAILLE 429 "not showing any face", 629 "only one face of 3"). Skip it.
  // Members found only as pose-model heads count as "no face found" here: their strips show hair or a back
  // (user, 2026-12-22: "drop the faceless lineup strips").
  const detected = manual ? faces : (original.analysis?.faces ?? []);
  if (!detected.length && !a.mirrorOf) {
    if (manual) return undefined;
    const ext = subjectExtentY(original);
    const span = subjectSpanX(original);
    // Only when the outline is taller than the strip shows AND spread over more than half the width
    // (several people, or a stage/lights the mask took for the band). One lone figure is fine: the
    // strip starts at the top of its outline, its head.
    return !!ext && !!span && crop.h < 0.6 && ext.y1 - ext.y0 > crop.h + 0.1 && span.x1 - span.x0 > 0.5
      ? FACELESS_STRIP
      : undefined;
  }
  // 2+ faces found, but most of the band outline has no face over it: more members than faces
  // (BRAILLE punkis 3: 2 of 5 found, 56% faceless). A narrow strip would cut the unseen ones
  // (user, 2026-12-13: 603 "cropping out a member's face"). Skip it there.
  if (!manual && faces.length >= 2 && crop.h < 0.6 && bandFacelessShare(original, faces) >= 0.5)
    return 'most of the band has no face found, and this narrow strip could cut members off';
  // A close-up's single face still has to be whole (with room for the mouth, `facesFit`).
  if (faces.length === 1 && faces[0].w >= CLOSE_UP_W)
    return facesFit(crop, faces) ? undefined : 'this close-up would lose the nose or mouth';
  if (faces.length < (manual ? 1 : 2)) return undefined;
  const mapped = a.mirrorOf ? (a.mirrorAxis === 'h' ? mirroredFacesH(faces) : mirroredFaces(faces)) : faces;
  return facesFit(crop, mapped) ? undefined : 'a band member would be cut off in this layout';
}
