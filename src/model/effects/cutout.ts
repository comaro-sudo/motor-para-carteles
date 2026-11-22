/**
 * Background removal (Phase 4): a photo's cut-out mask (u2netp, 320 × 320 grey, white = band) applied as
 * the alpha of the photo's cropped frame. Pure pixel maths; the Konva filter is `Cutout` in canvas/attrs.ts.
 */

/** Grey mask pixels (one channel). */
export interface MaskPixels {
  data: Uint8Array;
  width: number;
  height: number;
}

/** Multiplies the frame's alpha by the mask, sampled bilinearly through `crop`, edge sharpened by a smoothstep lo..hi. */
export function cutoutAlpha(imageData: { width: number; height: number; data: Uint8ClampedArray }, m: MaskPixels, crop: { x: number; y: number; w: number; h: number }, lo = 0.3, hi = 0.7) {
  const { width: W, height: H, data } = imageData;
  const mw = m.width;
  const mh = m.height;
  const at = (x: number, y: number) => m.data[Math.min(mh - 1, Math.max(0, y)) * mw + Math.min(mw - 1, Math.max(0, x))];
  for (let y = 0; y < H; y++) {
    const v = (crop.y + ((y + 0.5) / H) * crop.h) * mh - 0.5;
    const y0 = Math.floor(v);
    const fy = v - y0;
    for (let x = 0; x < W; x++) {
      const u = (crop.x + ((x + 0.5) / W) * crop.w) * mw - 0.5;
      const x0 = Math.floor(u);
      const fx = u - x0;
      const s = ((at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx) * (1 - fy) + (at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx) * fy) / 255;
      const t = Math.min(1, Math.max(0, (s - lo) / (hi - lo)));
      const i = (y * W + x) * 4 + 3;
      data[i] = data[i] * t * t * (3 - 2 * t);
    }
  }
}
