/**
 * Element → Konva attributes. Shared by the interactive editor (ElementNode)
 * and the offscreen renderer (render.ts) so both draw exactly the same thing.
 */
import Konva from 'konva';
import { hexToRgb } from '../model/color';
import { folds, grain, GRAIN_CELL, GRAIN_STRENGTH, paper } from '../model/effects/grit';
import type { Artboard, Crop, ImageElement, TextElement } from '../model/types';
import { cropNeedsMirror } from '../model/mirror';
import { mirrorFaces } from '../model/effects/mirrorFaces';
import { SOFT_FILL_W, softFill } from '../model/effects/softFill';
import { arcPath, labelBox, starburst } from '../model/label';
import { cutoutAlpha, type MaskPixels } from '../model/effects/cutout';
import { TAPE_COLOR, TAPE_OPACITY, tapeStrips } from '../model/tape';
import { measureText } from '../lib/measure';
import { runWasmCutoutAlpha, runWasmFolds, runWasmGrain, runWasmPaper } from '../lib/imagingWasm';

/**
 * Text outlines thinner than this (px at full size) are left out of software renders: the GPU all but hides them,
 * the CPU draws them as a visible pale edge (a 0.4 px white outline on coloured titles, 2026-12-18).
 */
const HAIRLINE = 0.75;

export function textAttrs(el: TextElement, ab: Artboard): Konva.TextConfig {
  const fontPx = el.fontSize * ab.width;
  const stretch = el.stretch && el.stretch > 0 ? el.stretch : 1;
  return {
    id: el.id,
    x: el.x * ab.width,
    y: el.y * ab.height,
    rotation: el.rotation,
    opacity: el.opacity,
    visible: el.visible,
    // Konva wraps at `width` in local units; the stretch scales glyphs horizontally.
    width: (el.w * ab.width) / stretch,
    scaleX: stretch,
    text: el.text,
    fontSize: fontPx,
    fontFamily: el.fontFamily,
    fontStyle: `${el.italic ? 'italic ' : ''}${el.fontWeight}`,
    fill: el.fill,
    align: el.align,
    lineHeight: el.lineHeight,
    letterSpacing: el.letterSpacing * fontPx,
    stroke: el.strokeWidth * fontPx > (softwareCanvases ? HAIRLINE : 0) ? el.stroke : undefined,
    strokeWidth: el.strokeWidth * fontPx,
    fillAfterStrokeEnabled: true,
    shadowEnabled: !!el.shadow,
    shadowColor: '#000000',
    shadowOpacity: 0.7,
    shadowBlur: fontPx * 0.25,
    shadowOffset: { x: 0, y: fontPx * 0.04 },
  };
}

/** The shape behind a labelled text (box, pill, starburst), positioned and rotated with the text. */
export function labelAttrs(el: TextElement, ab: Artboard): Konva.ShapeConfig | null {
  if (!el.label) return null;
  const box = labelBox(el, ab.width, ab.height, measureText);
  const shape = el.label.shape;
  const pts = shape === 'starburst' ? starburst(box) : null;
  const r = el.label.fullWidth ? 0 : shape === 'pill' ? box.h / 2 : shape === 'box' ? Math.min(box.h, box.w) * 0.06 : 0;
  return {
    id: `${el.id}-label`,
    x: el.x * ab.width,
    y: el.y * ab.height,
    rotation: el.rotation,
    opacity: el.opacity,
    visible: el.visible,
    listening: false,
    fill: el.label.fill,
    sceneFunc: (ctx, node) => {
      ctx.beginPath();
      if (pts) {
        ctx.moveTo(pts[0], pts[1]);
        for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]);
        ctx.closePath();
      } else {
        const { x, y, w, h } = box;
        ctx.moveTo(x + r, y);
        ctx.arcTo(x + w, y, x + w, y + h, r);
        ctx.arcTo(x + w, y + h, x, y + h, r);
        ctx.arcTo(x, y + h, x, y, r);
        ctx.arcTo(x, y, x + w, y, r);
        ctx.closePath();
      }
      ctx.fillStrokeShape(node);
    },
  };
}

