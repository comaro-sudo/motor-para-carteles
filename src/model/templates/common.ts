/**
 * Building blocks shared by all templates. A template is a pure function:
 * (show, photo, style, fonts, measure) → background + elements.
 */
import { luminance } from '../color';
import { wrapCount } from '../wrap';
import { copyBoxes, cropCutsBand, cropNeedsMirror, facesFit, memberFaces, safeCropAtEdges, subjectSpanX, subjectTop, zoomedInCrop } from '../mirror';
import { DEFAULT_MIRROR_FACE_STYLE } from '../effects/mirrorFaces';
import { makeImage, makeText } from '../doc';
import { autoLevels, leveledLuma, regionLuma, treatedLuma } from '../photoMetrics';
import { knownFinish, seedOf } from '../effects/grit';
import type { FontKind, FontRef, LayoutFonts } from '../fontPairs';
import { copyFor, type Copy, type Measure } from '../showLayout';
import type {
  Act,
  Artboard,
  Asset,
  Binding,
  Crop,
  FlyerElement,
  ImageElement,
  LogoKey,
  Placement,
  ShowInfo,
  Style,
  TextElement,
  Treatment,
} from '../types';

export interface BuildCtx {
  artboard: Artboard;
  show: ShowInfo;
  assets: Record<string, Asset>;
  photo: Asset | undefined;
  style: Style;
  fonts: LayoutFonts;
  measure: Measure;
  locale?: string;
  rng: () => number;
}

export interface TemplateResult {
  background: string;
  elements: FlyerElement[];
}

export interface Template {
  id: string;
  name: string;
  description: string;
  fontKinds: FontKind[];
  placements: Placement[];
  /** Typical photo frame shape (h/w) on a 3:4 flyer; used to rank photos for this template. */
  photoAspect: number;
  /**
   * How much the user likes this layout, used to weight sampled batches ("generate more", "more like this").
   * Learned from their favourites (BRAILLE, 2026-11-16: poster 14, house 6, lineup 4, night 1, editorial 0 of 25).
   */
  preference: number;
  /** In the first batch (every photo × layout)? Default true; newer layouts come in sampled batches only. */
  inFirstBatch?: boolean;
  /** Whether this layout suits the show (e.g. needs an event name or several bands). Default: always. */
  applies?: (show: ShowInfo) => boolean;
  /** Treatments with relative weights. */
  treatments: Partial<Record<Treatment, number>>;
  build(ctx: BuildCtx): TemplateResult;
}

/** Deterministic PRNG (mulberry32). */
export function rngFrom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const pickOne = <T,>(rng: () => number, list: readonly T[]): T => list[Math.floor(rng() * list.length) % list.length];

export function pickWeighted<T extends string>(rng: () => number, weights: Partial<Record<T, number>>): T {
  const entries = Object.entries(weights) as [T, number][];
  const total = entries.reduce((s, [, w]) => s + w, 0);
  let r = rng() * total;
  for (const [k, w] of entries) {
    if ((r -= w) <= 0) return k;
  }
  return entries[entries.length - 1][0];
}

// --- Geometry ----------------------------------------------------------------------

export interface Frame {
  W: number;
  H: number;
  sx: number; // safe area left, px
  sy: number;
  sw: number;
  sh: number;
  gap: number;
}

export function frameOf(ab: Artboard): Frame {
  const sx = ab.bleed + ab.safe.left;
  const sy = ab.bleed + ab.safe.top;
  const sw = ab.width - 2 * ab.bleed - ab.safe.left - ab.safe.right;
  const sh = ab.height - 2 * ab.bleed - ab.safe.top - ab.safe.bottom;
  return { W: ab.width, H: ab.height, sx, sy, sw, sh, gap: sw * 0.02 };
}

/**
 * Crop that fills a frame of aspect `frameAspect` (h/w) from a source of
 * aspect `srcAspect`, keeping faces (upper part) in view.
 */
