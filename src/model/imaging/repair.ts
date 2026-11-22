import type { Crop } from '../types';

export interface Pixels { width: number; height: number; data: Uint8ClampedArray }
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const luma = (p: Pixels, x: number, y: number) => {
  const i = (clamp(Math.round(y), 0, p.height - 1) * p.width + clamp(Math.round(x), 0, p.width - 1)) * 4;
  return (p.data[i] + p.data[i + 1] + p.data[i + 2]) / 3;
};

export function regionMask(p: Pixels, boxes: Crop[]): Uint8Array {
  const mask = new Uint8Array(p.width * p.height);
  for (const b of boxes) {
    const x0 = clamp(Math.floor(b.x * p.width), 0, p.width), x1 = clamp(Math.ceil((b.x + b.w) * p.width), 0, p.width);
    const y0 = clamp(Math.floor(b.y * p.height), 0, p.height), y1 = clamp(Math.ceil((b.y + b.h) * p.height), 0, p.height);
    for (let y = y0; y < y1; y++) mask.fill(1, y * p.width + x0, y * p.width + x1);
  }
  return mask;
}

/** Align a duplicate using normalized luminance correlation, excluding the damaged regions.
 * Coordinates map target fractions into donor fractions; a poor match is rejected.
 */
export function alignTwin(target: Pixels, donor: Pixels, boxes: Crop[]) {
  const mask = regionMask(target, boxes);
  const score = (scale: number, dx: number, dy: number) => {
    let n = 0, a = 0, b = 0, aa = 0, bb = 0, ab = 0;
    const step = Math.max(2, Math.round(Math.max(target.width, target.height) / 65));
    for (let y = 0; y < target.height; y += step) for (let x = 0; x < target.width; x += step) {
      if (mask[y * target.width + x]) continue;
      const u = (x / target.width - 0.5) * scale + 0.5 + dx, v = (y / target.height - 0.5) * scale + 0.5 + dy;
      if (u < 0 || u >= 1 || v < 0 || v >= 1) continue;
      const av = luma(target, x, y), bv = luma(donor, u * donor.width, v * donor.height);
      n++; a += av; b += bv; aa += av * av; bb += bv * bv; ab += av * bv;
    }
    return n < 40 ? -1 : (ab - a * b / n) / Math.sqrt(Math.max(1, (aa - a * a / n) * (bb - b * b / n)));
  };
  let best = { scale: 1, dx: 0, dy: 0, score: -1 };
  for (const scale of [0.8, 0.9, 1, 1.1, 1.2]) for (let dy = -0.12; dy <= 0.121; dy += 0.04) for (let dx = -0.12; dx <= 0.121; dx += 0.04) {
    const s = score(scale, dx, dy); if (s > best.score) best = { scale, dx, dy, score: s };
  }
  for (const delta of [0.02, 0.005]) {
    const origin = best;
    for (const ds of [-delta, 0, delta]) for (const dy of [-delta, 0, delta]) for (const dx of [-delta, 0, delta]) {
      const s = score(origin.scale + ds, origin.dx + dx, origin.dy + dy);
      if (s > best.score) best = { scale: origin.scale + ds, dx: origin.dx + dx, dy: origin.dy + dy, score: s };
    }
  }
  if (best.score < 0.8) throw new Error('This photo does not align reliably with the selected duplicate. Choose another photo or use patch fill.');
  return best;
}

/** Tone-match the aligned donor on the unmasked ring around each repair, then feather inward. */
export function repairTwin(target: Pixels, donor: Pixels, boxes: Crop[]): void {
  const t = alignTwin(target, donor, boxes);
  const mask = regionMask(target, boxes);
  const sample = (x: number, y: number) => {
    const u = (x / target.width - 0.5) * t.scale + 0.5 + t.dx, v = (y / target.height - 0.5) * t.scale + 0.5 + t.dy;
    if (u < 0 || u >= 1 || v < 0 || v >= 1) throw new Error('The duplicate does not cover the whole repair region.');
    return (Math.floor(v * donor.height) * donor.width + Math.floor(u * donor.width)) * 4;
  };
  for (const box of boxes) {
    const x0 = clamp(Math.floor(box.x * target.width), 0, target.width - 1), y0 = clamp(Math.floor(box.y * target.height), 0, target.height - 1);
    const x1 = clamp(Math.ceil((box.x + box.w) * target.width), x0 + 1, target.width), y1 = clamp(Math.ceil((box.y + box.h) * target.height), y0 + 1, target.height);
    const offsets = [0, 0, 0]; let n = 0;
    for (let y = Math.max(0, y0 - 6); y < Math.min(target.height, y1 + 6); y += 2) for (let x = Math.max(0, x0 - 6); x < Math.min(target.width, x1 + 6); x += 2) {
      if (mask[y * target.width + x]) continue;
      const j = sample(x, y), i = (y * target.width + x) * 4;
      for (let c = 0; c < 3; c++) offsets[c] += target.data[i + c] - donor.data[j + c]; n++;
    }
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const i = (y * target.width + x) * 4, j = sample(x, y);
      const alpha = Math.min(1, (1 + Math.min(x - x0, x1 - 1 - x, y - y0, y1 - 1 - y)) / 3);
      for (let c = 0; c < 3; c++) target.data[i + c] = target.data[i + c] * (1 - alpha) + clamp(donor.data[j + c] + offsets[c] / Math.max(1, n), 0, 255) * alpha;
    }
  }
}

