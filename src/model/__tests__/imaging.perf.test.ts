/**
 * Timings of the pixel code the Rust port plan (docs/rust-port-plan.md, Tier 1) wants to move to a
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
import { keyFlatBackground } from '../imaging/clean';
import { patchFill } from '../imaging/repair';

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
