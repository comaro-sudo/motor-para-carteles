/**
 * Subject masks (subject-detection-plan.md; on by default since 2026-11-21, user). u2netp runs in
 * Web Workers (subjectWorker.ts): the first worker tries the graphics card (WebGPU); if that works
 * it does every photo, otherwise 2–4 CPU workers share them. Detection starts as soon as photos are
 * added in Show details (`prefetchSubjects`), so most masks are ready by the time Generate is clicked;
 * `subjectFor` returns the same promise, so nothing is computed twice.
 * Best effort: when the model can't run, photos simply have no mask.
 */
import { getBlob } from './assets';
import { aiSubjectBackend, aiReleaseSubject, aiSubjectMask, inTauri } from './backend';
import { get2d, makeCanvas } from './canvas2d';
import { rustAb } from './rustAb';
import { maskToBytes, maskToGrid, SIZE } from './subjectMath';

export type SubjectBackend = 'webgpu' | 'wasm' | 'ort-directml' | 'ort-cpu' | 'none';

interface Slot {
  worker: Worker;
  busy: boolean;
}

let pool: Promise<{ slots: Slot[]; ep: SubjectBackend }> | null = null;
type Done = (g: number[] | undefined, mask?: Uint8Array) => void;
const queue: { id: number; bitmap: ImageBitmap; done: Done }[] = [];
const waiting = new Map<number, Done>();
/** Full 320 × 320 masks (0–255) of this session, for cut-outs; kept until the asset gets its mask asset. */
const masks = new Map<string, Uint8Array>();
let nextId = 1;
const cache = new Map<string, Promise<number[] | undefined>>();
/** Timing of the last masks (ms each) and which backend ran them, for the e2e log. */
export const subjectStats: { ep: SubjectBackend | null; ms: number[] } = { ep: null, ms: [] };

function spawn(): Worker {
  return new Worker(new URL('./subjectWorker.ts', import.meta.url), { type: 'module' });
}

const ready = (w: Worker, gpu: boolean) =>
  new Promise<SubjectBackend>((resolve) => {
    const on = (e: MessageEvent) => {
      if (e.data?.type !== 'ready') return;
      w.removeEventListener('message', on);
      resolve(e.data.ep);
    };
    w.addEventListener('message', on);
    w.postMessage({ type: 'init', gpu });
  });

function getPool() {
  pool ??= (async () => {
    if (typeof OffscreenCanvas === 'undefined') {
      subjectStats.ep = 'none';
      return { slots: [], ep: 'none' as SubjectBackend };
    }
    const first = spawn();
    const ep = await ready(first, true);
    const slots: Slot[] = [{ worker: first, busy: false }];
    if (ep === 'wasm') {
      // CPU: one worker per spare core, 2–4 in all.
      const n = Math.max(2, Math.min(4, (navigator.hardwareConcurrency || 4) - 1));
      const more = Array.from({ length: n - 1 }, spawn);
      await Promise.all(more.map((w) => ready(w, false)));
      slots.push(...more.map((worker) => ({ worker, busy: false })));
    }
    for (const s of slots)
      s.worker.addEventListener('message', (e: MessageEvent) => {
        if (e.data?.type !== 'result') return;
        s.busy = false;
        subjectStats.ms.push(e.data.ms);
        waiting.get(e.data.id)?.(e.data.grid, e.data.mask);
        waiting.delete(e.data.id);
        pump();
      });
    subjectStats.ep = ep;
    return { slots, ep };
  })();
  return pool;
}

function pump() {
  void getPool().then(({ slots, ep }) => {
    if (ep === 'none') {
      while (queue.length) queue.shift()!.done(undefined);
      return;
    }
    for (const s of slots) {
      if (s.busy || !queue.length) continue;
      const job = queue.shift()!;
      s.busy = true;
      waiting.set(job.id, job.done);
      s.worker.postMessage({ type: 'run', id: job.id, bitmap: job.bitmap }, [job.bitmap]);
    }
    scheduleIdleClose(slots);
  });
}

/**
 * The mask workers close after this long with nothing to do (memory-plan.md M3): each holds ONNX Runtime and
 * u2netp, and the WebGPU one its GPU buffers. The next mask starts them again (same backend on the same PC,
 * so the same masks).
 */
const IDLE_CLOSE_MS = 20_000;
let idleTimer: ReturnType<typeof setTimeout> | undefined;
function scheduleIdleClose(slots: Slot[]) {
  clearTimeout(idleTimer);
  if (queue.length || slots.some((s) => s.busy)) return;
  idleTimer = setTimeout(() => {
    if (queue.length || slots.some((s) => s.busy) || !pool) return;
    for (const s of slots) s.worker.terminate();
    pool = null;
  }, IDLE_CLOSE_MS);
}