/** Masking-tape strips over a photo's corners, positioned and rotated with the photo. */
export function tapeAttrs(el: ImageElement, ab: Artboard): Konva.ShapeConfig | null {
  const strips = tapeStrips(el, ab.width);
  if (!strips.length) return null;
  return {
    id: `${el.id}-tape`,
    x: el.x * ab.width,
    y: el.y * ab.height,
    rotation: el.rotation,
    opacity: el.opacity * TAPE_OPACITY,
    visible: el.visible,
    listening: false,
    fill: TAPE_COLOR,
    shadowColor: '#000000',
    shadowBlur: ab.width * 0.004,
    shadowOpacity: 0.22,
    shadowOffset: { x: 0, y: ab.width * 0.0015 },
    sceneFunc: (ctx, node) => {
      ctx.beginPath();
      for (const s of strips) {
        ctx.moveTo(s[0], s[1]);
        for (let i = 2; i < s.length; i += 2) ctx.lineTo(s[i], s[i + 1]);
        ctx.closePath();
      }
      ctx.fillStrokeShape(node);
    },
  };
}

/** Konva TextPath attributes for text on an arc (same font settings as textAttrs). */
export function textPathAttrs(el: TextElement, ab: Artboard): Konva.TextPathConfig {
  const base = textAttrs(el, ab);
  const width = el.w * ab.width;
  return {
    ...(base as Konva.TextPathConfig),
    data: arcPath(width, el.fontSize * ab.width, el.arc ?? 0),
    align: el.align === 'left' ? 'left' : el.align === 'right' ? 'right' : 'center',
    width: undefined,
    scaleX: 1,
  };
}

const maskCache = new WeakMap<HTMLImageElement, MaskPixels>();
export function maskPixels(img: HTMLImageElement | null | undefined): MaskPixels | undefined {
  if (!img || !img.naturalWidth) return undefined;
  const known = maskCache.get(img);
  if (known) return known;
  const c = document.createElement('canvas');
  c.width = img.naturalWidth;
  c.height = img.naturalHeight;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(img, 0, 0);
  const rgba = g.getImageData(0, 0, c.width, c.height).data;
  const data = new Uint8Array(c.width * c.height);
  for (let i = 0; i < data.length; i++) data[i] = rgba[i * 4];
  const m = { data, width: c.width, height: c.height };
  maskCache.set(img, m);
  return m;
}

/**
 * Background removal: the cut-out mask (whole photo, low-res) becomes the alpha of the photo's
 * cropped frame. Bilinear upsampling, then a smoothstep that sharpens the soft u2netp edge.
 */
export function Cutout(this: Konva.Node, imageData: ImageData) {
  const m = this.getAttr('cutoutMask') as MaskPixels | undefined;
  if (!m) return;
  const crop = this.getAttr('cutoutCrop') ?? { x: 0, y: 0, w: 1, h: 1 };
  if (!runWasmCutoutAlpha(imageData, m, crop)) cutoutAlpha(imageData, m, crop);
}

const mirror3x3Cache = new WeakMap<HTMLImageElement, Map<string, HTMLCanvasElement>>();

/**
 * Software (CPU) canvases for offscreen renders (rust-ui-port-plan.md U1 option B): the page's default canvases
 * may be drawn by the GPU, a render worker's by the CPU, and photo resampling then differs by a few levels.
 * With `willReadFrequently` both use the same CPU rasteriser. `draw.ts` turns this on around a render.
 */
/** Mirrored-crop canvases made so far (memory report, memory-plan.md §2). */
export const mirrorCacheStats = { made: 0, mb: 0 };

