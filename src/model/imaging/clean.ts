/**
 * Image clean-up maths (image-cleanup-plan.md M1). Pure: plain pixel arrays in, numbers out, so
 * it is unit-tested without a browser. The browser side (lib/clean.ts) reads pixels with an
 * OffscreenCanvas, calls these, and writes the fixed copy.
 *
 * - flat strips at the edges (page background, letterbox bars) → crop
 * - Instagram grid hover overlay (whole image darkened to 70%, white ♥/💬 counts) → undo the darkening
 * - flat-background logo → transparent: colour key, edge decontamination, trim
 * - near-duplicate photos → dHash
 */
import type { Crop } from '../types';

/** RGBA pixels, row-major (like ImageData). */
export interface Pixels {
  data: Uint8ClampedArray | Uint8Array;
  width: number;
  height: number;
}

const lumaAt = (d: Pixels['data'], i: number) => (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 255;

// --- Flat strips at the edges ---------------------------------------------------------------

/** Rows/columns this flat count as a strip (fractions of the side); smaller ones are noise. */
const MIN_STRIP = 0.015;
const MAX_STRIP = 0.3;

/**
 * Flat bands along the edges: rows (or columns) of one even colour, the same colour as the
 * edge itself, e.g. the white page under an Instagram post or black letterbox bars. Returns the
 * crop that removes them (or undefined when there is nothing to remove).
 */
export function flatEdgeCrop(px: Pixels): Crop | undefined {
  const { data: d, width: W, height: H } = px;
  // A line is flat when its brightness spread is tiny and it matches the outermost line.
  const line = (get: (k: number) => number, n: number) => {
    let s = 0;
    let s2 = 0;
    let mn = 1;
    let mx = 0;
    for (let k = 0; k < n; k++) {
      const l = get(k);
      s += l;
      s2 += l * l;
      mn = Math.min(mn, l);
      mx = Math.max(mx, l);
    }
    const m = s / n;
    return { mean: m, sd: Math.sqrt(Math.max(0, s2 / n - m * m)), range: mx - mn };
  };
  const row = (y: number) => line((x) => lumaAt(d, (y * W + x) * 4), W);
  const col = (x: number) => line((y) => lumaAt(d, (y * W + x) * 4), H);
  // Only screen-made strips: near-pure white (a web page) or black (letterbox bars), very even, ending at a
  // sharp edge. A sky, a plain wall or a dark floor fades gradually or isn't pure, so it is never cut.
  const strip = (count: number, at: (i: number) => { mean: number; sd: number; range: number }) => {
    const edge = at(0);
    if (edge.sd > 0.01 || edge.range > 0.06 || (edge.mean < 0.96 && edge.mean > 0.03)) return 0;
    let i = 0;
    const max = Math.floor(count * MAX_STRIP);
    while (i < max) {
      const l = at(i);
      if (l.sd > 0.012 || l.range > 0.08 || Math.abs(l.mean - edge.mean) > 0.02) break;
      i++;
    }
    if (i < count * MIN_STRIP || i >= max) return 0;
    const next = at(i);
    return Math.abs(next.mean - edge.mean) > 0.1 || next.sd > 0.05 ? i : 0;
  };
  const top = strip(H, (i) => row(i));
  const bottom = strip(H, (i) => row(H - 1 - i));
  const left = strip(W, (i) => col(i));
  const right = strip(W, (i) => col(W - 1 - i));
  if (!top && !bottom && !left && !right) return undefined;
  // Whole image flat (a blank picture): nothing sensible to crop.
  if (top + bottom >= H * 0.9 || left + right >= W * 0.9) return undefined;
  return { x: left / W, y: top / H, w: (W - left - right) / W, h: (H - top - bottom) / H };
}

// --- Instagram grid hover overlay ---------------------------------------------------------------

/** Instagram web darkens a grid tile under the mouse with rgba(0,0,0,0.3): pixels × 0.7. */
export const HOVER_DIM = 0.7;

/**
 * The hover overlay of an Instagram profile grid screenshot: everything is darkened to 70% (so
 * nothing is brighter than ~0.7 apart from the white overlay icons), and the white ♥ / 💬 counts
 * sit in a short band around the middle. Returns the box of the counts (to fill in later), or
 * undefined when the photo doesn't look like that.
 */
export function hoverOverlay(px: Pixels): Crop | undefined {
  const { data: d, width: W, height: H } = px;
  // Bright pixels: pure white (icons/text) vs bright-but-not-white elsewhere.
  let x0 = W;
  let y0 = H;
  let x1 = -1;
  let y1 = -1;
  let white = 0;
  let brightOutside = 0;
  let total = 0;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      const r = d[i];
      const g = d[i + 1];
      const b = d[i + 2];
      const mx = Math.max(r, g, b);
      const mn = Math.min(r, g, b);
      total++;
      if (mn >= 240 && mx - mn < 12) {
        // white, not tinted
        white++;
        x0 = Math.min(x0, x);
        y0 = Math.min(y0, y);
        x1 = Math.max(x1, x);
        y1 = Math.max(y1, y);
      } else if (mx > 255 * HOVER_DIM + 14) brightOutside++;
    }
  if (white < total * 0.0005 || white > total * 0.03) return undefined;
  // The white pixels must form one short band near the middle (the counts), not be spread out.
  const box = { x: x0 / W, y: y0 / H, w: (x1 - x0 + 1) / W, h: (y1 - y0 + 1) / H };
  const cy = box.y + box.h / 2;
  if (box.h > 0.15 || box.w > 0.8 || cy < 0.35 || cy > 0.65) return undefined;
  // Everything else darkened: (almost) nothing brighter than 70% outside the icons.
  if (brightOutside > total * 0.002) return undefined;
  const pad = 0.01;
  return { x: Math.max(0, box.x - pad), y: Math.max(0, box.y - pad), w: Math.min(1, box.w + 2 * pad), h: Math.min(1, box.h + 2 * pad) };
}

