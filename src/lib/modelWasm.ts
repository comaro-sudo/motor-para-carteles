/**
 * `crates/flyer-model` (Rust UI stage U3, docs/plans/performance/rust-ui-port-plan.md): the model in Rust, compiled to
 * WebAssembly. Every function here gives the same result as its TypeScript original, or returns null ("declined":
 * the module isn't loaded, the switch is off, or the input is one the port leaves to the TypeScript), and the caller
 * runs the TypeScript. Text crosses as UTF-8; strings JavaScript can hold but UTF-8 can't (lone surrogates) are declined.
 */
import type { Asset, ProjectFile, ShowInfo, Variant } from '../model/types';
import { rustAb } from './rustAb';

interface ModelWasmExports {
  memory: WebAssembly.Memory;
  wasm_alloc(len: number): number;
  wasm_free(ptr: number, len: number): void;
  wasm_alloc_f64(len: number): number;
  wasm_free_f64(ptr: number, len: number): void;
  wasm_result_ptr(): number;
  wasm_result_len(): number;
  wasm_parse_project(ptr: number, len: number): number;
  wasm_serialize_project(pPtr: number, pLen: number, rPtr: number, rLen: number): number;
  wasm_json_roundtrip(ptr: number, len: number): number;
  wasm_math_check(which: number, buf: number, n: number, out: number): void;
}

let wasm: ModelWasmExports | null = null;
/** The browser's own Math, imported by the Rust (its results must be V8's, bit for bit). */
const imports = {
  js: { math_sin: Math.sin, math_cos: Math.cos, math_exp: Math.exp, math_log: Math.log, math_pow: (x: number, y: number) => x ** y, math_cbrt: Math.cbrt },
};
let loading: Promise<boolean> | null = null;
const enc = new TextEncoder();
const dec = new TextDecoder();

/** Loads `flyer_model.wasm` once. Pass `bytes` in Node/Vitest; the app fetches `/wasm/flyer_model.wasm`. */
export function initModelWasm(bytes?: Uint8Array | ArrayBuffer): Promise<boolean> {
  if (wasm) return Promise.resolve(true);
  if (!loading) {
    const src = bytes
      ? WebAssembly.instantiate(bytes instanceof Uint8Array ? new Uint8Array(bytes) : bytes, imports)
      : fetch('/wasm/flyer_model.wasm').then(async (r) => {
          if (!r.ok) throw new Error(`flyer_model.wasm: ${r.status}`);
          return WebAssembly.instantiate(await r.arrayBuffer(), imports);
        });
    loading = src
      .then((res) => {
        const inst = 'instance' in res ? res.instance : res;
        wasm = inst.exports as unknown as ModelWasmExports;
        return true;
      })
      .catch(() => {
        loading = null;
        return false;
      });
  }
  return loading;
}

export const isModelWasmReady = () => wasm !== null;

/** Has no lone surrogates (TextEncoder would turn them into U+FFFD and change the text). */
function wellFormed(s: string): boolean {
  const f = (s as unknown as { isWellFormed?: () => boolean }).isWellFormed;
  return f ? f.call(s) : !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(s);
}

/** Copies strings into WASM memory, runs `fn` with (ptr, len) pairs, returns the result text or null if declined. */
function call(texts: string[], fn: (mod: ModelWasmExports, args: number[]) => number): string | null {
  const mod = wasm;
  if (!mod || !texts.every(wellFormed)) return null;
  const bufs: { ptr: number; cap: number; n: number }[] = [];
  try {
    for (const t of texts) {
      const cap = Math.max(1, t.length * 3); // UTF-8 never needs more than 3 bytes per UTF-16 unit
      const ptr = mod.wasm_alloc(cap);
      const { written } = enc.encodeInto(t, new Uint8Array(mod.memory.buffer, ptr, cap));
      bufs.push({ ptr, cap, n: written });
    }
    if (fn(mod, bufs.flatMap((b) => [b.ptr, b.n])) !== 0) return null;
    return dec.decode(new Uint8Array(mod.memory.buffer, mod.wasm_result_ptr(), mod.wasm_result_len()));
  } finally {
    for (const b of bufs) mod.wasm_free(b.ptr, b.cap);
  }
}

const on = (force: boolean) => force || (rustAb.wasm && rustAb.wasmModel);

/** `parseProject(json)` in Rust, or null. */
export function wasmParseProject(json: string, force = false): ProjectFile | null {
  if (!on(force)) return null;
  const out = call([json], (m, [p, n]) => m.wasm_parse_project(p, n));
  return out === null ? null : (JSON.parse(out) as ProjectFile);
}

/** `serializeProject(p, ref)` in Rust, or null. */
export function wasmSerializeProject(
  p: { presetId: string; show: ShowInfo; assets: Record<string, Asset>; variants: Variant[]; heldBack?: ProjectFile['heldBack'] },
  ref: (a: Asset) => { file?: string; src?: string },
  force = false,
): string | null {
  if (!on(force)) return null;
  const refs: Record<string, { file?: string; src?: string }> = {};
  for (const [id, a] of Object.entries(p.assets)) refs[id] = ref(a);
  return call([JSON.stringify(p), JSON.stringify(refs)], (m, [a, b, c, d]) => m.wasm_serialize_project(a, b, c, d));
}

/** `JSON.stringify(JSON.parse(text))` in Rust (identity tests). */
export function wasmJsonRoundtrip(text: string): string | null {
  return call([text], (m, [p, n]) => m.wasm_json_roundtrip(p, n));
}

/** Runs `wasm_math_check` on pairs of numbers; 7 results per pair (identity tests). */
export function wasmMathCheck(which: 1 | 2, pairs: number[]): Float64Array | null {
  const mod = wasm;
  if (!mod) return null;
  const n = pairs.length / 2;
  const a = mod.wasm_alloc_f64(pairs.length);
  const o = mod.wasm_alloc_f64(n * 7);
  try {
    new Float64Array(mod.memory.buffer, a, pairs.length).set(pairs);
    mod.wasm_math_check(which, a, n, o);
    return new Float64Array(mod.memory.buffer, o, n * 7).slice();
  } finally {
    mod.wasm_free_f64(a, pairs.length);
    mod.wasm_free_f64(o, n * 7);
  }
}