let nativeRunning = 0;
let nativeIdleTimer: ReturnType<typeof setTimeout> | undefined;

async function runNativeSubject(bitmap: ImageBitmap): Promise<{ grid: number[]; mask: Uint8Array }> {
  const t0 = performance.now();
  const c = makeCanvas(SIZE, SIZE);
  const ctx = get2d(c, { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, bitmap.width, bitmap.height, 0, 0, SIZE, SIZE);
  bitmap.close();
  clearTimeout(nativeIdleTimer);
  nativeRunning++;
  let y: Float32Array;
  try {
    y = await aiSubjectMask(ctx.getImageData(0, 0, SIZE, SIZE).data);
  } finally {
    // Like the web workers: let go of the model after a while with nothing to do (memory-plan.md M5).
    if (--nativeRunning === 0) nativeIdleTimer = setTimeout(() => void aiReleaseSubject().catch(() => {}), IDLE_CLOSE_MS);
  }
  subjectStats.ms.push(performance.now() - t0);
  if (!subjectStats.ep || !subjectStats.ep.startsWith('ort-')) {
    subjectStats.ep = (await aiSubjectBackend()) ?? 'ort-cpu';
  }
  return { grid: maskToGrid(y), mask: maskToBytes(y) };
}

/** Clears cached subject masks (for A/B benchmarking). */
export function clearSubjectCache(): void {
  cache.clear();
  masks.clear();
  subjectStats.ms.length = 0;
  subjectStats.ep = null;
}

/** The subject mask of an asset's pixels (cached per asset id; starts it if needed). */
export function subjectFor(assetId: string): Promise<number[] | undefined> {
  const known = cache.get(assetId);
  if (known) return known;
  const blob = getBlob(assetId);
  if (!blob) return Promise.resolve(undefined);
  const p = createImageBitmap(blob)
    .then(async (bitmap) => {
      if (inTauri && rustAb.nativeAi && rustAb.nativeMasks) {
        try {
          const r = await runNativeSubject(bitmap);
          masks.set(assetId, r.mask);
          return r.grid;
        } catch (e) {
          console.warn('native u2netp failed, falling back to web worker', e);
          const retry = await createImageBitmap(blob);
          return new Promise<number[] | undefined>((done) => {
            queue.push({
              id: nextId++,
              bitmap: retry,
              done: (g, mask) => {
                if (mask) masks.set(assetId, mask);
                done(g);
              },
            });
            pump();
          });
        }
      }
      return new Promise<number[] | undefined>((done) => {
        queue.push({
          id: nextId++,
          bitmap,
          done: (g, mask) => {
            if (mask) masks.set(assetId, mask);
            done(g);
          },
        });
        pump();
      });
    })
    .catch(() => undefined);
  cache.set(assetId, p);
  return p;
}

/** The full mask (SIZE × SIZE bytes) of a photo, when it was computed in this session. */
export async function maskFor(assetId: string): Promise<Uint8Array | undefined> {
  await subjectFor(assetId);
  return masks.get(assetId);
}

/** Starts masks for photos in the background (Show details, as soon as they are added). */
export function prefetchSubjects(ids: string[]): void {
  for (const id of ids) void subjectFor(id);
}

/** Which backend runs the masks (starts the pool if needed). */
export const subjectBackend = async (): Promise<SubjectBackend> => {
  if (inTauri && rustAb.nativeAi && rustAb.nativeMasks) {
    return (await aiSubjectBackend()) ?? subjectStats.ep ?? 'ort-cpu';
  }
  return (await getPool()).ep;
};

/**
 * Checks (e2e): the same photo on a fresh CPU-only worker vs the pool (GPU when available).
 * Returns both backends and the mean absolute difference of the masks (0–1).
 */
export async function compareBackends(assetId: string): Promise<{ pool: SubjectBackend; cpu: SubjectBackend; diff: number | null }> {
  const poolGrid = await subjectFor(assetId);
  const w = spawn();
  try {
    const cpu = await ready(w, false);
    const blob = getBlob(assetId);
    if (!blob || cpu === 'none' || !poolGrid) return { pool: (await getPool()).ep, cpu, diff: null };
    const bitmap = await createImageBitmap(blob);
    const grid = await new Promise<number[] | undefined>((resolve) => {
      w.addEventListener('message', (e: MessageEvent) => e.data?.type === 'result' && resolve(e.data.grid));
      w.postMessage({ type: 'run', id: -1, bitmap }, [bitmap]);
    });
    const diff = grid ? grid.reduce((s, v, i) => s + Math.abs(v - poolGrid[i]), 0) / grid.length : null;
    return { pool: (await getPool()).ep, cpu, diff };
  } finally {
    w.terminate();
  }
}
