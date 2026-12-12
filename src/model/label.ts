/**
 * Background shapes behind text (labels, pills, starburst badges) and arc paths for text on a curve.
 * Pure geometry in the text node's own coordinates (origin = the text element's x, y; unrotated),
 * so the shape rotates with the text.
 */
import { textBox, type Rect } from './faceLayout';
import type { Measure } from './showLayout';
import type { TextElement } from './types';

/** The label's box around the text's real lines (px, local to the text origin), with padding. */
export function labelBox(el: TextElement, W: number, H: number, measure: Measure): Rect {
  const b = textBox(el, W, H, measure);
  const pad = (el.label?.padding ?? 0.3) * el.fontSize * W;
  if (el.label?.fullWidth) {
    return { x: -pad * 0.6, y: b.y - el.y * H - pad, w: el.w * W + pad * 1.2, h: b.h + 2 * pad };
  }
  return { x: b.x - el.x * W - pad, y: b.y - el.y * H - pad, w: b.w + 2 * pad, h: b.h + 2 * pad };
}

/** Starburst polygon around a box: `points` spikes, outer radius covering the box corners. */
export function starburst(box: Rect, points = 18): number[] {
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  const rx = (box.w / 2) * 1.32;
  const ry = (box.h / 2) * 1.32 + box.w * 0.06;
  const out: number[] = [];
  for (let i = 0; i < points * 2; i++) {
    const a = (Math.PI * i) / points - Math.PI / 2;
    const k = i % 2 === 0 ? 1 : 0.8;
    out.push(cx + Math.cos(a) * rx * k, cy + Math.sin(a) * ry * k);
  }
  return out;
}

/**
 * SVG path for text on an arc across `width` px: a quadratic curve whose middle rises (bend > 0,
 * like a rainbow) or dips (bend < 0) by |bend| × 25% of the width. The baseline sits one font size down.
 */
export function arcPath(width: number, fontPx: number, bend: number): string {
  const sag = bend * width * 0.25;
  const base = fontPx + Math.max(0, sag);
  return `M 0 ${base} Q ${width / 2} ${base - 2 * sag} ${width} ${base}`;
}
