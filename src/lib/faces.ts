/**
 * Face detection at photo import, so crops can aim for faces. Model: Ultra-Light-Fast face detector
 * (RFB-320, 1.2 MB, MIT) on ONNX Runtime Web (WASM, CPU); the detector is in faceDetect.ts.
 *
 * Since 2026-11-22 it runs in a small pool of workers (on-hold-plan.md §1): measured on BRAILLE, one
 * 60 ms photo took 2.7 s on the main thread because it waited behind other work there. Imports run a
 * few photos at once (`mapLimit`), one per worker. Falls back to the main thread if workers can't start.
 */
import type { Crop } from '../model/types';
import { aiSface, inTauri } from './backend';
import { detectFacesAndCandidates, detectFacesNative, type FaceCandidate } from './faceDetect';
import { alignedFaces, computeFaceIds, webYunet } from './faceIds';
import { encodeId } from '../model/faceIds';
import { rustAb } from './rustAb';

interface Slot {
  worker: Worker;
  busy: boolean;
}
let slots: Slot[] | null = null;
let broken = false;
let nextId = 1;
type Found = { faces: Crop[]; candidates: FaceCandidate[]; edgeFaces?: Crop[] };
type FaceIds = { box: Crop; id: string }[];
type Aligned = { box: Crop; px: Uint8ClampedArray }[];
const waiting = new Map<number, (data: { faces?: Crop[]; candidates?: FaceCandidate[]; edgeFaces?: Crop[]; ids?: FaceIds; aligned?: Aligned }) => void>();
const queue: { id: number; bitmap: ImageBitmap; threshold?: number; tiles?: boolean; edges?: boolean; boxes?: Crop[]; align?: boolean }[] = [];

/** Second, closer face search at import (edge-faces-plan.md §6). On since the user OK'd the before/after flyers, 2026-12-18. */
let tileSearch = true;
/** Faces cut by the photo's edge: the photo isn't mirrored on that side (§7). On since the user OK'd it, 2026-12-18. */
let edgeSearch = true;
export function setEdgeSearch(on: boolean): void {
  edgeSearch = on;
}
export function setTileSearch(on: boolean): void {
  tileSearch = on;
}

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

/**
 * Workers close after this long with nothing to do (memory-plan.md M3): each holds its own ONNX Runtime and
 * models (UltraFace, YuNet, SFace). They start again on the next job, so a later import only pays a short start.
 */
const IDLE_CLOSE_MS = 20_000;
let idleTimer: ReturnType<typeof setTimeout> | undefined;
function scheduleIdleClose() {
  clearTimeout(idleTimer);
  if (!slots || queue.length || slots.some((s) => s.busy)) return;
  idleTimer = setTimeout(() => {
    if (!slots || queue.length || slots.some((s) => s.busy)) return;
    for (const s of slots) s.worker.terminate();
    slots = null;
  }, IDLE_CLOSE_MS);
}

/**
 * Faces in an image, as boxes in fractions (0–1) of the image, biggest first.
 * Returns [] when nothing is found or the detector can't load (crops then fall back to the old rule).
 */
export async function detectFaces(src: CanvasImageSource, w: number, h: number): Promise<Crop[]> {
  return (await detectFacesFull(src, w, h)).faces;
}

/**
 * Faces at `threshold` (default 0.75; the engine may have learned another from the user's corrections,
 * face-learning-plan.md §2.3) plus the near-miss candidates with their scores, for learning.
 */
export async function detectFacesFull(src: CanvasImageSource, w: number, h: number, threshold?: number): Promise<Found> {
  if (inTauri && rustAb.nativeAi && rustAb.nativeFaces) {
    try {
      return await detectFacesNative(src, w, h, threshold);
    } catch (e) {
      console.warn('native ultraface failed, falling back to web worker', e);
    }
  }
  if (!pool()) return detectFacesAndCandidates(src, w, h, threshold, tileSearch, edgeSearch);
  // A copy for the worker (the caller keeps using its own bitmap).
  const bitmap = await createImageBitmap(src as ImageBitmapSource);
  const id = nextId++;
  return new Promise<Found>((resolve) => {
    waiting.set(id, (d) => resolve({ faces: d.faces ?? [], candidates: d.candidates ?? [], edgeFaces: d.edgeFaces }));
    queue.push({ id, bitmap, threshold, tiles: tileSearch, edges: edgeSearch });
    pump();
  });
}

/**
 * Face fingerprints for these boxes (face-learning-plan.md §2.1), in a face worker so the page stays smooth;
 * on this thread when workers can't start. Run in the background after import, not during it.
 */
export async function fingerprintFaces(src: ImageBitmapSource & CanvasImageSource, w: number, h: number, boxes: Crop[]): Promise<FaceIds> {
  if (!boxes.length) return [];
  // Desktop (rust-ab-round-2-plan.md R1): YuNet + alignment stay on the web path (in a worker), SFace runs
  // natively on exactly those pixels. Native SFace is bit-identical to the web one; native YuNet isn't, so
  // this split keeps the fingerprints identical to the web path (user, 2026-12-15).
  if (inTauri && rustAb.nativeFaceIds) {
    try {
      const aligned = await alignFaces(src, w, h, boxes);
      const out: FaceIds = [];
      for (const f of aligned) out.push({ box: f.box, id: encodeId(await aiSface(f.px)) });
      return out;
    } catch (e) {
      console.warn('native face fingerprints failed, falling back to web workers', e);
    }
  }
  if (!pool()) return computeFaceIds(src, w, h, boxes);
  const bitmap = await createImageBitmap(src);
  const id = nextId++;
  return new Promise<FaceIds>((resolve) => {
    waiting.set(id, (d) => resolve(d.ids ?? []));
    queue.push({ id, bitmap, boxes });
    pump();
  });
}

/** Aligned 112×112 faces (web YuNet + canvas), in a face worker; on this thread when workers can't start. */
async function alignFaces(src: ImageBitmapSource & CanvasImageSource, w: number, h: number, boxes: Crop[]): Promise<Aligned> {
  if (!pool()) {
    const yunet = await webYunet();
    return yunet ? alignedFaces(src, w, h, boxes, yunet) : [];
  }
  const bitmap = await createImageBitmap(src);
  const id = nextId++;
  return new Promise<Aligned>((resolve) => {
    waiting.set(id, (d) => resolve(d.aligned ?? []));
    queue.push({ id, bitmap, boxes, align: true });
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
