/**
 * Web Worker: the pose model (RTMO-s, 8-bit, 10.5 MB) off the main thread, for member heads whose face the
 * face detector can't see (face-detection-plan.md §2.4; model/heads.ts). One session per worker, CPU (WASM,
 * 1 thread); pose.ts decides how many workers run.
 *
 * Also the instrument model (D-FINE small Objects365, 8-bit, 11 MB; model/instruments.ts), loaded only when
 * first asked: `kind: 'instruments'`.
 *
 * Messages in:  { id, bitmap, kind? } (find heads, or instruments) or { id, bitmap, kind?, pixels: true } (only the
 * model's input picture, for the native model on the desktop: both paths then start from the same pixels)
 * · out: { id, heads?, ms } / { id, instruments?, ms } (none when the model can't run) or { id, px, nw, nh }.
 */
import type { InferenceSession } from 'onnxruntime-web';
import type { Head, Instrument } from '../model/types';
import { headsFromPose, poseFit, poseTensor, POSE_SIZE } from '../model/heads';
import { INSTR_SIZE, instrumentsFromDetector, instrumentTensor } from '../model/instruments';

let ort: typeof import('onnxruntime-web/wasm') | null = null;
const sessions = new Map<string, Promise<InferenceSession | null>>();

function getSession(file: string): Promise<InferenceSession | null> {
  let s = sessions.get(file);
  if (!s) {
    s = (async () => {
      try {
        ort ??= await import('onnxruntime-web/wasm');
        ort.env.wasm.numThreads = 1; // no cross-origin isolation: parallelism comes from several workers
        ort.env.logLevel = 'error';
        return await ort.InferenceSession.create(`/models/${file}`, { executionProviders: ['wasm'], logSeverityLevel: 3 });
      } catch (e) {
        console.warn(`Model ${file} unavailable:`, e);
        return null;
      }
    })();
    sessions.set(file, s);
  }
  return s;
}

/** The photo scaled into the top-left of a 640 × 640 picture (RGBA), as the model wants it. */
function poseCanvasPixels(bitmap: ImageBitmap): { px: Uint8ClampedArray; nw: number; nh: number } {
  const { nw, nh } = poseFit(bitmap.width, bitmap.height);
  const c = new OffscreenCanvas(POSE_SIZE, POSE_SIZE);
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, bitmap.width, bitmap.height, 0, 0, nw, nh);
  return { px: ctx.getImageData(0, 0, POSE_SIZE, POSE_SIZE).data, nw, nh };
}

/** The photo stretched to 640 × 640 (RGBA), as the instrument model wants it. */
function instrumentCanvasPixels(bitmap: ImageBitmap): { px: Uint8ClampedArray; nw: number; nh: number } {
  const c = new OffscreenCanvas(INSTR_SIZE, INSTR_SIZE);
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, bitmap.width, bitmap.height, 0, 0, INSTR_SIZE, INSTR_SIZE);
  return { px: ctx.getImageData(0, 0, INSTR_SIZE, INSTR_SIZE).data, nw: INSTR_SIZE, nh: INSTR_SIZE };
}

async function runInstruments(bitmap: ImageBitmap): Promise<Instrument[] | undefined> {
  const s = await getSession('dfine-s-obj365-int8.onnx');
  if (!s || !ort) return undefined;
  const { px } = instrumentCanvasPixels(bitmap);
  const out = await s.run({ pixel_values: new ort.Tensor('float32', instrumentTensor(px), [1, 3, INSTR_SIZE, INSTR_SIZE]) });
  const [, q, c] = out.logits.dims;
  return instrumentsFromDetector(out.logits.data as Float32Array, out.pred_boxes.data as Float32Array, q, c);
}

async function run(bitmap: ImageBitmap): Promise<Head[] | undefined> {
  const s = await getSession('rtmo-s-int8.onnx');
  if (!s || !ort) return undefined;
  const { px, nw, nh } = poseCanvasPixels(bitmap);
  const out = await s.run({ input: new ort.Tensor('float32', poseTensor(px, nw, nh), [1, 3, POSE_SIZE, POSE_SIZE]) });
  const dets = out.dets;
  const n = dets.dims[1] ?? 0;
  return headsFromPose(dets.data as Float32Array, out.keypoints.data as Float32Array, n, nw, nh);
}

self.onmessage = async (e: MessageEvent) => {
  const { id, bitmap, pixels, kind } = e.data as { id: number; bitmap: ImageBitmap; pixels?: boolean; kind?: 'instruments' };
  if (pixels) {
    const r = kind === 'instruments' ? instrumentCanvasPixels(bitmap) : poseCanvasPixels(bitmap);
    bitmap.close();
    (self as unknown as Worker).postMessage({ id, ...r }, [r.px.buffer as ArrayBuffer]);
    return;
  }
  const t = performance.now();
  if (kind === 'instruments') {
    let instruments: Instrument[] | undefined;
    try {
      instruments = await runInstruments(bitmap);
    } catch (err) {
      console.warn('instrument model failed', err);
    } finally {
      bitmap.close();
    }
    (self as unknown as Worker).postMessage({ id, instruments, ms: performance.now() - t });
    return;
  }
  let heads: Head[] | undefined;
  try {
    heads = await run(bitmap);
  } catch (err) {
    console.warn('pose model failed', err);
  } finally {
    bitmap.close();
  }
  (self as unknown as Worker).postMessage({ id, heads, ms: performance.now() - t });
};