/** Exemplar fill: copy small nearby patches with the closest known boundary.
 * Works on texture; use a clean duplicate when the damaged area contains a person or lettering.
 */
export function patchFill(p: Pixels, boxes: Crop[]): void {
  const mask = regionMask(p, boxes);
  const originalMask = mask.slice();
  const radius = 3;
  let remaining = mask.reduce((a, b) => a + b, 0);
  if (remaining > p.width * p.height * 0.3) throw new Error('Select a smaller repair region (under 30% of the image).');
  const xMin = Math.max(0, Math.floor(Math.min(...boxes.map((b) => b.x)) * p.width));
  const xMax = Math.min(p.width, Math.ceil(Math.max(...boxes.map((b) => b.x + b.w)) * p.width));
  const yMin = Math.max(0, Math.floor(Math.min(...boxes.map((b) => b.y)) * p.height));
  const yMax = Math.min(p.height, Math.ceil(Math.max(...boxes.map((b) => b.y + b.h)) * p.height));
  while (remaining) {
    let tx = -1, ty = -1, most = -1;
    for (let y = yMin; y < yMax; y++) for (let x = xMin; x < xMax; x++) {
      if (!mask[y * p.width + x]) continue;
      const known = (x > 0 && !mask[y * p.width + x - 1] ? 1 : 0) + (y > 0 && !mask[(y - 1) * p.width + x] ? 1 : 0) + (x + 1 < p.width && !mask[y * p.width + x + 1] ? 1 : 0) + (y + 1 < p.height && !mask[(y + 1) * p.width + x] ? 1 : 0);
      if (known > most) { tx = x; ty = y; most = known; }
    }
    if (tx < 0 || most === 0) throw new Error('The mask needs some unselected surrounding texture.');
    let bx = -1, by = -1, best = Infinity;
    const reach = Math.max(40, Math.min(120, Math.round(Math.max(p.width, p.height) * 0.2)));
    for (let y = Math.max(radius, ty - reach); y < Math.min(p.height - radius, ty + reach); y += 3) for (let x = Math.max(radius, tx - reach); x < Math.min(p.width - radius, tx + reach); x += 3) {
      let error = 0, n = 0, valid = true;
      for (let oy = -radius; oy <= radius && valid; oy++) for (let ox = -radius; ox <= radius; ox++) {
        const sx = x + ox, sy = y + oy, dx = tx + ox, dy = ty + oy;
        if (originalMask[sy * p.width + sx]) { valid = false; break; }
        if (dx < 0 || dy < 0 || dx >= p.width || dy >= p.height || mask[dy * p.width + dx]) continue;
        const a = (dy * p.width + dx) * 4, b = (sy * p.width + sx) * 4;
        for (let c = 0; c < 3; c++) error += (p.data[a + c] - p.data[b + c]) ** 2; n++;
      }
      if (valid && n && error / n < best) { best = error / n; bx = x; by = y; }
    }
    if (bx < 0) throw new Error('No clean nearby patch found. Reduce the selection or use a duplicate.');
    for (let oy = -radius; oy <= radius; oy++) for (let ox = -radius; ox <= radius; ox++) {
      const x = tx + ox, y = ty + oy;
      if (x < 0 || y < 0 || x >= p.width || y >= p.height || !mask[y * p.width + x]) continue;
      const i = (y * p.width + x) * 4, j = ((by + oy) * p.width + bx + ox) * 4;
      p.data.set(p.data.subarray(j, j + 4), i); mask[y * p.width + x] = 0; remaining--;
    }
  }
}

