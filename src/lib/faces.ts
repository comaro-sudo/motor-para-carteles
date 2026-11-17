/**
 * Face detection at photo import, so crops can aim for faces.
 * Model: Ultra-Light-Fast face detector (RFB-320, 1.2 MB, MIT), run locally with
 * ONNX Runtime Web (WASM, CPU). Files: public/models/, public/ort/ (see public/models/README.md).
 */
import type { InferenceSession } from 'onnxruntime-web';
import type { Crop } from '../model/types';

const W = 320;
const H = 240;
const MIN_SCORE = 0.75;
const NMS_IOU = 0.3;

let session: Promise<InferenceSession | null> | null = null;
let ortModule: typeof import('onnxruntime-web/wasm') | null = null;

async function getSession(): Promise<InferenceSession | null> {
  session ??= (async () => {
    try {
      const ort = await import('onnxruntime-web/wasm');
      ort.env.wasm.wasmPaths = '/ort/';
      ort.env.wasm.numThreads = 1; // no cross-origin isolation in the webview
      ort.env.logLevel = 'error'; // the model's harmless "initializer in graph inputs" warnings
      ortModule = ort;
      return await ort.InferenceSession.create('/models/ultraface-RFB-320.onnx', { executionProviders: ['wasm'], logSeverityLevel: 3 });
    } catch (e) {
      console.warn('Face detection unavailable:', e);
      return null;
    }
  })();
  return session;
}

const iou = (a: Crop, b: Crop) => {
  const x0 = Math.max(a.x, b.x);
  const y0 = Math.max(a.y, b.y);
  const x1 = Math.min(a.x + a.w, b.x + b.w);
  const y1 = Math.min(a.y + a.h, b.y + b.h);
  const inter = Math.max(0, x1 - x0) * Math.max(0, y1 - y0);
  return inter / (a.w * a.h + b.w * b.h - inter || 1);
};

/**
 * Faces in an image, as boxes in fractions (0–1) of the image, biggest first.
 * Returns [] when nothing is found or the detector can't load (crops then fall back to the old rule).
 */
export async function detectFaces(src: CanvasImageSource, w: number, h: number): Promise<Crop[]> {
  const s = await getSession();
  if (!s || !ortModule) return [];
  // Letterbox into 320×240 so faces keep their shape.
  const scale = Math.min(W / w, H / h);
  const dw = w * scale;
  const dh = h * scale;
  const ox = (W - dw) / 2;
  const oy = (H - dh) / 2;
  const c = new OffscreenCanvas(W, H);
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, W, H);
  ctx.drawImage(src, 0, 0, w, h, ox, oy, dw, dh);
  const px = ctx.getImageData(0, 0, W, H).data;
  const input = new Float32Array(3 * W * H);
  for (let i = 0; i < W * H; i++) {
    input[i] = (px[i * 4] - 127) / 128;
    input[W * H + i] = (px[i * 4 + 1] - 127) / 128;
    input[2 * W * H + i] = (px[i * 4 + 2] - 127) / 128;
  }
  const out = await s.run({ [s.inputNames[0]]: new ortModule.Tensor('float32', input, [1, 3, H, W]) });
  const scores = out.scores.data as Float32Array; // [1, N, 2]
  const boxes = out.boxes.data as Float32Array; // [1, N, 4] x1,y1,x2,y2 in 0–1 of the 320×240 input
  const found: { box: Crop; score: number }[] = [];
  for (let i = 0; i < scores.length / 2; i++) {
    const score = scores[i * 2 + 1];
    if (score < MIN_SCORE) continue;
    // Undo the letterbox → fractions of the original image.
    const x1 = (boxes[i * 4] * W - ox) / dw;
    const y1 = (boxes[i * 4 + 1] * H - oy) / dh;
    const x2 = (boxes[i * 4 + 2] * W - ox) / dw;
    const y2 = (boxes[i * 4 + 3] * H - oy) / dh;
    const box = { x: Math.max(0, x1), y: Math.max(0, y1), w: Math.min(1, x2) - Math.max(0, x1), h: Math.min(1, y2) - Math.max(0, y1) };
    if (box.w > 0.005 && box.h > 0.005) found.push({ box, score });
  }
  // Non-maximum suppression.
  found.sort((a, b) => b.score - a.score);
  const keep: Crop[] = [];
  for (const f of found) if (keep.every((k) => iou(k, f.box) < NMS_IOU)) keep.push(f.box);
  const r = (v: number) => Math.round(v * 1000) / 1000;
  return keep
    .sort((a, b) => b.w * b.h - a.w * a.h)
    .slice(0, 12)
    .map((b) => ({ x: r(b.x), y: r(b.y), w: r(b.w), h: r(b.h) }));
}