export function coverCrop(srcAspect: number, frameAspect: number, faces?: Crop[], opts: { zoom?: number; faceY?: number } = {}): Crop {
  // Size of the window (fractions of the source) that fills the frame; zoom > 1 = tighter (more room to move).
  const tall = srcAspect > frameAspect;
  const zoom = Math.max(1, opts.zoom ?? 1);
  const w = (tall ? 1 : srcAspect / frameAspect) / zoom;
  const h = (tall ? frameAspect / srcAspect : 1) / zoom;
  const faceY = opts.faceY ?? 0.4;
  const clamp = (v: number, max: number) => Math.max(0, Math.min(max, v));
  if (!faces?.length) {
    // No faces known: upper-middle (where faces usually are) for tall photos, centre for wide ones.
    return tall ? { x: (1 - w) / 2, y: (1 - h) * 0.35, w, h } : { x: (1 - w) / 2, y: (1 - h) / 2, w, h };
  }
  // Aim for the faces: every face at least a quarter the size of the biggest (ignores tiny background faces).
  const biggest = faces[0].w * faces[0].h;
  let group = faces.filter((f) => f.w * f.h >= biggest * 0.25);
  const span = (g: Crop[]) => ({
    x0: Math.min(...g.map((f) => f.x)),
    y0: Math.min(...g.map((f) => f.y)),
    x1: Math.max(...g.map((f) => f.x + f.w)),
    y1: Math.max(...g.map((f) => f.y + f.h)),
  });
  let b = span(group);
  // If the group doesn't fit the window, keep the biggest face.
  if (b.x1 - b.x0 > w * 0.95 || b.y1 - b.y0 > h * 0.9) {
    group = [faces[0]];
    b = span(group);
  }
  const cx = (b.x0 + b.x1) / 2;
  const cy = (b.y0 + b.y1) / 2;
  // Faces centred horizontally, at `faceY` of the window height (default a bit above the middle).
  return { x: clamp(cx - w / 2, 1 - w), y: clamp(cy - h * faceY, 1 - h), w, h };
}

/** Image treatment from the style → element attributes. */
export function treatmentAttrs(style: Style, photo?: Asset): Partial<ImageElement> {
  // Grit finish (seeded by the photo, so existing layouts and random draws don't change).
  const finish = knownFinish(style.finish) === 'grain' ? { finish: { kind: 'grain' as const, seed: seedOf(photo?.id ?? 'photo') } } : {};
  return { ...treatmentOnly(style, photo), ...finish };
}

function treatmentOnly(style: Style, photo?: Asset): Partial<ImageElement> {
  // B&W and duotone of a dark or flat photo: auto-levels first, so it doesn't turn near-black.
  const levels = autoLevels(photo?.analysis);
  switch (style.treatment) {
    case 'bw':
      // Levels already stretch to full range: less contrast on top, or highlights and shadows clip.
      return levels ? { grayscale: true, contrast: 8, levels } : { grayscale: true, contrast: 18 };
    case 'duotone':
      return levels ? { duotone: style.duotone, contrast: 6, levels } : { duotone: style.duotone, contrast: 12 };
    case 'neon':
      // The photo's own colours, pushed bright and saturated.
      return { saturation: 1.1, luminance: 0.08, contrast: 22 };
    default:
      return {};
  }
}

/**
 * Largest zoom in [1, `want`] whose cover crop still shows every member (user's zoom rule (c),
 * 2026-12-13). With `span` (the band's left/right edges in the subject mask), the crop must also keep
 * the whole band in from the sides, so a zoom never cuts a member whose face wasn't detected.
 */