let softwareCanvases = false;
/** The mirrored crops of the current software render: freed with its other canvases, so they aren't cached. */
let softwareMade: HTMLCanvasElement[] = [];
export function setSoftwareCanvases(on: boolean, made: HTMLCanvasElement[] = []): void {
  softwareCanvases = on;
  softwareMade = made;
}
/** Makes a canvas's 2D context CPU-backed (any canvas-like object with `getContext`). */
export function softwareCanvas<T>(c: T): T {
  const cc = c as unknown as { getContext: (type: string, opts?: object) => unknown };
  const orig = cc.getContext.bind(cc);
  cc.getContext = (type: string, opts?: object) => orig(type, { ...(opts ?? {}), willReadFrequently: true });
  return c;
}

/**
 * Renders a virtual 3×3 seamless mirrored crop onto a cached canvas at native target resolution
 * (docs/plans/mirror/mirror-3x3-plan.md). Tiles outside [0, 1]×[0, 1] are flipped seamlessly across the
 * 0/1 seams and subtly darkened away from the joins (`0 → 0.5` alpha).
 */
export function renderMirrored3x3Canvas(img: HTMLImageElement, crop: Crop, dstW: number, dstH: number, faces?: ImageElement['mirrorFaces']): HTMLCanvasElement {
  const cw = Math.max(1, Math.round(dstW));
  const ch = Math.max(1, Math.round(dstH));
  const key = `${cw}x${ch}:${crop.x.toFixed(4)},${crop.y.toFixed(4)},${crop.w.toFixed(4)},${crop.h.toFixed(4)}` + (faces ? `:${faces.style}:${faces.seed}:${faces.boxes.length}` : '') + (softwareCanvases ? ':sw' : '');
  let map = mirror3x3Cache.get(img);
  if (!map) {
    map = new Map();
    mirror3x3Cache.set(img, map);
  }
  const hit = softwareCanvases ? undefined : map.get(key);
  if (hit) return hit;

  const c = softwareCanvases ? softwareCanvas(document.createElement('canvas')) : document.createElement('canvas');
  c.width = cw;
  c.height = ch;
  mirrorCacheStats.made++;
  mirrorCacheStats.mb += (cw * ch * 4) / 2 ** 20;
  const g = c.getContext('2d')!;
  const tw = cw / crop.w;
  const th = ch / crop.h;

  for (let ty = -1; ty <= 1; ty++) {
    if (ty + 1 <= crop.y || ty >= crop.y + crop.h) continue;
    for (let tx = -1; tx <= 1; tx++) {
      if (tx + 1 <= crop.x || tx >= crop.x + crop.w) continue;
      const dx = ((tx - crop.x) / crop.w) * cw;
      const dy = ((ty - crop.y) / crop.h) * ch;
      const flipX = tx !== 0;
      const flipY = ty !== 0;
      g.save();
      g.translate(dx + (flipX ? tw : 0), dy + (flipY ? th : 0));
      g.scale(flipX ? -1 : 1, flipY ? -1 : 1);
      g.drawImage(img, 0, 0, tw, th);
      g.restore();
    }
  }

  // Subtle darkening away from the [0, 1]×[0, 1] seams (0 → 0.5 alpha across one tile width/height).
  const px = (u: number) => ((u - crop.x) / crop.w) * cw;
  const py = (v: number) => ((v - crop.y) / crop.h) * ch;
  if (crop.y < 0) {
    const y0 = py(0);
    const grad = g.createLinearGradient(0, y0, 0, py(-1));
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(1, 'rgba(0,0,0,0.5)');
    g.fillStyle = grad;
    g.fillRect(0, 0, cw, Math.min(ch, y0));
  }
  if (crop.y + crop.h > 1) {
    const y1 = py(1);
    const grad = g.createLinearGradient(0, y1, 0, py(2));
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(1, 'rgba(0,0,0,0.5)');
    g.fillStyle = grad;
    g.fillRect(0, Math.max(0, y1), cw, ch - Math.max(0, y1));
  }
  if (crop.x < 0) {
    const x0 = px(0);
    const grad = g.createLinearGradient(x0, 0, px(-1), 0);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(1, 'rgba(0,0,0,0.5)');
    g.fillStyle = grad;
    g.fillRect(0, 0, Math.min(cw, x0), ch);
  }
  if (crop.x + crop.w > 1) {
    const x1 = px(1);
    const grad = g.createLinearGradient(x1, 0, px(2), 0);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(1, 'rgba(0,0,0,0.5)');
    g.fillStyle = grad;
    g.fillRect(Math.max(0, x1), 0, cw - Math.max(0, x1), ch);
  }

  // Upside-down face copies in the floor reflection: hidden (light VHS / medium VHS / soft blur).
  if (faces?.boxes.length) {
    const data = g.getImageData(0, 0, cw, ch);
    mirrorFaces(data, crop, faces.boxes, faces.style, faces.seed);
    g.putImageData(data, 0, 0);
  }

  if (map.size >= 8) map.clear();
  if (softwareCanvases) softwareMade.push(c);
  else map.set(key, c);
  return c;
}

