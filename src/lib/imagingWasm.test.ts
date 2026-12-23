import { beforeAll, describe, expect, it } from 'vitest';
import { cutoutAlpha, type MaskPixels } from '../model/effects/cutout';
import { folds, grain, paper } from '../model/effects/grit';
import { keyFlatBackground, undarken } from '../model/imaging/clean';
import { keyGradient, patchFill } from '../model/imaging/repair';
import type { Crop } from '../model/types';
import {
  initImagingWasm,
  isImagingWasmReady,
  runWasmCutoutAlpha,
  runWasmFolds,
  runWasmGrain,
  runWasmKeyFlatBackground,
  runWasmKeyGradient,
  runWasmPaper,
  runWasmPatchFill,
  runWasmSnap,
  runWasmUndarken,
  type PixelsLike,
} from './imagingWasm';
import { setRustAb } from './rustAb';
import { newDoc } from '../model/doc';
import { snap, snapTargets } from '../model/snap';

function makePhoto(width: number, height: number): PixelsLike {
  const data = new Uint8ClampedArray(width * height * 4);
  let s = 12345;
  for (let i = 0; i < width * height; i++) {
    s = (s * 1103515245 + 12345) >>> 0;
    const x = i % width;
    const y = (i / width) | 0;
    data[i * 4] = (x * 255) / width + (s & 15);
    data[i * 4 + 1] = (y * 255) / height + ((s >> 4) & 15);
    data[i * 4 + 2] = 128 + ((s >> 8) & 31);
    data[i * 4 + 3] = 255;
  }
  return { width, height, data };
}

function makeMask(width = 128, height = 128): MaskPixels {
  const data = new Uint8Array(width * height);
  const cx = width * 0.5;
  const cy = height * 0.53;
  const r2 = (width * 0.34) ** 2;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if ((x - cx) ** 2 + (y - cy) ** 2 < r2) data[y * width + x] = 255;
    }
  }
  return { width, height, data };
}

function clonePixels(p: PixelsLike): PixelsLike {
  return { width: p.width, height: p.height, data: new Uint8ClampedArray(p.data) };
}

describe('imagingWasm', () => {
  beforeAll(async () => {
    setRustAb({ wasm: true, wasmGrit: true, wasmClean: true });
    const fsMod = 'node:fs';
    const { readFileSync } = (await import(/* @vite-ignore */ fsMod)) as {
      readFileSync(path: string): Uint8Array;
    };
    const bytes = readFileSync('public/wasm/flyer_imaging.wasm');
    const ok = await initImagingWasm(bytes);
    expect(ok).toBe(true);
    expect(isImagingWasmReady()).toBe(true);
  });

  it('matches TypeScript grain bit-for-bit', () => {
    const tsImg = makePhoto(180, 240);
    const wasmImg = clonePixels(tsImg);
    grain(tsImg, 1.4, 0.09, 7);
    expect(runWasmGrain(wasmImg, 1.4, 0.09, 7)).toBe(true);
    expect(wasmImg.data).toEqual(tsImg.data);
  });

  it('matches TypeScript paper bit-for-bit', () => {
    const tsImg = makePhoto(180, 240);
    const wasmImg = clonePixels(tsImg);
    paper(tsImg, 11);
    expect(runWasmPaper(wasmImg, 11)).toBe(true);
    expect(wasmImg.data).toEqual(tsImg.data);
  });

  it('matches TypeScript folds bit-for-bit', () => {
    const tsImg = makePhoto(180, 240);
    const wasmImg = clonePixels(tsImg);
    folds(tsImg, 11);
    expect(runWasmFolds(wasmImg, 11)).toBe(true);
    expect(wasmImg.data).toEqual(tsImg.data);
  });

  it('matches TypeScript paper + folds bit-for-bit', () => {
    const tsImg = makePhoto(180, 240);
    const wasmImg = clonePixels(tsImg);
    paper(tsImg, 42);
    folds(tsImg, 42);
    expect(runWasmPaper(wasmImg, 42)).toBe(true);
    expect(runWasmFolds(wasmImg, 42)).toBe(true);
    expect(wasmImg.data).toEqual(tsImg.data);
  });

  it('matches TypeScript cutoutAlpha bit-for-bit (refined and unrefined)', () => {
    const mask = makeMask();
    const crop: Crop = { x: 0.1, y: 0.05, w: 0.8, h: 0.85 };

    const tsRefined = makePhoto(180, 240);
    const wasmRefined = clonePixels(tsRefined);
    cutoutAlpha(tsRefined, mask, crop, { refine: true, lo: 0.3, hi: 0.7 });
    expect(runWasmCutoutAlpha(wasmRefined, mask, crop, true, 0.3, 0.7)).toBe(true);
    expect(wasmRefined.data).toEqual(tsRefined.data);

    const tsRaw = makePhoto(180, 240);
    const wasmRaw = clonePixels(tsRaw);
    cutoutAlpha(tsRaw, mask, crop, { refine: false, lo: 0.25, hi: 0.75 });
    expect(runWasmCutoutAlpha(wasmRaw, mask, crop, false, 0.25, 0.75)).toBe(true);
    expect(wasmRaw.data).toEqual(tsRaw.data);
  });

  it('matches TypeScript patchFill bit-for-bit and preserves error messages', () => {
    const boxes: Crop[] = [{ x: 0.4, y: 0.4, w: 0.12, h: 0.08 }];
    const tsImg = makePhoto(160, 120);
    const wasmImg = clonePixels(tsImg);
    patchFill(tsImg, boxes);
    expect(runWasmPatchFill(wasmImg, boxes)).toBe(true);
    expect(wasmImg.data).toEqual(tsImg.data);

    const tooBig = makePhoto(80, 80);
    expect(() => runWasmPatchFill(tooBig, [{ x: 0.1, y: 0.1, w: 0.8, h: 0.8 }])).toThrow(
      'Select a smaller repair region (under 30% of the image).',
    );
  });

  it('matches TypeScript undarken bit-for-bit', () => {
    const keep: Crop = { x: 0.3, y: 0.45, w: 0.4, h: 0.1 };
    const tsImg = makePhoto(180, 240);
    const wasmImg = clonePixels(tsImg);
    undarken(tsImg, keep);
    expect(runWasmUndarken(wasmImg, keep)).toBe(true);
    expect(wasmImg.data).toEqual(tsImg.data);
  });

  it('matches TypeScript keyFlatBackground bit-for-bit', () => {
    const tsImg = makePhoto(180, 240);
    // Paint a dark border + bright centred logo shape so edges exercise decontamination.
    for (let y = 0; y < 240; y++) {
      for (let x = 0; x < 180; x++) {
        const i = (y * 180 + x) * 4;
        const inLogo = x >= 40 && x < 140 && y >= 70 && y < 170;
        if (!inLogo) {
          tsImg.data[i] = 12;
          tsImg.data[i + 1] = 14;
          tsImg.data[i + 2] = 16;
          tsImg.data[i + 3] = 255;
        }
      }
    }
    const wasmImg = clonePixels(tsImg);
    const tsBox = keyFlatBackground(tsImg, [12, 14, 16]);
    const wasmBox = runWasmKeyFlatBackground(wasmImg, [12, 14, 16]);
    expect(wasmBox).not.toBeNull();
    expect(wasmImg.data).toEqual(tsImg.data);
    expect(wasmBox!.x).toBeCloseTo(tsBox.x, 12);
    expect(wasmBox!.y).toBeCloseTo(tsBox.y, 12);
    expect(wasmBox!.w).toBeCloseTo(tsBox.w, 12);
    expect(wasmBox!.h).toBeCloseTo(tsBox.h, 12);
  });

  it('matches TypeScript keyGradient bit-for-bit', () => {
    const tsImg = makePhoto(180, 240);
    const wasmImg = clonePixels(tsImg);
    keyGradient(tsImg, 35);
    expect(runWasmKeyGradient(wasmImg, 35)).toBe(true);
    expect(wasmImg.data).toEqual(tsImg.data);
  });
});

