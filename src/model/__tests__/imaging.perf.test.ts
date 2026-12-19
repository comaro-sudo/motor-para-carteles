/**
 * Timings of the pixel code the Rust port plan (docs/plans/performance/rust-port-plan.md, Tier 1) wants to move to a
 * Rust/WASM crate, measured before any port: `BENCH=1 npx vitest run src/model/__tests__/imaging.perf.test.ts`
 * (PowerShell: `$env:BENCH=1; npx vitest run …`).
 * Node's V8 is the same engine family as WebView2, so these are close to what the app pays.
 * Skipped in `npm test` (only runs with BENCH=1). Median of several runs, printed per case.
 */
import { describe, expect, it } from 'vitest';

const on = !!(globalThis as { process?: { env?: Record<string, string> } }).process?.env?.BENCH;
/** Median wall time (ms) of `runs` calls after one warm-up; printed so the numbers can be copied into the plan. */
function bench(name: string, fn: () => void, opts: { iterations?: number } = {}) {
  it(name, () => {
    fn();
    const runs = opts.iterations ?? 7;
    const t: number[] = [];
    for (let k = 0; k < runs; k++) {
      const t0 = performance.now();
      fn();
      t.push(performance.now() - t0);
    }
    t.sort((a, b) => a - b);
    const ms = t[Math.floor(runs / 2)];
    console.log(`BENCH ${name}: ${ms.toFixed(1)} ms`);
    expect(ms).toBeGreaterThan(0);
  }, 600000);
}
import { folds, grain, GRAIN_STRENGTH, paper } from '../effects/grit';
import { cutoutAlpha } from '../effects/cutout';
import { borderColour, flatEdgeCrop, hoverOverlay, keyFlatBackground, undarken } from '../imaging/clean';
import { alignTwin, detectScreenshotUi, detectTags, keyGradient, patchFill, repairTwin } from '../imaging/repair';
import { patchFillReference } from './patchFillReference';
import { initImagingWasm, runWasmCutoutAlpha, runWasmFolds, runWasmGrain, runWasmPaper, runWasmPatchFill } from '../../lib/imagingWasm';

/** A deterministic photo-like RGBA image: gradients plus noise. */
function photo(W: number, H: number) {
  const data = new Uint8ClampedArray(W * H * 4);
  let s = 12345;
  for (let i = 0; i < W * H; i++) {
    s = (s * 1103515245 + 12345) >>> 0;
    const x = i % W;
    const y = Math.floor(i / W);
    data[i * 4] = (x * 255) / W + (s & 15);
    data[i * 4 + 1] = (y * 255) / H + ((s >> 4) & 15);
    data[i * 4 + 2] = 128 + ((s >> 8) & 31);
    data[i * 4 + 3] = 255;
  }
  return { data, width: W, height: H };
}

/** FNV-1a of the pixels: the Rust prototype (crates/flyer-imaging) must print the same values. */
export function fnv(d: ArrayLike<number>): string {
  let h = 2166136261;
  for (let i = 0; i < d.length; i++) h = Math.imul(h ^ d[i], 16777619);
  return (h >>> 0).toString(16).padStart(8, '0');
}

describe('mirror floor faces: same pixels as Rust (crates/flyer-imaging `mirror_faces`)', () => {
  it('checksums for the three styles', async () => {
    const { mirrorFaces } = await import('../effects/mirrorFaces');
    const crop = { x: 0, y: -0.15, w: 1, h: 1.6 };
    const boxes = [
      { x: 0.1, y: 1.45, w: 0.12, h: 0.16 },
      { x: 0.6, y: 1.4, w: 0.1, h: 0.14 },
    ];
    const sums: Record<string, string> = {};
    for (const style of ['vhs-light', 'vhs-medium', 'blur-soft'] as const) {
      const p = photo(540, 720);
      mirrorFaces(p, crop, boxes, style, 987654321);
      sums[style] = fnv(p.data);
    }
    // Same values asserted in crates/flyer-imaging (tests::mirror_faces_same_as_typescript).
    expect(sums).toEqual({ 'vhs-light': MF_LIGHT, 'vhs-medium': MF_MEDIUM, 'blur-soft': MF_BLUR });
  });
});
describe('blurred photo sides: same pixels as Rust (crates/flyer-imaging `soft_fill`)', () => {
  it('checksum', async () => {
    const { softFill, SOFT_FILL_W } = await import('../effects/softFill');
    const p = photo(SOFT_FILL_W, 85);
    softFill(p);
    // Same value asserted in crates/flyer-imaging (tests::soft_fill_same_as_typescript).
    expect(fnv(p.data)).toBe('86543efc');
  });
});
const MF_LIGHT = '865a8b1f';
const MF_MEDIUM = '9c16bade';
const MF_BLUR = '46228640';