/** The blurred background copy of a photo's crop, small (Konva stretches it to the frame); cached like the mirrored crops. */
function renderSoftFill(img: HTMLImageElement, crop: Crop, aspect: number): HTMLCanvasElement {
  const cw = SOFT_FILL_W;
  const ch = Math.max(1, Math.round(cw * aspect));
  const key = `soft:${ch}:${crop.x.toFixed(4)},${crop.y.toFixed(4)},${crop.w.toFixed(4)},${crop.h.toFixed(4)}`;
  let map = mirror3x3Cache.get(img);
  if (!map) mirror3x3Cache.set(img, (map = new Map()));
  const hit = softwareCanvases ? undefined : map.get(key);
  if (hit) return hit;
  const c = softwareCanvas(document.createElement('canvas'));
  c.width = cw;
  c.height = ch;
  const g = c.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, crop.x * img.naturalWidth, crop.y * img.naturalHeight, crop.w * img.naturalWidth, crop.h * img.naturalHeight, 0, 0, cw, ch);
  const data = g.getImageData(0, 0, cw, ch);
  softFill(data);
  g.putImageData(data, 0, 0);
  if (map.size >= 8) map.clear();
  if (softwareCanvases) softwareMade.push(c);
  else map.set(key, c);
  return c;
}

export function imageAttrs(el: ImageElement, ab: Artboard, img: HTMLImageElement | null, mask?: HTMLImageElement | null): Konva.ImageConfig {
  const w = el.w * ab.width;
  const h = w * el.aspect;
  const nw = img?.naturalWidth || 0;
  const nh = img?.naturalHeight || 0;
  const useMirror3x3 = !!(el.mirrorPad && el.crop && img && nw && nh && cropNeedsMirror(el.crop));
  const soft = !!(el.softFill && img && nw && nh);
  const drawnImage: CanvasImageSource | undefined = soft
    ? renderSoftFill(img!, el.crop ?? { x: 0, y: 0, w: 1, h: 1 }, el.aspect)
    : useMirror3x3
    ? renderMirrored3x3Canvas(img!, el.crop!, w, h, el.mirrorFaces)
    : (img ?? undefined);
  const crop =
    !soft && !useMirror3x3 && el.crop && nw && nh
      ? { x: el.crop.x * nw, y: el.crop.y * nh, width: el.crop.w * nw, height: el.crop.h * nh }
      : undefined;
  return {
    id: el.id,
    x: el.x * ab.width,
    y: el.y * ab.height,
    rotation: el.rotation,
    opacity: el.opacity,
    visible: el.visible,
    image: drawnImage,
    width: w,
    height: h,
    crop,
    filters: imageFilters(el),
    contrast: el.contrast ?? 0,
    duotoneDark: el.duotone?.[0],
    duotoneLight: el.duotone?.[1],
    saturation: el.saturation ?? 0,
    luminance: el.luminance ?? 0,
    levelsBlack: el.levels?.black,
    levelsWhite: el.levels?.white,
    levelsGamma: el.levels?.gamma,
    cutoutMask: el.cutout ? maskPixels(mask) : undefined,
    cutoutCrop: el.crop,
    tintColor: el.tint?.color,
    tintKey: el.tint?.key,
    outlineColor: el.outline?.color,
    outlineWidth: el.outline ? el.outline.width * w : 0,
    outlineOpacity: el.outline?.opacity ?? 0,
    outlinePad: outlinePad(el, ab),
    finishKind: el.finish?.kind,
    finishSeed: el.finish?.seed ?? 0,
  };
}

