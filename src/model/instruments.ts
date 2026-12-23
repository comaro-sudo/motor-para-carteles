/**
 * Instruments and who plays them (face-detection-plan.md §2.4d; the user's idea for crowd photos, §4 Q4).
 * D-FINE small, trained on Objects365 (8-bit, 11 MB, Apache-2.0) finds guitars (bass too), mics, drums and more
 * at import; the pose model's heads and hands (model/heads.ts) say who holds them.
 *
 * Crowd rule: on a photo with many people where someone holds a guitar or sings into a mic, faces and heads
 * much smaller than the players' are the crowd, not members. Members holding nothing stay (they are the
 * players' size). It only removes people, and does nothing on photos without instruments. Pure, unit-tested.
 */
import type { Asset, Crop, Head, Instrument } from './types';

/** D-FINE input: the photo stretched to 640 × 640, RGB 0–1 (no mean/std). */
export const INSTR_SIZE = 640;
/** Objects365 class index → kind. ("Keyboard" there is a computer keyboard, so it's left out.) */
export const INSTRUMENT_CLASSES: Readonly<Record<number, string>> = {
  32: 'mic', 54: 'drum', 60: 'guitar', 68: 'cymbal', 143: 'piano', 185: 'violin', 225: 'sax',
  230: 'cello', 246: 'trumpet', 256: 'flute', 271: 'trombone', 316: 'tuba',
};
/** Instruments kept (stored) from this score up. */
export const INSTRUMENT_SCORE = 0.4;
/** Only these, this sure, are held by a player for the crowd rule (cymbals in a corner read as guitars at 0.44). */
const SURE: Readonly<Record<string, number>> = { guitar: 0.5, mic: 0.4, violin: 0.5, sax: 0.5, cello: 0.5, trumpet: 0.5, flute: 0.5, trombone: 0.5, tuba: 0.5 };
/** The crowd rule needs at least this many people (faces plus faceless member heads). */
export const CROWD_PEOPLE = 6;
/** Faces / heads below this share of the players' size are the crowd. */
export const CROWD_SHARE = 0.5;
/** Face width ÷ head width, for players whose face wasn't found (IMPERIO: 0.056 / 0.098). */
const FACE_PER_HEAD = 0.6;
const MAX_INSTRUMENTS = 20;

/** RGBA pixels of the 640 × 640 stretched photo → the model's 1×3×640×640 RGB floats (0–1). */
export function instrumentTensor(rgba: Uint8ClampedArray | Uint8Array): Float32Array {
  const n = INSTR_SIZE * INSTR_SIZE;
  const out = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) {
    out[i] = rgba[i * 4] / 255;
    out[n + i] = rgba[i * 4 + 1] / 255;
    out[2 * n + i] = rgba[i * 4 + 2] / 255;
  }
  return out;
}

const r3 = (v: number) => Math.round(v * 1000) / 1000;

function iou(a: Crop, b: Crop): number {
  const ix = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
  const iy = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  const i = ix * iy;
  return i / Math.max(1e-9, a.w * a.h + b.w * b.h - i);
}

/**
 * Instruments (boxes in fractions of the photo, rounded to 0.001; scores to 0.01; surest first) from D-FINE's
 * outputs: `logits` q × c (before the sigmoid) and `boxes` q × 4 (cx, cy, w, h, fractions). The same kind found
 * twice in one place is kept once.
 */
export function instrumentsFromDetector(logits: ArrayLike<number>, boxes: ArrayLike<number>, q: number, c: number): Instrument[] {
  const found: Instrument[] = [];
  for (let i = 0; i < q; i++)
    for (const k in INSTRUMENT_CLASSES) {
      const score = 1 / (1 + Math.exp(-logits[i * c + +k]));
      if (!(score >= INSTRUMENT_SCORE)) continue;
      const [cx, cy, w, h] = [boxes[i * 4], boxes[i * 4 + 1], boxes[i * 4 + 2], boxes[i * 4 + 3]];
      const x0 = Math.max(0, cx - w / 2);
      const y0 = Math.max(0, cy - h / 2);
      const x1 = Math.min(1, cx + w / 2);
      const y1 = Math.min(1, cy + h / 2);
      if (x1 - x0 < 0.005 || y1 - y0 < 0.005) continue;
      found.push({ kind: INSTRUMENT_CLASSES[+k], score: Math.round(score * 100) / 100, box: { x: r3(x0), y: r3(y0), w: r3(x1 - x0), h: r3(y1 - y0) } });
    }
  found.sort((a, b) => b.score - a.score || a.box.x - b.box.x || a.box.y - b.box.y);
  const keep: Instrument[] = [];
  for (const f of found) {
    if (keep.some((k) => k.kind === f.kind && iou(k.box, f.box) > 0.5)) continue;
    keep.push(f);
    if (keep.length >= MAX_INSTRUMENTS) break;
  }
  return keep;
}

/** The same instruments with their boxes moved (e.g. into a `_mirrors` copy, like its faces). */
export function moveInstruments(list: Instrument[], move: (boxes: Crop[]) => Crop[]): Instrument[] {
  const boxes = move(list.map((i) => i.box));
  return list.map((i, n) => ({ ...i, box: boxes[n] }));
}

