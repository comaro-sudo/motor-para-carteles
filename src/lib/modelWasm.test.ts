/**
 * U3 identity tests: the Rust model (crates/flyer-model, as WebAssembly) against the TypeScript, byte for byte.
 * Uses every BRAILLE project in reference/test-shows/ when present (git-ignored), plus generated inputs.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { contrast, hexToHsl, luminance, shade, textOn } from '../model/color';
import { parseProject, serializeProject } from '../model/doc';
import type { Asset, ProjectFile, Variant } from '../model/types';
import { initModelWasm, wasmJsonRoundtrip, wasmMathCheck, wasmParseProject, wasmSerializeProject } from './modelWasm';

type Fs = { readFileSync(p: string, enc?: string): string | Uint8Array; readdirSync(p: string, o?: object): unknown[]; existsSync(p: string): boolean };
let fs: Fs;
let projects: string[] = [];

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Random JSON with the awkward parts: number magnitudes, escapes, index-like and repeated keys. */
function randomJson(r: () => number, depth = 0): unknown {
  const k = r();
  if (depth > 3 || k < 0.35) {
    const t = r();
    if (t < 0.4) {
      const mag = Math.floor(r() * 50) - 25;
      const v = (r() - 0.5) * 10 ** mag;
      return t < 0.1 ? Math.round(v) : v;
    }
    if (t < 0.7) return ['', 'a"b', 'c\\d', 'tab\there', 'nl\n', '\u0001\u001f', 'é漢😀', '\u2028', '</script>'][Math.floor(r() * 9)] + Math.floor(r() * 100);
    return [true, false, null][Math.floor(r() * 3)];
  }
  if (k < 0.6) return Array.from({ length: Math.floor(r() * 5) }, () => randomJson(r, depth + 1));
  const o: Record<string, unknown> = {};
  for (let i = 0; i < Math.floor(r() * 6); i++) {
    const key = ['10', '2', '0', '01', 'b', 'a', '-1', '4294967295', '4294967294', 'x y'][Math.floor(r() * 10)];
    o[key] = randomJson(r, depth + 1);
  }
  return o;
}

