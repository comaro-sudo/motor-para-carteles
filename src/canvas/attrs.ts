/**
 * Element → Konva attributes. Shared by the interactive editor (ElementNode)
 * and the offscreen renderer (render.ts) so both draw exactly the same thing.
 */
import Konva from 'konva';
import { hexToRgb } from '../model/color';
import type { Artboard, ImageElement, TextElement } from '../model/types';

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
    stroke: el.strokeWidth > 0 ? el.stroke : undefined,
    strokeWidth: el.strokeWidth * fontPx,
    fillAfterStrokeEnabled: true,
    shadowEnabled: !!el.shadow,
    shadowColor: '#000000',
    shadowOpacity: 0.7,
    shadowBlur: fontPx * 0.25,
    shadowOffset: { x: 0, y: fontPx * 0.04 },
  };
}

export function imageAttrs(el: ImageElement, ab: Artboard, img: HTMLImageElement | null): Konva.ImageConfig {
  const w = el.w * ab.width;
  const nw = img?.naturalWidth || 0;
  const nh = img?.naturalHeight || 0;
  const crop =
    el.crop && nw && nh
      ? { x: el.crop.x * nw, y: el.crop.y * nh, width: el.crop.w * nw, height: el.crop.h * nh }
      : undefined;
  return {
    id: el.id,
    x: el.x * ab.width,
    y: el.y * ab.height,
    rotation: el.rotation,
    opacity: el.opacity,
    visible: el.visible,
    image: img ?? undefined,
    width: w,
    height: w * el.aspect,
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
    tintColor: el.tint?.color,
    tintKey: el.tint?.key,
  };
}

export const isFiltered = (el: ImageElement) => !!el.levels || !!el.grayscale || !!el.contrast || !!el.duotone || !!el.tint || !!el.saturation || !!el.luminance;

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

export function imageFilters(el: ImageElement) {
  const f: Konva.Filter[] = [];
  if (el.grayscale) f.push(Konva.Filters.Grayscale);
  if (el.levels) f.push(Levels as Konva.Filter);
  if (el.contrast) f.push(Konva.Filters.Contrast);
  if (el.saturation || el.luminance) f.push(Konva.Filters.HSL);
  if (el.duotone) f.push(Duotone as Konva.Filter);
  if (el.tint) f.push(Tint as Konva.Filter);
  return f;
}