export function fittingZoom(
  srcAspect: number,
  frameAspect: number,
  faces: Crop[],
  opts: { zoom?: number; faceY?: number },
  span?: { x0: number; x1: number },
  needFaces = true,
): number {
  const spanFits = (c: Crop) => !span || (c.x <= span.x0 + 0.02 && c.x + c.w >= span.x1 - 0.02);
  const fitsAt = (z: number) => {
    const c = coverCrop(srcAspect, frameAspect, faces, { ...opts, zoom: z });
    return (!needFaces || facesFit(c, faces)) && spanFits(c);
  };
  let lo = 1;
  let hi = Math.max(1, opts.zoom ?? 1);
  if (fitsAt(hi)) return hi;
  for (let k = 0; k < 30; k++) {
    const mid = (lo + hi) / 2;
    if (fitsAt(mid)) lo = mid;
    else hi = mid;
  }
  return lo;
}

/**
 * Photo element filling the box (px), cropped to cover. When the cover crop would cut a member off
 * (`cropCutsBand`), in order (docs/plans/mirror/mirror-guards-plan.md, user decisions 2026-12-13):
 * 1. a guarded virtual 3×3 mirror (`safeMirrorCrop3x3`): never shows a copy of a face, except in the
 *    floor reflection, where the copies are hidden (`mirrorFaces`, light VHS unless the style says otherwise);
 * 2. no safe mirror but the photo was zoomed: zoom in only as far as every member still fits;
 * 3. otherwise the cut crop stays, and generated batches skip that flyer (`cutsFaces`).
 */
export function photoBox(
  ctx: BuildCtx,
  box: { x: number; y: number; w: number; h: number },
  bind: Binding = 'mainPhoto',
  cropOpts: { zoom?: number; faceY?: number } = {},
): ImageElement | null {
  const { photo, artboard: ab, style } = ctx;
  if (!photo) return null;
  const frameAspect = box.h / box.w;
  const faces = memberFaces(photo.analysis?.faces, photo);
  const zoomed = (cropOpts.zoom ?? 1) > 1;
  // The band's sides in the subject mask: a zoom may not cut into them (user, 2026-12-13: "don't zoom
  // in that much", BRAILLE 395/396 lost the guitarist, whose face wasn't detected; 691).
  const span = zoomed ? subjectSpanX(photo) : undefined;
  let crop = coverCrop(photo.aspect, frameAspect, faces, cropOpts);
  let mirrorPad = false;
  let hidden: Crop[] = [];
  // Mirrored copies of the crowd / poster faces the user marked as "other" are hidden too
  // (band-faces-plan.md, user 2026-12-13: "the mirror also guards crowd faces").
  // So are faces cut by the photo's edge, which the detector misses (edge-faces-plan.md, BRAILLE 225), unless
  // the user marked this photo's faces: then theirs are the truth.
  const cut = photo.analysis?.facesManual ? [] : (photo.analysis?.edgeFaces ?? []);
  const hideFaces = [...faces, ...(photo.analysis?.otherFaces ?? []), ...cut];
  // The "zoomed in" version (user, 2026-12-13, BRAILLE 736/760): tight around the members.
  const tight = style.zoomIn ? zoomedInCrop(photo.aspect, frameAspect, faces, cropOpts.faceY) : undefined;
  if (tight) {
    crop = tight;
    mirrorPad = cropNeedsMirror(tight);
    if (mirrorPad) hidden = copyBoxes(tight, hideFaces, 'all');
  } else if (cropCutsBand(photo, frameAspect, crop)) {
    const safe = safeCropAtEdges(photo.aspect, frameAspect, faces, subjectTop(photo), photo.analysis?.edgeFaces);
    if (safe && cropNeedsMirror(safe)) {
      // Today's zoomed-out mirror look, kept first (user liked it, BRAILLE 738/762);
      // hides mirrored face copies on every side (docs/plans/mirror/hide-all-copies-plan.md).
      crop = safe;
      mirrorPad = true;
      hidden = copyBoxes(safe, hideFaces, 'all');
    } else if (zoomed) {
      // Keep as much of the zoom as fits (a "safe" crop inside the photo would drop it entirely).
      crop = coverCrop(photo.aspect, frameAspect, faces, { ...cropOpts, zoom: fittingZoom(photo.aspect, frameAspect, faces, cropOpts, span) });
    } else if (safe) {
      crop = safe;
    }
  } else if (span && !(crop.x <= span.x0 + 0.02 && crop.x + crop.w >= span.x1 - 0.02)) {
    crop = coverCrop(photo.aspect, frameAspect, faces, { ...cropOpts, zoom: fittingZoom(photo.aspect, frameAspect, faces, cropOpts, span) });
  }
  return makeImage(photo, {
    name: 'Main photo',
    bind,
    x: box.x / ab.width,
    y: box.y / ab.height,
    w: box.w / ab.width,
    aspect: frameAspect,
    crop,
    ...(mirrorPad ? { mirrorPad: true } : {}),
    ...(hidden.length ? { mirrorFaces: { boxes: hidden, style: style.mirrorFaces ?? DEFAULT_MIRROR_FACE_STYLE, seed: seedOf(photo.id) } } : {}),
    ...treatmentAttrs(style, photo),
  });
}

