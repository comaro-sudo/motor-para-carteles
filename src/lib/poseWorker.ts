/**
 * Web Worker: the pose model (RTMO-s, 8-bit, 10.5 MB) off the main thread, for member heads whose face the
 * face detector can't see (face-detection-plan.md §2.4; model/heads.ts). One session per worker, CPU (WASM,
 * 1 thread); pose.ts decides how many workers run.
 *
 * Messages in:  { id, bitmap } (find heads) or { id, bitmap, pixels: true } (only the model's input picture,
 * for the native model on the desktop: both paths then start from the same pixels)
 * · out: { id, heads?, ms } (no `heads` when the model can't run) or { id, px, nw, nh }.
 */
import type { InferenceSession } from 'onnxruntime-web';
import type { Head } from '../model/types';
import { headsFromPose, poseFit, poseTensor, POSE_SIZE } from '../model/heads';

let session: Promise<InferenceSession | null> | null = null;
let ort: typeof import('onnxruntime-web/wasm') | null = null;

function getSession(): Promise<InferenceSession | null> {
  session ??= (async () => {
    try {
      ort = await import('onnxruntime-web/wasm');
      ort.env.wasm.numThreads = 1; // no cross-origin isolation: parallelism comes from several workers
      ort.env.logLevel = 'error';
      return await ort.InferenceSession.create('/models/rtmo-s-int8.onnx', { executionProviders: ['wasm'], logSeverityLevel: 3 });
    } catch (e) {
      console.warn('Pose model unavailable:', e);
      return null;
    }
  })();
  return session;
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

async function run(bitmap: ImageBitmap): Promise<Head[] | undefined> {
  const s = await getSession();
  if (!s || !ort) return undefined;
  const { px, nw, nh } = poseCanvasPixels(bitmap);
  const out = await s.run({ input: new ort.Tensor('float32', poseTensor(px, nw, nh), [1, 3, POSE_SIZE, POSE_SIZE]) });
  const dets = out.dets;
  const n = dets.dims[1] ?? 0;
  return headsFromPose(dets.data as Float32Array, out.keypoints.data as Float32Array, n, nw, nh);
}

self.onmessage = async (e: MessageEvent) => {
  const { id, bitmap, pixels } = e.data as { id: number; bitmap: ImageBitmap; pixels?: boolean };
  if (pixels) {
    const r = poseCanvasPixels(bitmap);
    bitmap.close();
    (self as unknown as Worker).postMessage({ id, ...r }, [r.px.buffer as ArrayBuffer]);
    return;
  }
  const t = performance.now();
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
