/**
 * Background removal (Phase 4): a photo's cut-out mask (u2netp, 320 × 320 grey, white = band) applied as
 * the alpha of the photo's cropped frame. Pure pixel maths; the Konva filter is `Cutout` in canvas/attrs.ts.
 *
 * The mask is soft (320 px for a whole photo), so its edge is refined against the photo itself with a
 * guided filter (He et al. 2010): where the photo has an edge (hair against a wall, a hand against the
 * sky) the alpha follows it; where it doesn't, the alpha stays smooth.
 */

/** Grey mask pixels (one channel). */
export interface MaskPixels {
  data: Uint8Array;
  width: number;
  height: number;
}

type Frame = { width: number; height: number; data: Uint8ClampedArray };

/** Box mean of `src` (W × H) with radius r, via an integral image. */
function boxMean(src: Float32Array, W: number, H: number, r: number): Float32Array {
  const S = new Float64Array((W + 1) * (H + 1));
  for (let y = 0; y < H; y++) {
    let row = 0;
    for (let x = 0; x < W; x++) {
      row += src[y * W + x];
      S[(y + 1) * (W + 1) + x + 1] = S[y * (W + 1) + x + 1] + row;
    }
  }
  const out = new Float32Array(W * H);
  for (let y = 0; y < H; y++) {
    const y0 = Math.max(0, y - r);
    const y1 = Math.min(H, y + r + 1);
    for (let x = 0; x < W; x++) {
      const x0 = Math.max(0, x - r);
      const x1 = Math.min(W, x + r + 1);
      const s = S[y1 * (W + 1) + x1] - S[y0 * (W + 1) + x1] - S[y1 * (W + 1) + x0] + S[y0 * (W + 1) + x0];
      out[y * W + x] = s / ((x1 - x0) * (y1 - y0));
    }
  }
  return out;
}

/** Guided filter of `p` with guide `I` (both 0–1). */
export function guidedFilter(I: Float32Array, p: Float32Array, W: number, H: number, r: number, eps: number): Float32Array {
  const n = W * H;
  const Ip = new Float32Array(n);
  const II = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    Ip[i] = I[i] * p[i];
    II[i] = I[i] * I[i];
  }
  const mI = boxMean(I, W, H, r);
  const mp = boxMean(p, W, H, r);
  const mIp = boxMean(Ip, W, H, r);
  const mII = boxMean(II, W, H, r);
  const a = new Float32Array(n);
  const b = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const v = mII[i] - mI[i] * mI[i];
    a[i] = (mIp[i] - mI[i] * mp[i]) / (v + eps);
    b[i] = mp[i] - a[i] * mI[i];
  }
  const ma = boxMean(a, W, H, r);
  const mb = boxMean(b, W, H, r);
  const q = new Float32Array(n);
  for (let i = 0; i < n; i++) q[i] = ma[i] * I[i] + mb[i];
  return q;
}

/** The mask sampled bilinearly through `crop` at the frame's size (0–1). */
export function maskInFrame(W: number, H: number, m: MaskPixels, crop: { x: number; y: number; w: number; h: number }): Float32Array {
  const mw = m.width;
  const mh = m.height;
  const at = (x: number, y: number) => m.data[Math.min(mh - 1, Math.max(0, y)) * mw + Math.min(mw - 1, Math.max(0, x))];
  const out = new Float32Array(W * H);
  for (let y = 0; y < H; y++) {
    const v = (crop.y + ((y + 0.5) / H) * crop.h) * mh - 0.5;
    const y0 = Math.floor(v);
    const fy = v - y0;
    for (let x = 0; x < W; x++) {
      const u = (crop.x + ((x + 0.5) / W) * crop.w) * mw - 0.5;
      const x0 = Math.floor(u);
      const fx = u - x0;
      out[y * W + x] = ((at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx) * (1 - fy) + (at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx) * fy) / 255;
    }
  }
  return out;
}

/**
 * Multiplies the frame's alpha by the mask (through `crop`). `refine` (default on) snaps the soft edge to
 * the photo's own edges; then a smoothstep lo..hi makes the edge crisp.
 */
export function cutoutAlpha(imageData: Frame, m: MaskPixels, crop: { x: number; y: number; w: number; h: number }, opts: { refine?: boolean; lo?: number; hi?: number } = {}) {
  const { width: W, height: H, data } = imageData;
  const lo = opts.lo ?? 0.3;
  const hi = opts.hi ?? 0.7;
  let a = maskInFrame(W, H, m, crop);
  if (opts.refine !== false && W > 8 && H > 8) {
    const I = new Float32Array(W * H);
    for (let i = 0; i < I.length; i++) I[i] = (0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2]) / 255;
    // Radius ≈ the mask's blur at this size (one mask pixel is W / (320 × crop.w) frame pixels).
    const r = Math.max(2, Math.round((W / (m.width * crop.w)) * 2.5));
    a = guidedFilter(I, a, W, H, r, 0.004);
  }
  for (let i = 0; i < W * H; i++) {
    const t = Math.min(1, Math.max(0, (a[i] - lo) / (hi - lo)));
    const k = i * 4 + 3;
    data[k] = data[k] * t * t * (3 - 2 * t);
  }
}