/** Undoes the 70% darkening in place (pixels inside `keep` are left as they are). */
export function undarken(px: Pixels, keep?: Crop): void {
  const { data: d, width: W, height: H } = px;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      if (keep && x >= keep.x * W && x < (keep.x + keep.w) * W && y >= keep.y * H && y < (keep.y + keep.h) * H) continue;
      const i = (y * W + x) * 4;
      for (let c = 0; c < 3; c++) d[i + c] = Math.min(255, Math.round(d[i + c] / HOVER_DIM));
    }
}

// --- Transparent logos ----------------------------------------------------------------------

/** sRGB (0–255) → CIE Lab (D65). */
export function toLab(r: number, g: number, b: number): [number, number, number] {
  const lin = (c: number) => {
    const v = c / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  const R = lin(r);
  const G = lin(g);
  const B = lin(b);
  const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
  const X = f((0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047);
  const Y = f(0.2126 * R + 0.7152 * G + 0.0722 * B);
  const Z = f((0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883);
  return [116 * Y - 16, 500 * (X - Y), 200 * (Y - Z)];
}

/** The background colour of a flat-background logo: the median of the border pixels, and how even it is. */
export function borderColour(px: Pixels): { rgb: [number, number, number]; spread: number } {
  const { data: d, width: W, height: H } = px;
  const rs: number[] = [];
  const gs: number[] = [];
  const bs: number[] = [];
  const add = (x: number, y: number) => {
    const i = (y * W + x) * 4;
    rs.push(d[i]);
    gs.push(d[i + 1]);
    bs.push(d[i + 2]);
  };
  for (let x = 0; x < W; x++) add(x, 0), add(x, H - 1);
  for (let y = 1; y < H - 1; y++) add(0, y), add(W - 1, y);
  const med = (a: number[]) => [...a].sort((p, q) => p - q)[a.length >> 1];
  const rgb: [number, number, number] = [med(rs), med(gs), med(bs)];
  const bg = toLab(...rgb);
  let far = 0;
  for (let k = 0; k < rs.length; k++) {
    const l = toLab(rs[k], gs[k], bs[k]);
    if (Math.hypot(l[0] - bg[0], l[1] - bg[1], l[2] - bg[2]) > 12) far++;
  }
  return { rgb, spread: far / rs.length };
}

/**
 * Colour key against a flat background (in place). Pixels within `inner` (Lab ΔE) of the background
 * become clear; pixels inside the logo stay solid; pixels on its edge (next to the background) get
 * alpha = how far they are from the background relative to the logo colour next to them (so
 * anti-aliasing becomes partial transparency, for any logo colour). Then edge decontamination
 * C = (C_obs − (1 − α)·BG) / α, so there is no dark or light halo. Returns the content box
 * (fractions), trimmed to non-transparent pixels plus 2% padding.
 */
export function keyFlatBackground(px: Pixels, bg: [number, number, number], inner = 8): Crop {
  const { data: d, width: W, height: H } = px;
  const bgl = toLab(...bg);
  const dist = new Float32Array(W * H);
  for (let k = 0; k < W * H; k++) {
    const l = toLab(d[k * 4], d[k * 4 + 1], d[k * 4 + 2]);
    dist[k] = Math.hypot(l[0] - bgl[0], l[1] - bgl[1], l[2] - bgl[2]);
  }
  const isBg = (x: number, y: number) => x < 0 || y < 0 || x >= W || y >= H || dist[y * W + x] < inner;
  let x0 = W;
  let y0 = H;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const k = y * W + x;
      const i = k * 4;
      if (dist[k] < inner) {
        d[i + 3] = 0;
        continue;
      }
      let alpha = 1;
      if (isBg(x - 1, y) || isBg(x + 1, y) || isBg(x, y - 1) || isBg(x, y + 1)) {
        // Edge: compare with the most logo-like pixel nearby.
        let fg = dist[k];
        for (let dy = -2; dy <= 2; dy++)
          for (let dx = -2; dx <= 2; dx++) {
            const xx = x + dx;
            const yy = y + dy;
            if (xx >= 0 && yy >= 0 && xx < W && yy < H) fg = Math.max(fg, dist[yy * W + xx]);
          }
        alpha = Math.min(1, Math.max(0, (dist[k] - inner * 0.5) / (fg - inner * 0.5)));
      }
      alpha *= d[i + 3] / 255;
      if (alpha <= 0.004) {
        d[i + 3] = 0;
        continue;
      }
      if (alpha < 0.999)
        for (let c = 0; c < 3; c++) d[i + c] = Math.min(255, Math.max(0, Math.round((d[i + c] - (1 - alpha) * bg[c]) / alpha)));
      d[i + 3] = Math.round(alpha * 255);
      if (alpha > 0.1) {
        x0 = Math.min(x0, x);
        y0 = Math.min(y0, y);
        x1 = Math.max(x1, x);
        y1 = Math.max(y1, y);
      }
    }
  if (x1 < 0) return { x: 0, y: 0, w: 1, h: 1 };
  const pad = 0.02 * Math.max(x1 - x0, y1 - y0);
  const bx0 = Math.max(0, x0 - pad);
  const by0 = Math.max(0, y0 - pad);
  const bx1 = Math.min(W, x1 + 1 + pad);
  const by1 = Math.min(H, y1 + 1 + pad);
  return { x: bx0 / W, y: by0 / H, w: (bx1 - bx0) / W, h: (by1 - by0) / H };
}

// --- Near-duplicates ---------------------------------------------------------------------------

/**
 * dHash of a 9×8 greyscale thumbnail (row-major): 64 bits as 16 hex digits. B&W edits, re-saves
 * and small crops of one photo land within a few bits of each other.
 */
export function dHash(grey9x8: ArrayLike<number>, deadZone = 0): string {
  // Neighbours closer than `deadZone` count as equal (0), so flat areas don't flip with compression noise.
  let bits = '';
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) bits += grey9x8[y * 9 + x] > grey9x8[y * 9 + x + 1] + deadZone ? '1' : '0';
  let hex = '';
  for (let k = 0; k < 64; k += 4) hex += parseInt(bits.slice(k, k + 4), 2).toString(16);
  return hex;
}

/** How far a neighbour difference must be from the dead-zone edge for its bit to be reliable (0–255 levels). */
export const HASH_MARGIN = 3;

/**
 * Which dHash bits are reliable (same bit order, 16 hex digits, 1 = reliable): the two neighbours are
 * clearly more, or clearly not more, than `deadZone` apart. A bit near the edge flips with a level or two
 * of decoding or resampling noise (hash-and-palette-ties-plan.md, part 1).
 */
export function dHashMask(grey9x8: ArrayLike<number>, deadZone = 0, margin = HASH_MARGIN): string {
  let bits = '';
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) bits += Math.abs(grey9x8[y * 9 + x] - grey9x8[y * 9 + x + 1] - deadZone) > margin ? '1' : '0';
  let hex = '';
  for (let k = 0; k < 64; k += 4) hex += parseInt(bits.slice(k, k + 4), 2).toString(16);
  return hex;
}

