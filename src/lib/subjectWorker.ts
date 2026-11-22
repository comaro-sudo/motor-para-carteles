/**
 * Web Worker: the subject mask model (u2netp) off the main thread (subject-detection-plan.md,
 * "faster" 2026-11-21). One session per worker. `init` with `gpu: true` tries WebGPU first and
 * falls back to the CPU (WASM, 1 thread); the pool in subject.ts decides how many workers to run.
 *
 * Messages in:  { type: 'init', gpu } · { type: 'run', id, bitmap }
 * Messages out: { type: 'ready', ep: 'webgpu' | 'wasm' | 'none' } · { type: 'result', id, grid?, ms }
 */
import type { InferenceSession } from 'onnxruntime-web/webgpu';
import { maskToBytes, maskToGrid, preprocess, SIZE } from './subjectMath';

let session: InferenceSession | null = null;
let ort: typeof import('onnxruntime-web/webgpu') | null = null;

async function init(gpu: boolean): Promise<'webgpu' | 'wasm' | 'none'> {
  try {
    ort = await import('onnxruntime-web/webgpu');
    // The runtime files are bundled next to this worker by Vite (same origin, offline).
    ort.env.wasm.numThreads = 1; // no cross-origin isolation: parallelism comes from several workers
    ort.env.logLevel = 'error';
    const gpuOk = gpu && 'gpu' in navigator && !!(await (navigator as unknown as { gpu: { requestAdapter: () => Promise<unknown> } }).gpu.requestAdapter().catch(() => null));
    if (gpuOk) {
      try {
        session = await ort.InferenceSession.create('/models/u2netp.onnx', { executionProviders: ['webgpu'], logSeverityLevel: 3 });
        return 'webgpu';
      } catch {
        /* fall back to the CPU below */
      }
    }
    session = await ort.InferenceSession.create('/models/u2netp.onnx', { executionProviders: ['wasm'], logSeverityLevel: 3 });
    return 'wasm';
  } catch (e) {
    console.warn('Subject detection unavailable in worker:', e);
    return 'none';
  }
}

async function run(bitmap: ImageBitmap): Promise<{ grid: number[]; mask: Uint8Array } | undefined> {
  if (!session || !ort) return undefined;
  const c = new OffscreenCanvas(SIZE, SIZE);
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, bitmap.width, bitmap.height, 0, 0, SIZE, SIZE);
  bitmap.close();
  const x = preprocess(ctx.getImageData(0, 0, SIZE, SIZE).data);
  const out = await session.run({ [session.inputNames[0]]: new ort.Tensor('float32', x, [1, 3, SIZE, SIZE]) });
  const y = out[session.outputNames[0]].data as Float32Array;
  return { grid: maskToGrid(y), mask: maskToBytes(y) };
}

self.onmessage = async (e: MessageEvent) => {
  const m = e.data;
  if (m.type === 'init') {
    const ep = await init(!!m.gpu);
    (self as unknown as Worker).postMessage({ type: 'ready', ep });
  } else if (m.type === 'run') {
    const t = performance.now();
    let r: { grid: number[]; mask: Uint8Array } | undefined;
    try {
      r = await run(m.bitmap);
    } catch (err) {
      console.warn('subject detection failed', err);
    }
    (self as unknown as Worker).postMessage({ type: 'result', id: m.id, grid: r?.grid, mask: r?.mask, ms: performance.now() - t }, r ? [r.mask.buffer] : []);
  }
};
