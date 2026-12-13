/**
 * Face detection at photo import, so crops can aim for faces. Model: Ultra-Light-Fast face detector
 * (RFB-320, 1.2 MB, MIT) on ONNX Runtime Web (WASM, CPU); the detector is in faceDetect.ts.
 *
 * Since 2026-11-22 it runs in a small pool of workers (on-hold-plan.md §1): measured on BRAILLE, one
 * 60 ms photo took 2.7 s on the main thread because it waited behind other work there. Imports run a
 * few photos at once (`mapLimit`), one per worker. Falls back to the main thread if workers can't start.
 */
import type { Crop } from '../model/types';
import { inTauri } from './backend';
import { detectFacesHere, detectFacesNative } from './faceDetect';
import { rustAb } from './rustAb';

interface Slot {
  worker: Worker;
  busy: boolean;
}
let slots: Slot[] | null = null;
let broken = false;
let nextId = 1;
const waiting = new Map<number, (faces: Crop[]) => void>();
const queue: { id: number; bitmap: ImageBitmap }[] = [];

/** Workers in the pool: one per spare core, 1–3 (each holds its own 1.2 MB model). */
export const FACE_WORKERS = Math.max(1, Math.min(3, (globalThis.navigator?.hardwareConcurrency || 2) - 1));

function pool(): Slot[] | null {
  if (slots || broken) return slots;
  if (typeof OffscreenCanvas === 'undefined') {
    broken = true;
    return null;
  }
  try {
    slots = Array.from({ length: FACE_WORKERS }, () => {
      const worker = new Worker(new URL('./faceWorker.ts', import.meta.url), { type: 'module' });
      const slot = { worker, busy: false };
      worker.onmessage = (e: MessageEvent) => {
        slot.busy = false;
        waiting.get(e.data.id)?.(e.data.faces);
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
}

/**
 * Faces in an image, as boxes in fractions (0–1) of the image, biggest first.
 * Returns [] when nothing is found or the detector can't load (crops then fall back to the old rule).
 */
export async function detectFaces(src: CanvasImageSource, w: number, h: number): Promise<Crop[]> {
  if (inTauri && rustAb.nativeAi) {
    try {
      return await detectFacesNative(src, w, h);
    } catch (e) {
      console.warn('native ultraface failed, falling back to web worker', e);
    }
  }
  if (!pool()) return detectFacesHere(src, w, h);
  // A copy for the worker (the caller keeps using its own bitmap).
  const bitmap = await createImageBitmap(src as ImageBitmapSource);
  const id = nextId++;
  return new Promise<Crop[]>((resolve) => {
    waiting.set(id, resolve);
    queue.push({ id, bitmap });
    pump();
  });
}

/** Runs `fn` over `items`, at most `limit` at a time; results in the items' order. */
export async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T, i: number) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const run = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, run));
  return out;
}
