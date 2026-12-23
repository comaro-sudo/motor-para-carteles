/**
 * Member heads from the pose model (RTMO-s, 8-bit; face-detection-plan.md §2.4, model/heads.ts). Runs once per
 * photo, like the subject masks: started as soon as photos are added in Show details (`prefetchHeads`) and
 * awaited before flyers are built (`ensureHeads` in actions.ts), so the flyers are the same every time. The
 * heads are saved in the project (`analysis.heads`).
 *
 * Web: a pool of POSE_WORKERS workers (poseWorker.ts, CPU). Desktop with `rustAb.nativeHeads`: the worker only
 * draws the model's input picture, native `ort` runs the model on those same pixels. Best effort: when the model
 * can't run, photos simply have no heads.
 *
 * The same workers also run the instrument model (D-FINE small Objects365, 8-bit; model/instruments.ts):
 * `instrumentsFor`, native with `rustAb.nativeInstruments`.
 */
import type { Head, Instrument } from '../model/types';
import { headsFromPose } from '../model/heads';
import { instrumentsFromDetector } from '../model/instruments';
import { getBlob } from './assets';
import { aiDfine, aiReleasePose, aiRtmo, inTauri } from './backend';
import { rustAb } from './rustAb';

/** Workers in the pool: each holds its own runtime and the 10.5 MB model (about 100 MB in all). */
export const POSE_WORKERS = Math.max(1, Math.min(2, Math.floor((globalThis.navigator?.hardwareConcurrency || 2) / 4)));

interface Slot {
  worker: Worker;
  busy: boolean;
}
type Reply = { heads?: Head[]; instruments?: Instrument[]; ms?: number; px?: Uint8ClampedArray; nw?: number; nh?: number };
type Kind = 'instruments' | undefined;
let slots: Slot[] | null = null;
let broken = false;
let nextId = 1;
const queue: { id: number; bitmap: ImageBitmap; pixels?: boolean; kind?: Kind }[] = [];
const waiting = new Map<number, (r: Reply) => void>();
const cache = new Map<string, Promise<Head[] | undefined>>();
/** Time per photo (ms) and where it ran, for the e2e log and the A/B. */
export const poseStats: { native: boolean; ms: number[] } = { native: false, ms: [] };
const instrumentCache = new Map<string, Promise<Instrument[] | undefined>>();
/** Time per photo (ms) and where the instrument model ran. */
export const instrumentStats: { native: boolean; ms: number[] } = { native: false, ms: [] };

function pool(): Slot[] | null {
  if (slots || broken) return slots;
  if (typeof OffscreenCanvas === 'undefined') {
    broken = true;
    return null;
  }
  try {
    slots = Array.from({ length: POSE_WORKERS }, () => {
      const worker = new Worker(new URL('./poseWorker.ts', import.meta.url), { type: 'module' });
      const slot = { worker, busy: false };
      worker.onmessage = (e: MessageEvent) => {
        slot.busy = false;
        waiting.get(e.data.id)?.(e.data);
        waiting.delete(e.data.id);
        pump();
      };
      return slot;
    });
  } catch {
    broken = true;
  }
  return slots;
}

function pump() {
  for (const s of slots ?? []) {
    if (s.busy || !queue.length) continue;
    const job = queue.shift()!;
    s.busy = true;
    s.worker.postMessage(job, [job.bitmap]);
  }
  scheduleIdleClose();
}

/** Workers (and the native model) let go after this long with nothing to do (memory-plan.md M3). */
const IDLE_CLOSE_MS = 20_000;
let idleTimer: ReturnType<typeof setTimeout> | undefined;
let nativeRunning = 0;
function scheduleIdleClose() {
  clearTimeout(idleTimer);
  if (queue.length || slots?.some((s) => s.busy) || nativeRunning) return;
  idleTimer = setTimeout(() => {
    if (queue.length || slots?.some((s) => s.busy) || nativeRunning) return;
    for (const s of slots ?? []) s.worker.terminate();
    slots = null;
    if (inTauri) void aiReleasePose().catch(() => {});
  }, IDLE_CLOSE_MS);
}

function ask(bitmap: ImageBitmap, pixels?: boolean, kind?: Kind): Promise<Reply> {
  const id = nextId++;
  return new Promise<Reply>((resolve) => {
    waiting.set(id, resolve);
    queue.push({ id, bitmap, pixels, kind });
    pump();
  });
}