/** Below this many bits reliable in both photos, the hash can't tell (flat pictures): the grids decide. */
export const MIN_RELIABLE_BITS = 32;

const ones = (v: number) => {
  let n = 0;
  while (v) (n += v & 1), (v >>= 1);
  return n;
};

/**
 * Distance of two dHashes counted only over bits reliable in both, scaled to 64 bits; null when fewer
 * than MIN_RELIABLE_BITS are reliable. Without masks (older imports) every bit counts, as `hamming`.
 */
export function hashDistance(a: string, b: string, maskA?: string, maskB?: string): number | null {
  if (!maskA && !maskB) return hamming(a, b);
  let diff = 0;
  let reliable = 0;
  for (let k = 0; k < Math.min(a.length, b.length); k++) {
    const m = (maskA ? parseInt(maskA[k], 16) : 15) & (maskB ? parseInt(maskB[k], 16) : 15);
    reliable += ones(m);
    diff += ones((parseInt(a[k], 16) ^ parseInt(b[k], 16)) & m);
  }
  return reliable < MIN_RELIABLE_BITS ? null : (diff * 64) / reliable;
}

export function hamming(a: string, b: string): number {
  let n = 0;
  for (let k = 0; k < Math.min(a.length, b.length); k++) {
    let v = parseInt(a[k], 16) ^ parseInt(b[k], 16);
    while (v) (n += v & 1), (v >>= 1);
  }
  return n;
}