// --- Text ------------------------------------------------------------------------------------

export interface Writer {
  f: Frame;
  copy: Copy;
  /** Font px so the widest line spans targetW (tracking included), clamped. */
  fit(text: string, font: FontRef, trackEm: number, targetW: number, maxPx: number, minPx: number): number;
  /** Lines the text wraps into at `px` inside `width` (default: safe width). */
  lines(text: string, font: FontRef, px: number, trackEm?: number, width?: number): number;
  /** Width of the widest line at 1px (tracking included). */
  widest(text: string, font: FontRef, trackEm?: number): number;
  text(bind: Binding, role: TextElement['role'], name: string, value: string, font: FontRef, px: number, yPx: number, extra?: Partial<TextElement>): TextElement;
}

export function writer(ctx: BuildCtx): Writer {
  const f = frameOf(ctx.artboard);
  const { measure } = ctx;
  const widest = (text: string, font: FontRef, trackEm = 0) =>
    Math.max(...text.split('\n').map((l) => measure(l, font.family, font.weight, false) + trackEm * l.length));
  return {
    f,
    copy: copyFor(ctx.locale),
    widest,
    fit(text, font, trackEm, targetW, maxPx, minPx) {
      const w = widest(text, font, trackEm);
      const px = w > 0 ? targetW / w : maxPx;
      return Math.max(minPx, Math.min(maxPx, px));
    },
    lines(text, font, px, trackEm = 0, width = f.sw) {
      return wrapCount(text, (t) => measure(t, font.family, font.weight, false) + trackEm * t.length, px, width);
    },
    text(bind, role, name, value, font, px, yPx, extra = {}) {
      const el = makeText({
        name,
        bind,
        role,
        text: value,
        fontFamily: font.family,
        fontWeight: font.weight,
        fontSize: px / f.W,
        x: f.sx / f.W,
        y: yPx / f.H,
        w: f.sw / f.W,
        lineHeight: 1,
        fill: ctx.style.fg,
        align: ctx.style.align,
        ...extra,
      });
      return withSubtleOutline(el, px, extra.strokeWidth !== undefined);
    },
  };
}

/** Outline width for white text: ~2.5% of the letter size, at least ~1.2 px so small text gets one too. */
export const SUBTLE_OUTLINE_EM = 0.025;

/** White logo over a light photo (user 2026-11-21, "subtler"): outline = 0.5% of the logo height, 1–3 px, black at 40%. */
export const LOGO_OUTLINE_EM = 0.005;
export const LOGO_OUTLINE_MIN_PX = 1;
export const LOGO_OUTLINE_MAX_PX = 3;
export const LOGO_OUTLINE_OPACITY = 0.4;
/** A slice of the photo behind a logo brighter than this (after treatment and levels) counts as light. */
export const LIGHT_BEHIND = 0.6;

/**
 * Brightness (0–1, after the treatment and auto-levels) of the photo element `p` behind `rect`
 * (artboard px), in `n` vertical slices from left to right. Slices outside the photo are left out.
 */