describe.skipIf(!on)('parity checksums (same inputs as the Rust prototype)', () => {
  it('prints checksums', () => {
    const g = photo(1080, 1440);
    grain(g, 1.4, GRAIN_STRENGTH, 7);
    const c = photo(1080, 1440);
    cutoutAlpha(c, mask(), { x: 0, y: 0, w: 1, h: 1 });
    const p = photo(1600, 1200);
    patchFill(p, [{ x: 0.45, y: 0.45, w: 0.1, h: 0.06 }]);
    console.log(`PARITY photo ${fnv(photo(1080, 1440).data)} grain ${fnv(g.data)} cutout ${fnv(c.data)} patch ${fnv(p.data)}`);
  });
});

const mask = () => {
  const data = new Uint8Array(320 * 320);
  for (let y = 0; y < 320; y++) for (let x = 0; x < 320; x++) data[y * 320 + x] = (x - 160) ** 2 + (y - 170) ** 2 < 110 ** 2 ? 255 : 0;
  return { data, width: 320, height: 320 };
};

describe.skipIf(!on)('export size 1080 × 1440 (one flyer PNG)', () => {
  bench('grain', () => grain(photo(1080, 1440), 1.4, GRAIN_STRENGTH, 7));
  bench('paper + folds', () => {
    const p = photo(1080, 1440);
    paper(p, 7);
    folds(p, 7);
  });
  bench('cut-out alpha with guided-filter refine', () => cutoutAlpha(photo(1080, 1440), mask(), { x: 0, y: 0, w: 1, h: 1 }));
  bench('baseline: make the test image only', () => void photo(1080, 1440));
});

describe.skipIf(!on)('thumbnail 270 × 360 (gallery card)', () => {
  bench('grain', () => grain(photo(270, 360), 0.35, GRAIN_STRENGTH, 7));
  bench('cut-out alpha with refine', () => cutoutAlpha(photo(270, 360), mask(), { x: 0, y: 0, w: 1, h: 1 }));
});

describe.skipIf(!on)('clean-up (once per imported photo, 1600 × 1200)', () => {
  bench('patch fill, a 160 × 72 px tag', () => patchFill(photo(1600, 1200), [{ x: 0.45, y: 0.45, w: 0.1, h: 0.06 }]), { iterations: 3 });
  bench('key flat background (logo)', () => {
    const p = photo(1600, 1200);
    keyFlatBackground(p, [255, 255, 255]);
  });
});

