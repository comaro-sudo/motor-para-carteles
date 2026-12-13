/**
 * The patch fill as it was before 2026-12-13 (rust-ab-plan.md, Track 5): the reference the faster
 * `patchFill` must match pixel for pixel. Test-only.
 */
import type { Crop } from '../types';
import { regionMask, type Pixels } from '../imaging/repair';

/** Exemplar fill: copy small nearby patches with the closest known boundary.
 * Works on texture; use a clean duplicate when the damaged area contains a person or lettering.
 */
export function patchFillReference(p: Pixels, boxes: Crop[]): void {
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
