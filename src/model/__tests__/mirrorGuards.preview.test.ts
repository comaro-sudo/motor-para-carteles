/**
 * Preview for docs/plans/mirror/mirror-guards-plan.md (not wired into the engine): reads a saved project,
 * and for every photo frame in it compares today's crop with what `safeMirrorCrop3x3` would do.
 * Writes `cases.json` for `scripts/preview/mirror-preview.py`, which draws the before/after sheets.
 *
 *   $env:MIRROR_PREVIEW='reference/test-shows/braille/output/braille.flyer'; npx vitest run mirrorGuards.preview
 *   python scripts/preview/mirror-preview.py reference/test-shows/braille/output/braille.flyer
 */
import { describe, expect, it } from 'vitest';
import {
  cropCutsBand,
  cropNeedsMirror,
  facesFit,
  floorBlurBoxes,
  memberFaces,
  mirrorCoordSafe,
  mirrorShowsCopies,
  safeMirrorCrop3x3,
  subjectTop,
} from '../mirror';
import { coverCrop } from '../templates/common';
import type { Asset, Crop } from '../types';

// Node-only test: no @types/node in the model's tsconfig, so read env and fs without static imports.
const file = (globalThis as { process?: { env?: Record<string, string> } }).process?.env?.MIRROR_PREVIEW;
type Fs = {
  readFileSync(p: string, enc: 'utf8'): string;
  writeFileSync(p: string, s: string): void;
  mkdirSync(p: string, o: { recursive: boolean }): void;
};
const dirname = (p: string) => p.replace(/[\\/][^\\/]*$/, '');
const join = (...parts: string[]) => parts.join('/');

interface El { type: string; bind?: string; assetId: string; aspect?: number; crop?: Crop; mirrorPad?: boolean }

describe.skipIf(!file)('mirror guards preview on a real project', () => {
  it('writes cases.json', async () => {
    const fsMod = 'node:fs';
    const { readFileSync, writeFileSync, mkdirSync } = (await import(/* @vite-ignore */ fsMod)) as Fs;
    const p = JSON.parse(readFileSync(file!, 'utf8')) as {
      assets: Record<string, Asset>;
      variants: { id: string; elements: El[] }[];
    };
    type Case = {
      key: string; assetId: string; name: string; frameAspect: number; flyers: string[];
      old: Crop; oldMirror: boolean; oldCopies: boolean; oldOutside: boolean; oldCuts: boolean;
      next: Crop; nextMirror: boolean; nextCuts: boolean; status: string; faces: Crop[]; blur: Crop[];
    };
    const cases = new Map<string, Case>();
    for (const v of p.variants)
      for (const e of v.elements) {
        if (e.type !== 'image' || !(e.bind === 'mainPhoto' || e.bind?.startsWith('photo:'))) continue;
        const a = p.assets[e.assetId];
        if (!a || a.mirrorOf || !e.crop || !e.aspect) continue;
        const faces = memberFaces(a.analysis?.faces, a);
        const old = e.crop;
        const key = `${a.id}|${e.aspect.toFixed(4)}|${[old.x, old.y, old.w, old.h].map((n) => n.toFixed(4)).join(',')}`;
        const known = cases.get(key);
        if (known) { known.flyers.push(v.id); continue; }
        const oldMirror = !!e.mirrorPad && cropNeedsMirror(old);
        // New rule: one trigger for both directions, then the guarded mirror; refused → the normal crop.
        let next = old;
        let nextMirror = false;
        const base = oldMirror ? coverCrop(a.aspect, e.aspect, faces) : old;
        let blur: Crop[] = [];
        if (oldMirror || cropCutsBand(a, e.aspect, base)) {
          // The user's choice (2026-12-13): face copies in the floor reflection are blurred, not refused.
          const safe = safeMirrorCrop3x3(a.aspect, e.aspect, faces, subjectTop(a), { blurFloor: true });
          next = safe ?? base;
          nextMirror = !!safe && cropNeedsMirror(safe);
          if (safe) blur = floorBlurBoxes(safe, faces);
        }
        const cuts = (c: Crop) => faces.length > 0 && !facesFit(c, faces);
        const oldCopies = oldMirror && mirrorShowsCopies(old, faces);
        const oldOutside = oldMirror && !mirrorCoordSafe(old);
        const same = ['x', 'y', 'w', 'h'].every((k) => Math.abs(old[k as keyof Crop] - next[k as keyof Crop]) < 0.003) && oldMirror === nextMirror;
        const status = same && blur.length
          ? 'same crop, floor faces blurred'
          : same
          ? 'same'
          : oldMirror && !nextMirror
            ? (cuts(next) ? 'refused (batch skips it)' : 'no mirror needed')
            : !oldMirror && nextMirror
              ? 'new mirror'
              : 'moved';
        cases.set(key, {
          key, assetId: a.id, name: a.name, frameAspect: e.aspect, flyers: [v.id],
          old, oldMirror, oldCopies, oldOutside, oldCuts: cuts(old),
          next, nextMirror, nextCuts: cuts(next), status, faces, blur,
        });
      }
    const list = [...cases.values()];
    const out = join(dirname(file!), 'mirror-guards-preview');
    mkdirSync(out, { recursive: true });
    writeFileSync(join(out, 'cases.json'), JSON.stringify(list, null, 1));
    const count = (s: string) => list.filter((c) => c.status === s).length;
    const summary = {
      frames: list.length,
      flyers: list.reduce((n, c) => n + c.flyers.length, 0),
      oldMirrored: list.filter((c) => c.oldMirror).length,
      oldShowsCopies: list.filter((c) => c.oldCopies).length,
      oldLeavesGrid: list.filter((c) => c.oldOutside).length,
      same: count('same'),
      sameCropBlurred: count('same crop, floor faces blurred'),
      blurredFrames: list.filter((c) => c.blur.length).length,
      moved: count('moved'),
      refused: count('refused (batch skips it)'),
      noMirrorNeeded: count('no mirror needed'),
      newMirror: count('new mirror'),
    };
    writeFileSync(join(out, 'summary.json'), JSON.stringify(summary, null, 1));
    console.log(summary);
    expect(list.length).toBeGreaterThan(0);
  }, 120000);
});