describe('Rust model (U3) gives the same bytes as the TypeScript', () => {
  beforeAll(async () => {
    const mod = 'node:fs';
    fs = (await import(/* @vite-ignore */ mod)) as unknown as Fs;
    expect(await initModelWasm(fs.readFileSync('public/wasm/flyer_model.wasm') as Uint8Array)).toBe(true);
    const walk = (d: string): string[] =>
      fs.existsSync(d)
        ? (fs.readdirSync(d, { withFileTypes: true }) as { name: string; isDirectory(): boolean }[]).flatMap((e) =>
            e.isDirectory() ? walk(`${d}/${e.name}`) : e.name.endsWith('.flyer') ? [`${d}/${e.name}`] : [],
          )
        : [];
    projects = walk('reference/test-shows');
  });

  it('JSON: 3000 random documents round-trip like JSON.stringify(JSON.parse(x))', () => {
    const r = rng(7);
    for (let i = 0; i < 3000; i++) {
      const text = JSON.stringify(randomJson(r));
      expect(wasmJsonRoundtrip(text)).toBe(JSON.stringify(JSON.parse(text)));
    }
    // Spacing, escapes and repeated keys that JSON.stringify never writes but JSON.parse reads.
    for (const text of [' { "b" : 1 , "a":[ 1e2, -0, 0.5E-7, 1E+21 ], "b": "\\u00e9\\/" } ', '"\\ud83d\\ude00"', '[1.0, 100.000, 5e-324]']) {
      expect(wasmJsonRoundtrip(text)).toBe(JSON.stringify(JSON.parse(text)));
    }
    expect(wasmJsonRoundtrip('"\\ud83d"')).toBeNull(); // lone surrogate: declined
    expect(wasmJsonRoundtrip('{"a":1,}')).toBeNull(); // syntax error: declined (the TypeScript throws)
  });

  it('Math functions: 20 000 inputs, the same bits as V8', () => {
    const r = rng(11);
    const pairs: number[] = [];
    for (let i = 0; i < 20000; i++) {
      const x = (r() - 0.5) * 10 ** (Math.floor(r() * 12) - 4);
      pairs.push(i % 50 === 0 ? Math.round(x) + 0.5 : x, (r() - 0.5) * 20);
    }
    const out = wasmMathCheck(2, pairs)!;
    let bad = 0;
    for (let i = 0; i < pairs.length / 2; i++) {
      const [x, y] = [pairs[i * 2], pairs[i * 2 + 1]];
      const want = [Math.sin(x), Math.cos(x), Math.exp(y), Math.log(Math.abs(x)), Math.abs(x) ** y, Math.cbrt(x), Math.round(x)];
      for (let j = 0; j < 7; j++) if (!Object.is(out[i * 7 + j], want[j])) bad++;
    }
    expect(bad).toBe(0);
  });

  it('colours: luminance, contrast, textOn, shade, hexToHsl on 5000 colour pairs', () => {
    const r = rng(3);
    const pairs: number[] = [];
    for (let i = 0; i < 5000; i++) pairs.push(Math.floor(r() * 0x1000000), Math.floor(r() * 0x1000000));
    const out = wasmMathCheck(1, pairs)!;
    let bad = 0;
    for (let i = 0; i < 5000; i++) {
      const hx = `#${pairs[i * 2].toString(16).padStart(6, '0')}`;
      const hy = `#${pairs[i * 2 + 1].toString(16).padStart(6, '0')}`;
      const hsl = hexToHsl(hx);
      const want = [luminance(hx), contrast(hx, hy), textOn(hx) === '#111111' ? 0 : 1, parseInt(shade(hx, 0.3, 0.7).slice(1), 16), hsl.h, hsl.s, hsl.l];
      for (let j = 0; j < 7; j++) if (!Object.is(out[i * 7 + j], want[j])) bad++;
    }
    expect(bad).toBe(0);
  });

  it('opening .flyer projects: the same project as parseProject (every BRAILLE project file)', () => {
    if (!projects.length) return; // reference/ isn't in the repository
    for (const f of projects) {
      const text = fs.readFileSync(f, 'utf8') as string;
      const rs = wasmParseProject(text, true);
      let ts: ProjectFile | null = null;
      try {
        ts = parseProject(text);
      } catch {
        /* the TypeScript throws: Rust must have declined */
      }
      if (!rs) continue; // declined: the app runs the TypeScript
      expect(JSON.stringify(rs), f).toBe(JSON.stringify(ts));
    }
    // At least the current files (schema 4) are handled, not declined.
    expect(projects.filter((f) => wasmParseProject(fs.readFileSync(f, 'utf8') as string, true)).length).toBeGreaterThan(projects.length / 2);
  }, 300_000);

  it('saving projects: the same JSON as serializeProject, with asset files and with embedded pictures', () => {
    if (!projects.length) return;
    for (const f of projects.slice(-6)) {
      const file = parseProject(fs.readFileSync(f, 'utf8') as string);
      if (file.schemaVersion !== 4) continue;
      const variants = file.variants.map((v) => ({ id: v.id, recipe: v.recipe, starred: v.starred, rejected: v.rejected, edited: v.edited, doc: { artboard: v.artboard, show: file.show, assets: {}, elements: v.elements } })) as unknown as Variant[];
      const p = { presetId: file.presetId, show: file.show, assets: file.assets, variants, heldBack: file.heldBack };
      for (const ref of [(a: Asset) => ({ file: `${a.id}.jpg` }), (a: Asset) => ({ src: a.id.length % 2 ? `data:image/jpeg;base64,${a.id}` : undefined })]) {
        expect(wasmSerializeProject(p, ref, true), f).toBe(serializeProject(p, ref));
      }
    }
  }, 300_000);
});