/** Photos at most this many bits apart are the same picture. */
export const DUP_BITS = 6;

/** Pearson correlation of two equal-length brightness grids (1 = same picture). */
export function gridCorrelation(a: ArrayLike<number>, b: ArrayLike<number>): number {
  const n = Math.min(a.length, b.length);
  if (!n) return 0;
  let ma = 0;
  let mb = 0;
  for (let k = 0; k < n; k++) (ma += a[k]), (mb += b[k]);
  ma /= n;
  mb /= n;
  let sab = 0;
  let saa = 0;
  let sbb = 0;
  for (let k = 0; k < n; k++) {
    const da = a[k] - ma;
    const db = b[k] - mb;
    sab += da * db;
    saa += da * da;
    sbb += db * db;
  }
  return saa && sbb ? sab / Math.sqrt(saa * sbb) : 0;
}

/** Brightness grids at least this correlated (and similar shape) confirm a hash match. */
export const DUP_GRID = 0.93;
/** When the hash can't tell (too few reliable bits), the grids alone must be this correlated. */
export const DUP_GRID_ALONE = 0.98;

/**
 * Groups near-duplicates. `items` in pool order with a quality score; in each group the best copy
 * (highest score; ties: first) is kept, the others are returned as duplicates of it. A match needs
 * close hashes, a similar shape (aspect within 10%) and, when given, correlated brightness grids:
 * simple pictures with big flat areas have near-empty hashes that would otherwise all look alike.
 */
export function duplicates<T extends { id: string; hash?: string; hashMask?: string; score: number; aspect?: number; grid?: number[] }>(items: T[]): { id: string; of: string }[] {
  const same = (a: T, b: T) => {
    if (a.aspect && b.aspect && Math.abs(a.aspect - b.aspect) / Math.max(a.aspect, b.aspect) >= 0.1) return false;
    const d = hashDistance(a.hash!, b.hash!, a.hashMask, b.hashMask);
    // Too few reliable bits (a flat picture): only very similar brightness grids say it's the same picture.
    if (d === null) return !!a.grid && !!b.grid && gridCorrelation(a.grid, b.grid) >= DUP_GRID_ALONE;
    return d <= DUP_BITS && (!a.grid || !b.grid || gridCorrelation(a.grid, b.grid) >= DUP_GRID);
  };
  const out: { id: string; of: string }[] = [];
  const taken = new Set<string>();
  for (const a of items) {
    if (!a.hash || taken.has(a.id)) continue;
    const group = items.filter((b) => b.hash && !taken.has(b.id) && (b === a || same(a, b)));
    if (group.length < 2) continue;
    const best = group.reduce((p, q) => (q.score > p.score ? q : p));
    for (const g of group) {
      taken.add(g.id);
      if (g.id !== best.id) out.push({ id: g.id, of: best.id });
    }
  }
  return out;
}