export function behindSlices(ctx: BuildCtx, p: ImageElement, rect: { x: number; y: number; w: number; h: number }, n = 4): number[] {
  const shown = ctx.assets[p.assetId];
  if (!shown?.analysis) return [];
  const { width: W, height: H } = ctx.artboard;
  const fx = p.x * W;
  const fy = p.y * H;
  const fw = p.w * W;
  const fh = fw * p.aspect;
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const x0 = Math.max(fx, rect.x + (rect.w * i) / n);
    const x1 = Math.min(fx + fw, rect.x + (rect.w * (i + 1)) / n);
    const y0 = Math.max(fy, rect.y);
    const y1 = Math.min(fy + fh, rect.y + rect.h);
    if (x1 <= x0 || y1 <= y0) continue;
    const l = regionLuma(shown.analysis, p.crop, { x: (x0 - fx) / fw, y: (y0 - fy) / fh, w: (x1 - x0) / fw, h: (y1 - y0) / fh });
    if (l !== undefined) out.push(treatedLuma(leveledLuma(l, p.levels), ctx.style));
  }
  return out;
}

/** The subtle outline a white logo needs over the photo `p` (undefined: none). */
export function logoOutlineFor(ctx: BuildCtx, logo: ImageElement, p: ImageElement | null): ImageElement['outline'] {
  if (!p || !logo.tint || luminance(logo.tint.color) < 0.75) return undefined;
  const { width: W, height: H } = ctx.artboard;
  const w = logo.w * W;
  const h = w * logo.aspect;
  if (!behindSlices(ctx, p, { x: logo.x * W, y: logo.y * H, w, h }).some((l) => l > LIGHT_BEHIND)) return undefined;
  const px = Math.min(LOGO_OUTLINE_MAX_PX, Math.max(LOGO_OUTLINE_MIN_PX, h * LOGO_OUTLINE_EM));
  return { color: '#000000', width: px / w, opacity: LOGO_OUTLINE_OPACITY };
}
const SUBTLE_OUTLINE_MIN_PX = 1.2;
/** White outlines (on dark/coloured text) are even subtler (user, 2026-11-16): an eighth of the black one (made subtler again twice on 2026-11-17). */
export const SUBTLE_WHITE_OUTLINE_EM = 0.003;
const SUBTLE_WHITE_OUTLINE_MIN_PX = 0.3;

/**
 * Every text gets a very thin outline in the opposite tone, for separation from
 * busy photos (user requests 2026-11-16):
 * - white (or near-white) text → black outline
 * - black or any other colour → white outline
 * The outline is invisible on a background of its own tone, so it is safe everywhere.
 * Skipped when the template set its own outline.
 */
export function withSubtleOutline(el: TextElement, px: number, explicit: boolean): TextElement {
  if (explicit) return el;
  if (luminance(el.fill) >= 0.75) return { ...el, stroke: '#000000', strokeWidth: Math.max(SUBTLE_OUTLINE_EM, SUBTLE_OUTLINE_MIN_PX / px) };
  return { ...el, stroke: '#ffffff', strokeWidth: Math.max(SUBTLE_WHITE_OUTLINE_EM, SUBTLE_WHITE_OUTLINE_MIN_PX / px) };
}

/**
 * Logo strip along the bottom of the safe area. Returns the elements and the
 * y (px) where the strip starts, so the template can stack text above it.
 */
export function logoStrip(ctx: BuildCtx, bottomPx: number): { elements: FlyerElement[]; top: number } {
  const { f } = writer(ctx);
  const logos = ctx.show.logoIds.map((id) => ctx.assets[id]).filter(Boolean);
  if (!logos.length) return { elements: [], top: bottomPx };
  let rowH = f.sw * 0.07;
  const gap = f.gap * 1.5;
  const total = (h: number) => logos.reduce((s, a) => s + h / a.aspect, 0) + gap * (logos.length - 1);
  if (total(rowH) > f.sw) rowH *= (f.sw - gap * (logos.length - 1)) / (total(rowH) - gap * (logos.length - 1));
  let x = f.sx + (f.sw - total(rowH)) / 2;
  const top = bottomPx - rowH;
  const elements = logos.map((a, i) => {
    const w = rowH / a.aspect;
    const el = makeImage(a, { name: `Logo ${i + 1}`, bind: `logo:${i}`, x: x / f.W, y: top / f.H, w: w / f.W });
    x += w + gap;
    return el;
  });
  return { elements, top: top - f.gap };
}

