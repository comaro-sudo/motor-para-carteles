/**
 * Web Worker: the clean-up AI pack (image-cleanup-plan.md M3). Loaded only when the user asks for it
 * (Clean… → "Find text (AI)" / "Preview AI fill"); each model loads on first use and stays loaded.
 *   - Text detector: PP-OCRv4 det (4.7 MB, Apache-2.0) → probability map → boxes (model/imaging/textBoxes).
 *   - Inpainting: MI-GAN pipeline v2 (28 MB, MIT): image + mask (255 keep, 0 fill) → filled image, any size.
 * CPU (WASM, 1 thread): reliable everywhere; a manual tool can take a few seconds.
 *
 * Messages in:  { type: 'text', id, bitmap } · { type: 'inpaint', id, rgba, width, height, mask }
 * Messages out: { type: 'text', id, boxes } · { type: 'inpaint', id, rgba } · { type: 'error', id, error }
 */
import type { InferenceSession } from 'onnxruntime-web/webgpu';
import { detectorSize, textBoxes } from '../model/imaging/textBoxes';

let ort: typeof import('onnxruntime-web/webgpu') | null = null;
const sessions = new Map<string, Promise<InferenceSession>>();

function load(file: string): Promise<InferenceSession> {
  let s = sessions.get(file);
  if (!s) {
    s = (async () => {
      ort ??= await import('onnxruntime-web/webgpu');
      ort.env.wasm.numThreads = 1;
      ort.env.logLevel = 'error';
      return ort.InferenceSession.create(`/models/${file}`, { executionProviders: ['wasm'], logSeverityLevel: 3 });
    })();
    sessions.set(file, s);
  }
  return s;
}

async function findText(bitmap: ImageBitmap) {
  const { w, h } = detectorSize(bitmap.width, bitmap.height);
  const c = new OffscreenCanvas(w, h);
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  const px = g.getImageData(0, 0, w, h).data;
  const x = new Float32Array(3 * w * h);
  const mean = [0.485, 0.456, 0.406];
  const std = [0.229, 0.224, 0.225];
  for (let i = 0; i < w * h; i++) for (let k = 0; k < 3; k++) x[k * w * h + i] = (px[i * 4 + k] / 255 - mean[k]) / std[k];
  const s = await load('ppocr-det.onnx');
  const out = await s.run({ [s.inputNames[0]]: new ort!.Tensor('float32', x, [1, 3, h, w]) });
  return textBoxes(out[s.outputNames[0]].data as Float32Array, w, h);
}

async function inpaint(rgba: Uint8ClampedArray, width: number, height: number, mask: Uint8Array) {
  const n = width * height;
  const img = new Uint8Array(3 * n);
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) img[k * n + i] = rgba[i * 4 + k];
  const s = await load('migan-pipeline-v2.onnx');
  const out = await s.run({ image: new ort!.Tensor('uint8', img, [1, 3, height, width]), mask: new ort!.Tensor('uint8', mask, [1, 1, height, width]) });
  const r = out[s.outputNames[0]].data as Uint8Array;
  const res = new Uint8ClampedArray(4 * n);
  for (let i = 0; i < n; i++) {
    res[i * 4] = r[i];
    res[i * 4 + 1] = r[n + i];
    res[i * 4 + 2] = r[2 * n + i];
    res[i * 4 + 3] = 255;
  }
  return res;
}

self.onmessage = async (e: MessageEvent) => {
  const m = e.data;
  const post = (msg: object, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(msg, transfer);
  try {
    if (m.type === 'text') post({ type: 'text', id: m.id, boxes: await findText(m.bitmap) });
    else if (m.type === 'inpaint') {
      const rgba = await inpaint(m.rgba, m.width, m.height, m.mask);
      post({ type: 'inpaint', id: m.id, rgba }, [rgba.buffer]);
    }
  } catch (err) {
    post({ type: 'error', id: m.id, error: err instanceof Error ? err.message : String(err) });
  }
};