async function runNative(bitmap: ImageBitmap): Promise<Head[]> {
  const t0 = performance.now();
  const { px, nw, nh } = await ask(bitmap, true);
  if (!px || !nw || !nh) throw new Error('pose input picture unavailable');
  clearTimeout(idleTimer);
  nativeRunning++;
  try {
    const out = await aiRtmo(px, nw, nh);
    const n = out[0];
    const heads = headsFromPose(out.subarray(1, 1 + n * 5), out.subarray(1 + n * 5), n, nw, nh);
    poseStats.native = true;
    poseStats.ms.push(performance.now() - t0);
    return heads;
  } finally {
    nativeRunning--;
    scheduleIdleClose();
  }
}

/** Head search on/off (timing comparisons: `NO_HEADS=1` in the BRAILLE e2e). Off: photos get no heads. */
let searchOn = true;
export function setHeadSearch(on: boolean): void {
  searchOn = on;
}

/** The member-head boxes of an asset's pixels (cached per asset id; starts the model if needed). */
export function headsFor(assetId: string): Promise<Head[] | undefined> {
  const known = cache.get(assetId);
  if (known) return known;
  const blob = getBlob(assetId);
  if (!searchOn || !blob || !pool()) return Promise.resolve(undefined);
  const p = (async () => {
    if (inTauri && rustAb.nativeAi && rustAb.nativeHeads) {
      try {
        return await runNative(await createImageBitmap(blob));
      } catch (e) {
        console.warn('native pose model failed, falling back to web worker', e);
      }
    }
    const r = await ask(await createImageBitmap(blob));
    if (r.ms !== undefined && r.heads) poseStats.ms.push(r.ms);
    return r.heads;
  })().catch(() => undefined);
  cache.set(assetId, p);
  return p;
}

/** Starts heads for photos in the background (Show details, as soon as they are added). */
export function prefetchHeads(ids: string[]): void {
  for (const id of ids) void headsFor(id);
}

/** Clears cached heads (A/B runs). */
export function clearHeadsCache(): void {
  cache.clear();
  poseStats.ms.length = 0;
  poseStats.native = false;
}

async function runNativeInstruments(bitmap: ImageBitmap): Promise<Instrument[]> {
  const t0 = performance.now();
  const { px } = await ask(bitmap, true, 'instruments');
  if (!px) throw new Error('instrument input picture unavailable');
  clearTimeout(idleTimer);
  nativeRunning++;
  try {
    const out = await aiDfine(px);
    const [q, c] = [out[0], out[1]];
    const list = instrumentsFromDetector(out.subarray(2, 2 + q * c), out.subarray(2 + q * c), q, c);
    instrumentStats.native = true;
    instrumentStats.ms.push(performance.now() - t0);
    return list;
  } finally {
    nativeRunning--;
    scheduleIdleClose();
  }
}

/** Instrument search on/off (timing comparisons: `NO_INSTRUMENTS=1` in the BRAILLE e2e). */
let instrumentSearchOn = true;
export function setInstrumentSearch(on: boolean): void {
  instrumentSearchOn = on;
}

/** The instruments in an asset's pixels (cached per asset id; starts the model if needed). */
export function instrumentsFor(assetId: string): Promise<Instrument[] | undefined> {
  const known = instrumentCache.get(assetId);
  if (known) return known;
  const blob = getBlob(assetId);
  if (!instrumentSearchOn || !blob || !pool()) return Promise.resolve(undefined);
  const p = (async () => {
    if (inTauri && rustAb.nativeAi && rustAb.nativeInstruments) {
      try {
        return await runNativeInstruments(await createImageBitmap(blob));
      } catch (e) {
        console.warn('native instrument model failed, falling back to web worker', e);
      }
    }
    const r = await ask(await createImageBitmap(blob), false, 'instruments');
    if (r.ms !== undefined && r.instruments) instrumentStats.ms.push(r.ms);
    return r.instruments;
  })().catch(() => undefined);
  instrumentCache.set(assetId, p);
  return p;
}

/** Clears cached instruments (A/B runs). */
export function clearInstrumentsCache(): void {
  instrumentCache.clear();
  instrumentStats.ms.length = 0;
  instrumentStats.native = false;
}