// --- Band logo ------------------------------------------------------------------------------

/** The band logo asset, if this variant should use it. */
export function bandLogo(ctx: BuildCtx): Asset | undefined {
  const id = ctx.show.bandLogoId;
  return ctx.style.useLogo && id ? ctx.assets[id] : undefined;
}

const keyOf = (a: Asset): LogoKey =>
  a.analysis?.background === 'transparent' ? 'alpha' : a.analysis?.background === 'light' ? 'dark' : 'light';

/**
 * The band logo as the headline: trimmed to its content, recoloured to `color`,
 * fitted inside maxW × maxH and aligned in the safe area. Returns the element and its height (px).
 */
export function logoHeadline(
  ctx: BuildCtx,
  logo: Asset,
  y: number,
  maxW: number,
  maxH: number,
  color: string,
  align: 'left' | 'center' = 'center',
): { el: ImageElement; h: number } {
  const f = frameOf(ctx.artboard);
  const crop = logo.analysis?.content ?? { x: 0, y: 0, w: 1, h: 1 };
  const aspect = (crop.h * logo.height) / (crop.w * logo.width);
  let w = maxW;
  if (w * aspect > maxH) w = maxH / aspect;
  const x = align === 'left' ? f.sx : f.sx + (f.sw - w) / 2;
  const el = makeImage(logo, {
    name: 'Band logo',
    bind: 'headliner',
    role: 'headliner',
    x: x / f.W,
    y: y / f.H,
    w: w / f.W,
    aspect,
    crop,
    tint: { color, key: keyOf(logo) },
  });
  return { el, h: w * aspect };
}

// --- Stretched lines -------------------------------------------------------------------------

export const MIN_STRETCH = 0.5;
export const MAX_STRETCH = 2.0;

/**
 * Font size + horizontal stretch so `text` spans exactly `targetW` px:
 * keeps `px` when the stretch stays within [MIN, MAX]; otherwise shrinks the font.
 */
export function fitStretch(w: Writer, text: string, font: FontRef, px: number, targetW: number): { px: number; stretch: number } {
  const natural = w.widest(text, font) * px;
  if (natural <= 0) return { px, stretch: 1 };
  let stretch = targetW / natural;
  if (stretch < MIN_STRETCH) {
    px *= stretch / MIN_STRETCH;
    stretch = MIN_STRETCH;
  }
  return { px, stretch: Math.min(MAX_STRETCH, stretch) * 0.99 };
}

/** Splits a name into two lines of similar length at a space. */
export function balanceLines(text: string): string {
  const words = text.split(/\s+/);
  if (words.length < 2) return text;
  let best = text;
  let bestDiff = Infinity;
  for (let i = 1; i < words.length; i++) {
    const a = words.slice(0, i).join(' ');
    const b = words.slice(i).join(' ');
    const d = Math.abs(a.length - b.length);
    if (d < bestDiff) {
      bestDiff = d;
      best = `${a}\n${b}`;
    }
  }
  return best;
}

// --- Support acts with their city -------------------------------------------------------------

/** City size relative to the band name (from the user's own BRAILLE edit, "Imperio (monclova)"). */
export const ORIGIN_SCALE = 0.48;

const originText = (a: Act) => (a.origin.trim() ? `(${a.origin.trim().toLowerCase()})` : '');

/**
 * Support acts stacked one per line. Each act is its band name in `font` plus,
 * when it has one, its city in the light note font at ~half size, on the same
 * baseline, the pair centred together. Font size fits the widest pair into
 * `targetW`, clamped to [minPx, maxPx].
 */