// WebAssembly build (public/wasm/flyer_imaging.wasm, added 2026-12-12), timed the way the app calls it:
// pixels copied into WASM memory and back included. Same inputs and baseline as above.
describe.skipIf(!on)('WebAssembly, same cases', () => {
  it('loads', async () => {
    const fsMod = 'node:fs';
    const { readFileSync } = (await import(/* @vite-ignore */ fsMod)) as { readFileSync(p: string): Uint8Array };
    expect(await initImagingWasm(readFileSync('public/wasm/flyer_imaging.wasm'))).toBe(true);
  });
  bench('WASM grain 1080 × 1440', () => void runWasmGrain(photo(1080, 1440), 1.4, GRAIN_STRENGTH, 7));
  bench('WASM paper + folds 1080 × 1440', () => {
    const p = photo(1080, 1440);
    runWasmPaper(p, 7);
    runWasmFolds(p, 7);
  });
  bench('WASM cut-out alpha with refine 1080 × 1440', () => void runWasmCutoutAlpha(photo(1080, 1440), mask(), { x: 0, y: 0, w: 1, h: 1 }));
  bench('WASM cut-out alpha with refine 270 × 360', () => void runWasmCutoutAlpha(photo(270, 360), mask(), { x: 0, y: 0, w: 1, h: 1 }));
  bench('WASM patch fill, a 160 × 72 px tag', () => void runWasmPatchFill(photo(1600, 1200), [{ x: 0.45, y: 0.45, w: 0.1, h: 0.06 }]), { iterations: 3 });
  it('same pixels as TypeScript', () => {
    const a = photo(1080, 1440);
    const b = photo(1080, 1440);
    paper(a, 7);
    folds(a, 7);
    runWasmPaper(b, 7);
    runWasmFolds(b, 7);
    const c = photo(1600, 1200);
    const d = photo(1600, 1200);
    patchFill(c, [{ x: 0.45, y: 0.45, w: 0.1, h: 0.06 }]);
    runWasmPatchFill(d, [{ x: 0.45, y: 0.45, w: 0.1, h: 0.06 }]);
    expect([fnv(b.data), fnv(d.data)]).toEqual([fnv(a.data), fnv(c.data)]);
  });
});

// Clean-up steps not timed before (2026-12-12, "time the un-measured clean-up steps"): which are slow
// enough to be worth a Rust/WASM port? Same photo-like test image; the donor is the same picture.
describe.skipIf(!on)('clean-up, not timed before (1600 × 1200)', () => {
  const tag = [{ x: 0.45, y: 0.45, w: 0.1, h: 0.06 }];
  bench('align duplicate (alignTwin)', () => void alignTwin(photo(1600, 1200), photo(1600, 1200), tag), { iterations: 3 });
  bench('repair from duplicate (repairTwin)', () => repairTwin(photo(1600, 1200), photo(1600, 1200), tag), { iterations: 3 });
  bench('remove gradient background (keyGradient)', () => keyGradient(photo(1600, 1200)));
  bench('find tags (detectTags)', () => void detectTags(photo(1600, 1200)));
  bench('find screenshot UI (detectScreenshotUi)', () => void detectScreenshotUi(photo(1600, 1200)));
  bench('flat edge strips (flatEdgeCrop)', () => void flatEdgeCrop(photo(1600, 1200)));
  bench('Instagram hover overlay (hoverOverlay)', () => void hoverOverlay(photo(1600, 1200)));
  bench('undo hover darkening (undarken)', () => undarken(photo(1600, 1200)));
  bench('border colour (borderColour)', () => void borderColour(photo(1600, 1200)));
  bench('baseline: make the 1600 × 1200 test image only', () => void photo(1600, 1200));
});

// Track 5 (2026-12-13): the faster patch fill vs the old one (same pixels: patchFill.test.ts).
describe.skipIf(!on)('patch fill, old vs new (1600 × 1200)', () => {
  const tag = [{ x: 0.45, y: 0.45, w: 0.1, h: 0.06 }];
  const big = [{ x: 0.3, y: 0.3, w: 0.2, h: 0.15 }];
  bench('old TS, 160 × 72 tag', () => patchFillReference(photo(1600, 1200), tag), { iterations: 3 });
  bench('new TS, 160 × 72 tag', () => patchFill(photo(1600, 1200), tag), { iterations: 3 });
  bench('new WASM, 160 × 72 tag', () => void runWasmPatchFill(photo(1600, 1200), tag), { iterations: 3 });
  bench('old TS, 320 × 180 area', () => patchFillReference(photo(1600, 1200), big), { iterations: 1 });
  bench('new TS, 320 × 180 area', () => patchFill(photo(1600, 1200), big), { iterations: 3 });
  bench('new WASM, 320 × 180 area', () => void runWasmPatchFill(photo(1600, 1200), big), { iterations: 3 });
});

