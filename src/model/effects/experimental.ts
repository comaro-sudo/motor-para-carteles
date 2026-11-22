/**
 * Grit samples for the user to judge (grit-effects-plan.md M2, 2026-11-22): xerox, riso, paper, folds.
 * NOT used by the app: only the review e2e renders them onto finished flyers. Whole-flyer effects on
 * RGBA arrays, deterministic (seeded), sized relative to the image width.
 */
import type { Pixels } from '../imaging/clean';

function hash01(x: number, y: number, seed: number): number {
  let h = (x * 374761393 + y * 668265263 + seed * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}
/** Smooth value noise, 0–1, with cells of `cell` px. */
function valueNoise(x: number, y: number, cell: number, seed: number): number {
  const gx = x / cell;
  const gy = y / cell;
  const x0 = Math.floor(gx);
  const y0 = Math.floor(gy);
  const fx = gx - x0;
  const fy = gy - y0;
  const s = (t: number) => t * t * (3 - 2 * t);
  const a = hash01(x0, y0, seed);
  const b = hash01(x0 + 1, y0, seed);
  const c = hash01(x0, y0 + 1, seed);
  const d = hash01(x0 + 1, y0 + 1, seed);
  return a + (b - a) * s(fx) + (c - a) * s(fy) + (a - b - c + d) * s(fx) * s(fy);
}
const luma = (d: Pixels['data'], i: number) => (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 255;
const hex = (h: string) => [1, 3, 5].map((k) => parseInt(h.slice(k, k + 2), 16) / 255);

/**
 * One-ink photocopy: greyscale, hard contrast with a soft knee around the picture's own mid-grey,
 * toner speckle and a faint drum streak. Black toner on off-white paper.
 */
export function xerox(px: Pixels, seed: number): void {
  const { data: d, width: W, height: H } = px;
  // Cut-off at the picture's median brightness, so dark stage photos keep their detail.
  const hist = new Uint32Array(256);
  for (let i = 0; i < d.length; i += 4) hist[Math.round(luma(d, i) * 255)]++;
  let acc = 0;
  let med = 0;
  for (; med < 256 && acc < d.length / 8; med++) acc += hist[med];
  const t = Math.min(0.6, Math.max(0.12, med / 255 + 0.04));
  const streakX = Math.floor(hash01(1, 2, seed) * W);
  const speck = Math.max(1, Math.round(W / 540));
  // Local average brightness (integral image, window ~8% of the width): a dark photo inside a light
  // flyer gets its own cut-off, so it doesn't go solid black.
  const L = new Float32Array(W * H);
  for (let k = 0; k < W * H; k++) L[k] = luma(d, k * 4);
  const I = new Float64Array((W + 1) * (H + 1));
  for (let y = 0; y < H; y++) {
    let row = 0;
    for (let x = 0; x < W; x++) {
      row += L[y * W + x];
      I[(y + 1) * (W + 1) + x + 1] = I[y * (W + 1) + x + 1] + row;
    }
  }
  const r = Math.max(4, Math.round(W * 0.04));
  const localMean = (x: number, y: number) => {
    const x0 = Math.max(0, x - r);
    const y0 = Math.max(0, y - r);
    const x1 = Math.min(W, x + r + 1);
    const y1 = Math.min(H, y + r + 1);
    return (I[y1 * (W + 1) + x1] - I[y0 * (W + 1) + x1] - I[y1 * (W + 1) + x0] + I[y0 * (W + 1) + x0]) / ((x1 - x0) * (y1 - y0));
  };
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      const l = L[y * W + x];
      const tt = 0.4 * t + 0.6 * Math.min(0.6, Math.max(0.08, localMean(x, y) + 0.02));
      const k = Math.min(1, Math.max(0, (l - (tt - 0.08)) / 0.16));
      let v = k * k * (3 - 2 * k); // 0 = toner, 1 = paper
      const n = hash01(Math.floor(x / speck), Math.floor(y / speck), seed);
      if (n > 0.996) v = 0; // toner speck
      else if (n < 0.003) v = 1; // dropout
      v -= 0.08 * Math.max(0, 1 - Math.abs(x - streakX) / (W * 0.004)) * valueNoise(x, y, W * 0.05, seed + 3);
      const paper = [0.96, 0.95, 0.92];
      for (let c = 0; c < 3; c++) d[i + c] = Math.round(255 * Math.max(0, Math.min(1, v)) * paper[c] + 18 * (1 - v));
    }
}

/**
 * Riso two-ink print: the picture separated into a dark ink (shadows, text) and a bright ink
 * (saturated / mid tones), each printed with grainy coverage and multiplied on paper, the second
 * ink slightly out of register.
 */
export function riso(px: Pixels, seed: number, inkA = '#0078bf', inkB = '#ff48b0', paper = '#f4efe4'): void {
  const { data: d, width: W, height: H } = px;
  const A = hex(inkA);
  const B = hex(inkB);
  const P = hex(paper);
  const src = new Float32Array(W * H * 2);
  for (let k = 0; k < W * H; k++) {
    const i = k * 4;
    const r = d[i] / 255;
    const g = d[i + 1] / 255;
    const b = d[i + 2] / 255;
    const l = 0.299 * r + 0.587 * g + 0.114 * b;
    const mx = Math.max(r, g, b);
    const sat = mx ? (mx - Math.min(r, g, b)) / mx : 0;
    src[k * 2] = Math.min(1, Math.pow(1 - l, 1.8) * 0.95); // dark ink: shadows and text (lighter, so dark flyers aren't one solid block)
    src[k * 2 + 1] = Math.min(1, sat * 0.9 + (1 - Math.abs(l - 0.55) * 2) * 0.35); // bright ink: colour and mid tones
  }
  const off = Math.round(W * 0.004);
  const dx = Math.round((hash01(5, 5, seed) - 0.5) * 2 * off);
  const dy = Math.round((hash01(6, 6, seed) - 0.5) * 2 * off);
  const grainCell = Math.max(1, Math.round(W / 700));
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const k = y * W + x;
      const ka = src[k * 2];
      const xb = Math.min(W - 1, Math.max(0, x - dx));
      const yb = Math.min(H - 1, Math.max(0, y - dy));
      const kb = src[(yb * W + xb) * 2 + 1];
      // Grainy coverage: ink lands where the coverage beats a random threshold (soft).
      const na = hash01(Math.floor(x / grainCell), Math.floor(y / grainCell), seed + 11);
      const nb = hash01(Math.floor(x / grainCell), Math.floor(y / grainCell), seed + 23);
      const ca = Math.min(1, Math.max(0, (ka - na * 0.6) / 0.4 + 0.2 * ka));
      const cb = Math.min(1, Math.max(0, (kb - nb * 0.6) / 0.4 + 0.2 * kb));
      const i = k * 4;
      for (let c = 0; c < 3; c++) d[i + c] = Math.round(255 * P[c] * (1 - ca * (1 - A[c])) * (1 - cb * (1 - B[c])));
    }
}