describe('snapping in WebAssembly (Rust UI stage U2)', () => {
  beforeAll(async () => {
    const fsMod = 'node:fs';
    const { readFileSync } = (await import(/* @vite-ignore */ fsMod)) as { readFileSync(path: string): Uint8Array };
    expect(await initImagingWasm(readFileSync('public/wasm/flyer_imaging.wasm'))).toBe(true);
  });

  it('gives the same moves and guides as snap.ts, bit for bit, on 20 000 drag frames', () => {
    let s = 987654321;
    const rnd = () => ((s = (s * 1103515245 + 12345) >>> 0) / 2 ** 32);
    const boards = [newDoc().artboard, { ...newDoc().artboard, width: 1080, height: 1920, bleed: 18 }];
    let snapped = 0;
    for (let k = 0; k < 20000; k++) {
      const ab = boards[k % 2];
      // Whole px, half px and odd fractions, so exact ties and threshold edges both come up.
      const v = (max: number) => (k % 3 === 0 ? Math.round(rnd() * max) : k % 3 === 1 ? Math.round(rnd() * max * 2) / 2 : rnd() * max);
      const others = Array.from({ length: Math.floor(rnd() * 12) }, () => ({ x: v(1000), y: v(1800), w: v(500) + 1, h: v(300) + 1 }));
      const moving = { x: v(1000), y: v(1800), w: v(600) + 1, h: v(300) + 1 };
      const threshold = [6, 3, 12, 6 / 0.37][k % 4];
      const ts = snap(moving, snapTargets(ab, others), threshold);
      const rs = runWasmSnap(ab, moving, others, threshold, true);
      expect(rs).not.toBeNull();
      if (!Object.is(rs!.dx, ts.dx) || !Object.is(rs!.dy, ts.dy)) expect({ k, rs }).toEqual({ k, rs: ts });
      expect(rs!.guidesX).toEqual(ts.guidesX);
      expect(rs!.guidesY).toEqual(ts.guidesY);
      if (ts.guidesX.length || ts.guidesY.length) snapped++;
    }
    expect(snapped).toBeGreaterThan(5000);
  });

  it('stays off unless the switch is on', () => {
    setRustAb({ wasmSnap: false });
    expect(runWasmSnap(newDoc().artboard, { x: 0, y: 0, w: 1, h: 1 }, [], 6)).toBeNull();
  });
});