/** Extra room (px) around a cached image so its outline isn't cut off at the box edge. */
export const outlinePad = (el: ImageElement, ab: Artboard) => (el.outline ? Math.ceil(el.outline.width * el.w * ab.width) + 2 : 0);

export const isFiltered = (el: ImageElement) => !!el.cutout || !!el.finish || !!el.outline || !!el.levels || !!el.grayscale || !!el.contrast || !!el.duotone || !!el.tint || !!el.saturation || !!el.luminance;

/** Maps each pixel's luminance onto a gradient between two colours (attrs duotoneDark/Light). */
export function Duotone(this: Konva.Node, imageData: ImageData) {
  const dark = hexToRgb(this.getAttr('duotoneDark') ?? '#000000');
  const light = hexToRgb(this.getAttr('duotoneLight') ?? '#ffffff');
  const d = imageData.data;
  for (let i = 0; i < d.length; i += 4) {
    const t = (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 255;
    d[i] = dark.r + (light.r - dark.r) * t;
    d[i + 1] = dark.g + (light.g - dark.g) * t;
    d[i + 2] = dark.b + (light.b - dark.b) * t;
  }
}

/** Auto-levels: black/white points stretched to the full range, then gamma (attrs levelsBlack/White/Gamma). */
export function Levels(this: Konva.Node, imageData: ImageData) {
  const black = this.getAttr('levelsBlack') ?? 0;
  const white = this.getAttr('levelsWhite') ?? 1;
  const gamma = this.getAttr('levelsGamma') ?? 1;
  const lut = new Uint8ClampedArray(256);
  for (let i = 0; i < 256; i++) lut[i] = 255 * Math.min(1, Math.max(0, (i / 255 - black) / (white - black))) ** gamma;
  const d = imageData.data;
  for (let i = 0; i < d.length; i += 4) {
    d[i] = lut[d[i]];
    d[i + 1] = lut[d[i + 1]];
    d[i + 2] = lut[d[i + 2]];
  }
}

/** Logo recolour: shape from alpha / luminance, filled with one colour (attrs tintColor, tintKey). */
export function Tint(this: Konva.Node, imageData: ImageData) {
  const c = hexToRgb(this.getAttr('tintColor') ?? '#ffffff');
  const key = this.getAttr('tintKey') ?? 'alpha';
  const d = imageData.data;
  for (let i = 0; i < d.length; i += 4) {
    const l = (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 255;
    const a = key === 'light' ? l : key === 'dark' ? 1 - l : 1;
    // Stretch the key so near-background pixels drop out cleanly.
    const shaped = key === 'alpha' ? 1 : Math.max(0, Math.min(1, (a - 0.12) / 0.7));
    d[i + 3] = d[i + 3] * shaped;
    d[i] = c.r;
    d[i + 1] = c.g;
    d[i + 2] = c.b;
  }
}

/**
 * Outline around the (tinted) shape: alpha grown by the outline width, softened by 1 px, drawn in
 * the outline colour UNDER the shape (attrs outlineColor/Width/Opacity/Pad; width in node px).
 * Needs the node cached with `offset: outlinePad` so the outline has room at the box edges.
 */
export function Outline(this: Konva.Node, imageData: ImageData) {
  const widthPx = this.getAttr('outlineWidth') ?? 0;
  const opacity = this.getAttr('outlineOpacity') ?? 0;
  if (!widthPx || !opacity) return;
  const c = hexToRgb(this.getAttr('outlineColor') ?? '#000000');
  const pad = this.getAttr('outlinePad') ?? 0;
  const { width: W, height: H, data: d } = imageData;
  // Cache pixels per node px (the cache canvas is (width + 2·pad) × pixelRatio wide).
  const scale = W / (this.width() + 2 * pad);
  const r = Math.max(1, Math.round(widthPx * scale));
  const a = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) a[i] = d[i * 4 + 3] / 255;
  // Separable max (square dilation), then a 3×3 box blur for a soft edge.
  const tmp = new Float32Array(W * H);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      let m = 0;
      for (let k = Math.max(0, x - r); k <= Math.min(W - 1, x + r); k++) m = Math.max(m, a[y * W + k]);
      tmp[y * W + x] = m;
    }
  const dil = new Float32Array(W * H);
  for (let x = 0; x < W; x++)
    for (let y = 0; y < H; y++) {
      let m = 0;
      for (let k = Math.max(0, y - r); k <= Math.min(H - 1, y + r); k++) m = Math.max(m, tmp[k * W + x]);
      dil[y * W + x] = m;
    }
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      let s = 0;
      let n = 0;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          const yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
          s += dil[yy * W + xx];
          n++;
        }
      const i = y * W + x;
      const la = a[i];
      const oa = (s / n) * opacity * (1 - la); // outline only where the shape doesn't cover
      const ra = la + oa;
      if (ra <= 0) continue;
      const p = i * 4;
      d[p] = (d[p] * la + c.r * oa) / ra;
      d[p + 1] = (d[p + 1] * la + c.g * oa) / ra;
      d[p + 2] = (d[p + 2] * la + c.b * oa) / ra;
      d[p + 3] = ra * 255;
    }
}