/** A smooth bilinear background estimated from corner patches. Explicit preview only. */
export function keyGradient(p: Pixels, softness = 35): void {
  const corner = (right: boolean, bottom: boolean) => {
    const sum = [0, 0, 0]; let n = 0;
    const side = Math.max(2, Math.round(Math.min(p.width, p.height) * 0.03));
    for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) {
      const i = ((bottom ? p.height - 1 - y : y) * p.width + (right ? p.width - 1 - x : x)) * 4;
      for (let c = 0; c < 3; c++) sum[c] += p.data[i + c]; n++;
    }
    return sum.map((s) => s / n);
  };
  const corners = [corner(false, false), corner(true, false), corner(false, true), corner(true, true)];
  for (let y = 0; y < p.height; y++) for (let x = 0; x < p.width; x++) {
    const u = x / Math.max(1, p.width - 1), v = y / Math.max(1, p.height - 1), i = (y * p.width + x) * 4;
    const bg = [0, 1, 2].map((c) => (1 - v) * ((1 - u) * corners[0][c] + u * corners[1][c]) + v * ((1 - u) * corners[2][c] + u * corners[3][c]));
    const distance = Math.sqrt(bg.reduce((s, b, c) => s + (p.data[i + c] - b) ** 2, 0));
    const a = clamp((distance - 8) / softness, 0, 1);
    for (let c = 0; c < 3; c++) p.data[i + c] = a > 0.01 ? clamp((p.data[i + c] - (1 - a) * bg[c]) / a, 0, 255) : 0;
    p.data[i + 3] = Math.round(p.data[i + 3] * a);
  }
}

/** Review suggestions only: common post/story UI regions, never automatic destructive fixes. */
export const UI_LAYOUTS = {
  story: [{ x: 0, y: 0, w: 1, h: 0.11 }, { x: 0, y: 0.84, w: 1, h: 0.16 }],
  post: [{ x: 0, y: 0, w: 1, h: 0.12 }, { x: 0, y: 0.82, w: 1, h: 0.18 }],
} satisfies Record<string, Crop[]>;

/** Match screenshot headers/footers only when both contain a flat UI field and
 * small contrasting marks. The result is a suggestion to inspect, not a crop.
 */
export function detectScreenshotUi(p: Pixels): { kind: keyof typeof UI_LAYOUTS; boxes: Crop[] } | null {
  const aspect = p.height / p.width;
  if (aspect < 0.75 || aspect > 2.35) return null;
  const kind = aspect > 1.55 ? 'story' : 'post';
  const boxes = UI_LAYOUTS[kind];
  const uiBand = (b: Crop) => {
    let dark = 0, light = 0, total = 0;
    for (let y = Math.floor(b.y * p.height); y < Math.floor((b.y + b.h) * p.height); y++) for (let x = 0; x < p.width; x++) {
      const v = luma(p, x, y); if (v < 65) dark++; if (v > 210) light++; total++;
    }
    const base = Math.max(dark, light) / Math.max(1, total), marks = Math.min(dark, light) / Math.max(1, total);
    return base > 0.60 && marks > 0.005 && marks < 0.28;
  };
  return boxes.every(uiBand) ? { kind, boxes } : null;
}

/** Conservative candidates for dark rectangular tags with bright lettering.
 * These are review marks, never automatic removals: dark clothing can resemble UI.
 */
export function detectTags(p: Pixels): Crop[] {
  const seen = new Uint8Array(p.width * p.height), boxes: Crop[] = [];
  for (let y = 1; y < p.height - 1; y++) for (let x = 1; x < p.width - 1; x++) {
    const start = y * p.width + x;
    if (seen[start] || luma(p, x, y) > 65) continue;
    const queue = [start]; seen[start] = 1;
    let x0 = x, x1 = x, y0 = y, y1 = y, n = 0;
    for (let k = 0; k < queue.length; k++) {
      const i = queue[k], px = i % p.width, py = Math.floor(i / p.width); n++;
      x0 = Math.min(x0, px); x1 = Math.max(x1, px); y0 = Math.min(y0, py); y1 = Math.max(y1, py);
      for (const [nx, ny] of [[px - 1, py], [px + 1, py], [px, py - 1], [px, py + 1]]) {
        if (nx < 0 || ny < 0 || nx >= p.width || ny >= p.height) continue;
        const ni = ny * p.width + nx;
        if (!seen[ni] && luma(p, nx, ny) <= 65) { seen[ni] = 1; queue.push(ni); }
      }
    }
    const w = x1 - x0 + 1, h = y1 - y0 + 1, area = w * h;
    if (w < p.width * 0.05 || h < 4 || h > p.height * 0.14 || w / h < 1.2 || n / area < 0.58 || area > p.width * p.height * 0.14) continue;
    let bright = 0;
    for (let py = y0; py <= y1; py++) for (let px = x0; px <= x1; px++) if (luma(p, px, py) > 170) bright++;
    if (bright / area >= 0.01 && bright / area < 0.35) boxes.push({ x: Math.max(0, x0 - 2) / p.width, y: Math.max(0, y0 - 2) / p.height, w: Math.min(p.width - Math.max(0, x0 - 2), w + 4) / p.width, h: Math.min(p.height - Math.max(0, y0 - 2), h + 4) / p.height });
  }
  return boxes;
}