export function actLines(
  ctx: BuildCtx,
  w: Writer,
  acts: Act[],
  font: FontRef,
  y: number,
  o: { targetW: number; maxPx: number; minPx: number; align: 'left' | 'center'; fill: string; shadow?: boolean; lineHeight?: number },
): { elements: TextElement[]; height: number; px: number } {
  const { f } = w;
  const note = ctx.fonts.note ?? ctx.fonts.meta;
  const list = acts.filter((a) => a.name.trim());
  if (!list.length) return { elements: [], height: 0, px: 0 };
  const m = (t: string, fr: FontRef) => ctx.measure(t, fr.family, fr.weight, false);
  // Width of each pair at 1px: name + gap + city at ORIGIN_SCALE.
  const unit = list.map((a) => {
    const o2 = originText(a);
    return m(a.name.trim(), font) + (o2 ? 0.25 + m(o2, note) * ORIGIN_SCALE * 1.3 : 0); // ×1.3: room for the minimum size
  });
  const px = Math.max(o.minPx, Math.min(o.maxPx, o.targetW / Math.max(...unit)));
  const lh = o.lineHeight ?? 1.02;
  const elements: TextElement[] = [];
  list.forEach((a, i) => {
    const name = a.name.trim();
    const city = originText(a);
    const nameW = m(name, font) * px;
    // Half size, but never below a readable minimum (small layouts would make it microscopic).
    const opx = Math.min(px * 0.8, Math.max(px * ORIGIN_SCALE, f.sw * 0.021));
    const cityW = city ? m(city, note) * opx : 0;
    const gap = city ? px * 0.25 : 0;
    const total = nameW + gap + cityW;
    const x0 = o.align === 'center' ? f.sx + (f.sw - total) / 2 : f.sx;
    const ly = y + i * px * lh;
    const common = { align: 'left' as const, shadow: o.shadow, fill: o.fill };
    elements.push(w.text(`support:${i}`, 'support', `Support ${i + 1}`, name, font, px, ly, { ...common, x: x0 / f.W, w: (nameW * 1.04) / f.W }));
    if (city) {
      // Same baseline: shift the smaller text down by the difference in cap height (~0.75 em).
      elements.push(
        w.text(`origin:${i}`, 'meta', `Support ${i + 1} city`, city, note, opx, ly + (px - opx) * 0.75, { ...common, x: (x0 + nameW + gap) / f.W, w: (cityW * 1.1) / f.W }),
      );
    }
  });
  return { elements, height: list.length * px * lh, px };
}

/**
 * A lineup on one flowing line (wrapping between acts): "LABEL PUNKIS • DEPENDIENTES • IMPERIO (monclova)".
 * Each act's name is its own text (`support:N`, with the separator in front), and its city follows in
 * the light note font at ORIGIN_SCALE on the same baseline (`origin:N`): one text box can't mix sizes,
 * and joined lineups used to print the cities as big as the names (user, 2026-11-27). Lines break only
 * between acts. The size is the largest that keeps the lineup within `maxLines`, clamped to minPx–maxPx.
 */