/** Paper: low-frequency mottling and faint fibres, multiplied in (5–8%). */
export function paper(px: Pixels, seed: number): void {
  const { data: d, width: W, height: H } = px;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      const m = 0.94 + 0.06 * (0.6 * valueNoise(x, y, W * 0.08, seed) + 0.4 * valueNoise(x, y, W * 0.02, seed + 1));
      const fibre = hash01(Math.floor(x / 3), Math.floor(y / (W * 0.01)), seed + 2) > 0.985 ? 0.96 : 1;
      for (let c = 0; c < 3; c++) d[i + c] = Math.round(d[i + c] * m * fibre + (c === 2 ? -2 : 2) * (1 - m) * 20);
    }
}

/** Folds: one horizontal and one vertical crease (thin highlight + soft shadow), seeded positions. */
export function folds(px: Pixels, seed: number): void {
  const { data: d, width: W, height: H } = px;
  const fy = H * (0.45 + hash01(7, 1, seed) * 0.1);
  const fx = W * (0.45 + hash01(8, 1, seed) * 0.1);
  const w = W * 0.012;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      const crease = (dist: number) => {
        const a = Math.abs(dist);
        if (a < 1.5) return 1.18; // bright ridge
        return dist > 0 ? 1 - 0.2 * Math.exp(-a / w) : 1 + 0.07 * Math.exp(-a / w); // shadow on one side
      };
      const f = crease(y - fy) * crease(x - fx);
      for (let c = 0; c < 3; c++) d[i + c] = Math.max(0, Math.min(255, Math.round(d[i + c] * f)));
    }
}

/**
 * Plastic wrap (on-hold-plan.md §4, samples 2026-11-22): cellophane over the flyer. Long thin creases
 * (ridged noise stretched along a seeded diagonal), lit from the top left — a bright edge on one side of
 * each crease, a soft shadow on the other — plus one broad soft sheen band. No refraction: shifting the
 * picture tore the letters' edges in the first try. `strength` 0–1+.
 */
export function wrap(px: Pixels, seed: number, strength = 1): void {
  const { data: d, width: W, height: H } = px;
  const S = Math.max(W, H);
  const ang = (0.45 + hash01(3, 9, seed) * 0.5) * (hash01(4, 9, seed) > 0.5 ? 1 : -1); // ±26–54°
  const ca = Math.cos(ang);
  const sa = Math.sin(ang);
  // Height field at half resolution: creases along u (stretched 4×), thin ridges.
  const hw = Math.ceil(W / 2);
  const hh = Math.ceil(H / 2);
  const h = new Float32Array(hw * hh);
  for (let y = 0; y < hh; y++)
    for (let x = 0; x < hw; x++) {
      const u = x * ca + y * sa;
      const v = -x * sa + y * ca;
      let z = 0;
      let amp = 1;
      let cell = S / 2 / 6;
      for (let o = 0; o < 3; o++) {
        const n = valueNoise(u * 0.25 + 1000, v + 1000, cell, seed + o * 101);
        const r = 1 - Math.abs(2 * n - 1);
        z += Math.pow(r, 10) * amp; // thin crease lines
        amp *= 0.55;
        cell /= 2.2;
      }
      h[y * hw + x] = z;
    }
  const at = (x: number, y: number) => h[Math.min(hh - 1, Math.max(0, y)) * hw + Math.min(hw - 1, Math.max(0, x))];
  const lx = -0.6;
  const ly = -0.8; // light from the top left (screen y grows downwards)
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const gx = x >> 1;
      const gy = y >> 1;
      const dx = at(gx + 1, gy) - at(gx - 1, gy);
      const dy = at(gx, gy + 1) - at(gx, gy - 1);
      const facing = -(dx * lx + dy * ly) * 3; // > 0: the crease side facing the light
      const edge = Math.max(0, facing);
      const shadow = Math.max(0, -facing);
      // Broad sheen: a soft diagonal band across the sheet.
      const t = ((x * 0.7 + y * 0.3) / S - 0.35 - hash01(5, 9, seed) * 0.2) / 0.18;
      const sheen = Math.exp(-t * t) * 0.07;
      const glint = Math.min(1, (edge * 0.55 + sheen + 0.02) * strength);
      const shade = 1 - Math.min(0.5, shadow * 0.35 * strength);
      const i = (y * W + x) * 4;
      for (let c = 0; c < 3; c++) {
        const v = (d[i + c] / 255) * shade;
        d[i + c] = Math.round(255 * (1 - (1 - v) * (1 - glint)));
      }
    }
}