const inside = (p: [number, number], b: Crop, grow: number) =>
  p[0] >= b.x - b.w * grow && p[0] <= b.x + b.w * (1 + grow) && p[1] >= b.y - b.h * grow && p[1] <= b.y + b.h * (1 + grow);

/**
 * The heads holding a guitar, horn or mic (each instrument goes to one head). `aspect` = height ÷ width, so
 * distances are measured in the same units both ways. With hands (wrists from the pose model): a hand on it.
 * Without (heads saved before 2026-12-23): the head just above it. A mic: at the mouth or in a hand.
 */
export function instrumentHolders(heads: Head[], instruments: Instrument[], aspect = 1): Head[] {
  const out = new Set<Head>();
  for (const ins of instruments) {
    if (!(ins.score >= (SURE[ins.kind] ?? 2))) continue;
    const b = ins.box;
    let best: Head | undefined;
    let bestD = Infinity;
    for (const h of heads) {
      const hb = h.box;
      const hw = hb.w;
      const hands = h.hands ?? [];
      const hcx = hb.x + hb.w / 2;
      if (ins.kind === 'mic') {
        const mc: [number, number] = [b.x + b.w / 2, b.y + b.h / 2];
        const mouth: [number, number] = [hcx, hb.y + hb.h * 0.75];
        const d = Math.min(...[mouth, ...hands].map((p) => Math.hypot(mc[0] - p[0], (mc[1] - p[1]) * aspect)));
        if (d < hw * 1.2 && d < bestD) [best, bestD] = [h, d];
      } else if (hands.length) {
        const n = hands.filter((p) => inside(p, b, 0.1)).length;
        if (!n) continue;
        const d = -n * 1e6 + Math.hypot(hcx - (b.x + b.w / 2), (hb.y + hb.h - b.y) * aspect);
        if (d < bestD) [best, bestD] = [h, d];
      } else if (!h.hands) {
        // No hands saved: the head sits just above the instrument, over it sideways.
        const gap = (b.y - (hb.y + hb.h)) * aspect;
        if (hcx < b.x - hw || hcx > b.x + b.w + hw || gap > hw * 2 || hb.y + hb.h / 2 > b.y + b.h / 2) continue;
        const d = Math.abs(hcx - (b.x + b.w / 2)) + Math.max(0, gap);
        if (d < bestD) [best, bestD] = [h, d];
      }
    }
    if (best) out.add(best);
  }
  return heads.filter((h) => out.has(h));
}

/**
 * Crowd rule switch: on since the user OK'd the before/after flyers (2026-12-23). Off, members are guessed
 * without it (imports store `analysis.instruments` either way).
 */
let crowdOn = true;
export function setCrowdRule(on: boolean): void {
  crowdOn = on;
}
export function crowdRuleEnabled(): boolean {
  return crowdOn;
}

const lowMedian = (v: number[]) => [...v].sort((p, q) => p - q)[Math.floor((v.length - 1) / 2)];
const centreIn = (f: Crop, b: Crop) => {
  const cx = f.x + f.w / 2;
  const cy = f.y + f.h / 2;
  return cx >= b.x && cx <= b.x + b.w && cy >= b.y && cy <= b.y + b.h;
};

/**
 * Smallest member face and head width (photo fractions) on a crowd photo, or null when the rule doesn't apply:
 * switch off, faces picked by the user, no sure player, or fewer than `CROWD_PEOPLE` people. The size is half
 * the players' (lower) median: the smaller player decides, so a member further back is kept.
 */
export function crowdLimits(a: Asset | undefined, extraHeadCount = 0): { face: number; head: number } | null {
  const an = a?.analysis;
  if (!crowdOn || !an?.instruments?.length || !an.heads?.length || an.facesManual) return null;
  const faces = an.faces ?? [];
  if (faces.length + extraHeadCount < CROWD_PEOPLE) return null;
  const players = instrumentHolders(an.heads, an.instruments, a?.aspect ?? 1);
  if (!players.length) return null;
  const head = lowMedian(players.map((h) => h.box.w));
  const playerFaces = players.flatMap((h) => faces.filter((f) => centreIn(f, h.box)).slice(0, 1));
  const face = playerFaces.length ? lowMedian(playerFaces.map((f) => f.w)) : head * FACE_PER_HEAD;
  return { face: face * CROWD_SHARE, head: head * CROWD_SHARE };
}

/** The photo's faces the crowd rule sets aside (people, but not members); empty when it doesn't apply. */
export function crowdFaces(a: Asset | undefined, extraHeadCount = 0): Crop[] {
  const faces = a?.analysis?.faces ?? [];
  const kept = withoutCrowd(faces, a, extraHeadCount);
  return kept.length === faces.length ? [] : faces.filter((f) => !kept.includes(f));
}

/** `faces` without the crowd (see `crowdLimits`); never empties the list. */
export function withoutCrowd(faces: Crop[], a: Asset | undefined, extraHeadCount = 0): Crop[] {
  const lim = crowdLimits(a, extraHeadCount);
  if (!lim) return faces;
  const kept = faces.filter((f) => f.w >= lim.face);
  return kept.length ? kept : faces;
}