/**
 * Grit finish (grit-effects-plan.md): grain, folds, or paper+folds, sized in artboard px (node px), converted to the cache's
 * pixels so thumbnails and exports show the same pattern.
 */
export function Grit(this: Konva.Node, imageData: ImageData) {
  const kind = this.getAttr('finishKind');
  if (!kind || kind === 'clean') return;
  const pad = this.getAttr('outlinePad') ?? 0;
  const scale = imageData.width / (this.width() + 2 * pad);
  const seed = this.getAttr('finishSeed') ?? 0;
  if (kind === 'grain') {
    if (!runWasmGrain(imageData, GRAIN_CELL * scale, GRAIN_STRENGTH, seed)) {
      grain(imageData, GRAIN_CELL * scale, GRAIN_STRENGTH, seed);
    }
  } else if (kind === 'folds') {
    if (!runWasmFolds(imageData, seed)) folds(imageData, seed);
  } else if (kind === 'paper_folds') {
    if (!runWasmPaper(imageData, seed)) paper(imageData, seed);
    if (!runWasmFolds(imageData, seed)) folds(imageData, seed);
  }
}

export function imageFilters(el: ImageElement) {
  const f: Konva.Filter[] = [];
  if (el.grayscale) f.push(Konva.Filters.Grayscale);
  if (el.levels) f.push(Levels as Konva.Filter);
  if (el.contrast) f.push(Konva.Filters.Contrast);
  if (el.saturation || el.luminance) f.push(Konva.Filters.HSL);
  if (el.finish) f.push(Grit as Konva.Filter);
  if (el.duotone) f.push(Duotone as Konva.Filter);
  if (el.tint) f.push(Tint as Konva.Filter);
  if (el.outline) f.push(Outline as Konva.Filter);
  if (el.cutout) f.push(Cutout as Konva.Filter);
  return f;
}
