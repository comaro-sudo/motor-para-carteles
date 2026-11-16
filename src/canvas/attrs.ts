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
  };
}

export const isFiltered = (el: ImageElement) => !!el.grayscale || !!el.contrast || !!el.duotone;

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

export function imageFilters(el: ImageElement) {
  const f: Konva.Filter[] = [];
  if (el.grayscale) f.push(Konva.Filters.Grayscale);
  if (el.contrast) f.push(Konva.Filters.Contrast);
  if (el.duotone) f.push(Duotone as Konva.Filter);
  return f;
}