export function actsFlow(
  ctx: BuildCtx,
  w: Writer,
  acts: Act[],
  font: FontRef,
  y: number,
  o: {
    label?: string;
    labelFont?: FontRef;
    sep: string;
    upper?: boolean;
    maxW: number;
    maxPx: number;
    minPx: number;
    maxLines: number;
    align: 'left' | 'center';
    fill?: string;
    labelFill?: string;
    shadow?: boolean;
    letterSpacing?: number;
    lineHeight?: number;
  },
): { elements: TextElement[]; height: number; px: number; lines: number } {
  const { f } = w;
  const note = ctx.fonts.note ?? ctx.fonts.meta;
  const ls = o.letterSpacing ?? 0;
  const list = acts.map((a, i) => ({ a, i })).filter(({ a }) => a.name.trim());
  if (!list.length) return { elements: [], height: 0, px: 0, lines: 0 };
  const m = (t: string, fr: FontRef, px: number) => (ctx.measure(t, fr.family, fr.weight, false) + ls * t.length) * px;
  // Cities are drawn without tracking, so they are measured without it too.
  const mc = (t: string, px: number) => ctx.measure(t, note.family, note.weight, false) * px;
  /** Space after the label: a word space. */
  const labelGap = (px: number) => px * 0.33;
  const labelFont = o.labelFont ?? font;
  const sep = o.sep;
  const cityPx = (px: number) => Math.min(px * 0.8, Math.max(px * ORIGIN_SCALE, f.sw * 0.018));
  type Piece = { kind: 'label' | 'name' | 'city'; text: string; w: number; i: number };
  /** Lines of pieces at `px`: the label first, then acts (name + city kept together). */
  const layout = (px: number): Piece[][] => {
    const opx = cityPx(px);
    const gap = px * 0.22;
    const lines: Piece[][] = [];
    let line: Piece[] = [];
    let used = 0;
    if (o.label) {
      const t = o.label;
      line.push({ kind: 'label', text: t, w: m(t, labelFont, px), i: -1 });
      used = line[0].w + labelGap(px);
    }
    for (const [k, { a, i }] of list.entries()) {
      const name = o.upper ? a.name.trim().toUpperCase() : a.name.trim();
      const city = originText(a);
      const lead = k > 0 ? sep : '';
      const cityW = city ? gap + mc(city, opx) : 0;
      const withLead = m(lead + name, font, px) + cityW;
      if (line.length && used + withLead > o.maxW) {
        lines.push(line);
        line = [];
        used = 0;
      }
      const text = line.length ? lead + name : name; // no separator at the start of a line
      const nw = m(text, font, px);
      line.push({ kind: 'name', text, w: nw, i });
      if (city) line.push({ kind: 'city', text: city, w: mc(city, opx), i });
      used += nw + cityW;
    }
    if (line.length) lines.push(line);
    return lines;
  };
  let px = o.maxPx;
  let lines = layout(px);
  while (px > o.minPx && lines.length > o.maxLines) {
    px = Math.max(o.minPx, px * 0.95);
    lines = layout(px);
  }
  const opx = cityPx(px);
  const gap = px * 0.22;
  const lh = o.lineHeight ?? 1.15;
  const elements: TextElement[] = [];
  const common = { align: 'left' as const, shadow: o.shadow, letterSpacing: ls };
  lines.forEach((pieces, r) => {
    const before = (p: Piece, k: number) => (p.kind === 'city' ? gap : p.kind === 'name' && pieces[k - 1]?.kind === 'label' ? labelGap(px) : 0);
    const total = pieces.reduce((s, p, k) => s + p.w + before(p, k), 0);
    let x = o.align === 'center' ? f.sx + (f.sw - total) / 2 : f.sx;
    const ly = y + r * px * lh;
    pieces.forEach((p, k) => {
      x += before(p, k);
      const width = { x: x / f.W, w: (p.w * 1.04 + 2) / f.W };
      if (p.kind === 'label') elements.push(w.text('supportLabel', 'meta', 'Support label', p.text, labelFont, px, ly, { ...common, ...width, ...(o.labelFill ? { fill: o.labelFill } : o.fill ? { fill: o.fill } : {}) }));
      else if (p.kind === 'name') elements.push(w.text(`support:${p.i}`, 'support', `Support ${p.i + 1}`, p.text, font, px, ly, { ...common, ...width, ...(o.fill ? { fill: o.fill } : {}) }));
      // Same baseline as the name: the smaller text moves down by the difference in cap height.
      else elements.push(w.text(`origin:${p.i}`, 'meta', `Support ${p.i + 1} city`, p.text, note, opx, ly + (px - opx) * 0.75, { ...common, letterSpacing: 0, ...width, ...(o.fill ? { fill: o.fill } : {}) }));
      x += p.w;
    });
  });
  return { elements, height: lines.length * px * lh, px, lines: lines.length };
}
