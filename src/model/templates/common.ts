/**
 * Building blocks shared by all templates. A template is a pure function:
 * (show, photo, style, fonts, measure) → background + elements.
 */
import { makeImage, makeText } from '../doc';
import type { FontKind, FontRef, LayoutFonts } from '../fontPairs';
import { copyFor, type Copy, type Measure } from '../showLayout';
import type {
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
export function coverCrop(srcAspect: number, frameAspect: number, focusY = 0.35): Crop {
  if (srcAspect > frameAspect) {
    // Source is taller than the frame: keep the upper-middle part (faces).
    const h = frameAspect / srcAspect;
    return { x: 0, y: (1 - h) * focusY, w: 1, h };
  }
  const w = srcAspect / frameAspect;
  return { x: (1 - w) / 2, y: 0, w, h: 1 };
}

/** Image treatment from the style → element attributes. */
export function treatmentAttrs(style: Style): Partial<ImageElement> {
  switch (style.treatment) {
    case 'bw':
      return { grayscale: true, contrast: 18 };
    case 'duotone':
      return { duotone: style.duotone, contrast: 12 };
    default:
      return {};
  }
}

/** Photo element filling the box (px), cropped to cover. */
export function photoBox(ctx: BuildCtx, box: { x: number; y: number; w: number; h: number }, bind: Binding = 'mainPhoto'): ImageElement | null {
  const { photo, artboard: ab, style } = ctx;
  if (!photo) return null;
  const frameAspect = box.h / box.w;
  return makeImage(photo, {
    name: 'Main photo',
    bind,
    x: box.x / ab.width,
    y: box.y / ab.height,
    w: box.w / ab.width,
    aspect: frameAspect,
    crop: coverCrop(photo.aspect, frameAspect),
    ...treatmentAttrs(style),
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
      return text
        .split('\n')
        .reduce(
          (n, l) =>
            n + Math.max(1, Math.ceil(((measure(l, font.family, font.weight, false) + trackEm * l.length) * px) / width - 1e-6)),
          0,
        );
    },
    text(bind, role, name, value, font, px, yPx, extra = {}) {
      return makeText({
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
    },
  };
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
