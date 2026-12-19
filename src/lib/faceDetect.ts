/**
 * Face detection itself (runs inside faceWorker.ts; `faces.ts` is the pool in front of it).
 * Model: Ultra-Light-Fast face detector (RFB-320, 1.2 MB, MIT), run locally with
 * ONNX Runtime Web (WASM, CPU). Model in public/models/; the runtime is bundled by Vite (see public/models/README.md).
 */
import type { InferenceSession } from 'onnxruntime-web';
import type { Crop } from '../model/types';
import { aiUltraface } from './backend';
import { get2d, makeCanvas, releaseCanvas, type AnyCanvas } from './canvas2d';
import { addTileFaces, cutFaces, edgeWindows, fromWindow, MIRROR_PAD } from '../model/edgeFaces';

const W = 320;
const H = 240;
const MIN_SCORE = 0.75;
const RETRY_SCORE = 0.8;
const NMS_IOU = 0.3;

let session: Promise<InferenceSession | null> | null = null;
let ortModule: typeof import('onnxruntime-web/wasm') | null = null;

async function getSession(): Promise<InferenceSession | null> {
  session ??= (async () => {
    try {
      const ort = await import('onnxruntime-web/wasm');
      // The runtime files are bundled by Vite (same origin, offline); no separate /ort/ copy.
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

/** A detection with its score (kept down to `NEAR_MISS` for learning; face-learning-plan.md §2.3). */
export interface FaceCandidate {
  box: Crop;
  score: number;
}
/** Detections this sure are kept as near misses (not used as faces), so the user's drawn faces can be matched to them. */
export const NEAR_MISS = 0.5;
export { MIN_SCORE as DEFAULT_FACE_SCORE };

/**
 * Faces in an image, as boxes in fractions (0–1) of the image, biggest first.
 * Returns [] when nothing is found or the detector can't load (crops then fall back to the old rule).
 */
export async function detectFacesHere(src: CanvasImageSource, w: number, h: number): Promise<Crop[]> {
  return (await detectFacesAndCandidates(src, w, h)).faces;
}

/**
 * Faces at `threshold` (0.75 unless the engine learned another one from the user's corrections), plus
 * every candidate down to `NEAR_MISS` with its score. Same detector runs as before: the passes simply
 * keep the lower scores too.
 */
export async function detectFacesAndCandidates(src: CanvasImageSource, w: number, h: number, threshold = MIN_SCORE, tiles = false, edges = false): Promise<{ faces: Crop[]; candidates: FaceCandidate[]; edgeFaces?: Crop[] }> {
  // Two downscales see different faces (the direct one keeps small sharp faces, the stepped one
  // dim ones), so both run and their faces are merged.
  const found = [...(await detectPass(src, w, h, { stepped: false, stretch: false, minScore: NEAR_MISS })), ...(await detectPass(src, w, h, { stepped: true, stretch: false, minScore: NEAR_MISS }))];
  // Nothing found: try again on a grayscale, contrast-stretched copy (dark stage photos with
  // coloured light, e.g. BRAILLE's magenta-lit singer). Stricter score, since it is a retry.
  const retry = found.some((f) => f.score >= threshold) ? [] : await detectPass(src, w, h, { stepped: true, stretch: true, minScore: NEAR_MISS });
  const normal = finalizeAll(found, retry, threshold);
  const cut = async (known: Crop[]) => (edges ? { edgeFaces: cutFaces(await searchMirrored(src, w, h), known, MIN_SCORE).map(round3) } : {});
  if (!tiles) return { ...normal, ...(await cut(normal.faces)) };
  // A closer look at enlarged windows for faces too small or dim above (edge-faces-plan.md §5: 9 of 19 missed BRAILLE faces).
  const close = (await searchEdges(src, w, h)).map(({ box, score }) => ({ box: round3(box), score: r3(score) }));
  const { faces, added } = addTileFaces(normal.faces, close, Math.max(threshold, MIN_SCORE));
  return { faces, candidates: [...normal.candidates, ...added], ...(await cut(faces)) };
}

const r3 = (v: number) => Math.round(v * 1000) / 1000;
const round3 = (b: Crop): Crop => ({ x: r3(b.x), y: r3(b.y), w: r3(b.w), h: r3(b.h) });

/** Detections on the photo extended with its own mirror image: half a face and its reflection read as a whole one. */
async function searchMirrored(src: CanvasImageSource, w: number, h: number): Promise<FaceCandidate[]> {
  // Half size is plenty for a 320×240 detector and keeps the extended canvas small.
  const k = Math.min(1, 1280 / Math.max(w, h));
  const pw = Math.round(w * k);
  const ph = Math.round(h * k);
  const c = makeCanvas(Math.round(pw * (1 + 2 * MIRROR_PAD)), Math.round(ph * (1 + 2 * MIRROR_PAD)));
  const g = get2d(c);
  g.imageSmoothingQuality = 'high';
  for (const ty of [-1, 0, 1])
    for (const tx of [-1, 0, 1]) {
      g.setTransform(tx ? -1 : 1, 0, 0, ty ? -1 : 1, pw * MIRROR_PAD + (tx > 0 ? 2 * pw : 0), ph * MIRROR_PAD + (ty > 0 ? 2 * ph : 0));
      g.drawImage(src, 0, 0, pw, ph);
    }
  const out = await detectPass(c, c.width, c.height, { stepped: true, stretch: false, minScore: NEAR_MISS });
  releaseCanvas(c);
  return out;
}

/** NMS over everything (highest score first), then the faces = candidates at the threshold (retry pass: stricter). */
function finalizeAll(found: FaceCandidate[], retry: FaceCandidate[], threshold: number) {
  const retryScore = threshold + (RETRY_SCORE - MIN_SCORE);
  const all = [...found, ...retry.map((f) => ({ ...f, retry: true }))].sort((a, b) => b.score - a.score);
  const keep: (FaceCandidate & { retry?: boolean })[] = [];
  for (const f of all) if (keep.every((k) => iou(k.box, f.box) < NMS_IOU)) keep.push(f);
  const r = (v: number) => Math.round(v * 1000) / 1000;
  const round = (b: Crop) => ({ x: r(b.x), y: r(b.y), w: r(b.w), h: r(b.h) });
  const faces = keep
    .filter((f) => f.score >= (f.retry ? retryScore : threshold))
    .map((f) => f.box)
    .sort((a, b) => b.w * b.h - a.w * a.h)
    .slice(0, 12)
    .map(round);
  const candidates = keep.slice(0, 24).map((f) => ({ box: round(f.box), score: r(f.score) }));
  return { faces, candidates };
}

interface Pass {
  /** Halve the image step by step before the final draw (a CPU canvas aliases big downscales and hides dim faces). */
  stepped: boolean;
  /** Grayscale + contrast stretch (see stretchLevels). */
  stretch: boolean;
  minScore: number;
}

/** Grayscale, stretched to the 1st–99.5th percentile, gamma 0.7 (lifts dark faces). In place. */
function stretchLevels(px: Uint8ClampedArray) {
  const n = px.length / 4;
  const hist = new Uint32Array(256);
  const g = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    g[i] = Math.round(0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2]);
    hist[g[i]]++;
  }
  const pct = (p: number) => {
    let acc = 0;
    for (let v = 0; v < 256; v++) if ((acc += hist[v]) >= n * p) return v;
    return 255;
  };
  const lo = pct(0.01);
  const span = Math.max(1, pct(0.995) - lo);
  for (let i = 0; i < n; i++) {
    const v = Math.round(Math.pow(Math.min(1, Math.max(0, (g[i] - lo) / span)), 0.7) * 255);
    px[i * 4] = px[i * 4 + 1] = px[i * 4 + 2] = v;
  }
}

function prepareFacePass(src: CanvasImageSource, w: number, h: number, pass: Pass) {
  const scale = Math.min(W / w, H / h);
  const dw = w * scale;
  const dh = h * scale;
  const ox = (W - dw) / 2;
  const oy = (H - dh) / 2;
  const c = makeCanvas(W, H);
  const ctx = get2d(c, { willReadFrequently: true });
  let img: CanvasImageSource = src;
  let iw = w;
  let ih = h;
  while (pass.stepped && iw > dw * 2) {
    const nw = Math.round(iw / 2);
    const nh = Math.round(ih / 2);
    const step = makeCanvas(nw, nh);
    const sc = get2d(step);
    sc.imageSmoothingQuality = 'high';
    sc.drawImage(img, 0, 0, iw, ih, 0, 0, nw, nh);
    // The previous half-size copy is used up: free it now (memory-plan.md), not at garbage collection.
    if (img !== src) releaseCanvas(img as AnyCanvas);
    img = step;
    iw = nw;
    ih = nh;
  }
  if (pass.stepped) ctx.imageSmoothingQuality = 'high';
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, W, H);
  ctx.drawImage(img, 0, 0, iw, ih, ox, oy, dw, dh);
  if (img !== src) releaseCanvas(img as AnyCanvas);
  const px = ctx.getImageData(0, 0, W, H).data;
  if (pass.stretch) stretchLevels(px);
  return { px, ox, oy, dw, dh };
}

/** Desktop native `ort` face detection using the exact same letterbox/stretch passes and NMS. */
export async function detectFacesNative(src: CanvasImageSource, w: number, h: number, threshold = MIN_SCORE): Promise<{ faces: Crop[]; candidates: FaceCandidate[] }> {
  const runPass = async (pass: Pass): Promise<{ box: Crop; score: number }[]> => {
    const { px, ox, oy, dw, dh } = prepareFacePass(src, w, h, pass);
    const dets = await aiUltraface(px, pass.minScore);
    const out: { box: Crop; score: number }[] = [];
    for (const [bx1, by1, bx2, by2, score] of dets) {
      const x1 = (bx1 * W - ox) / dw;
      const y1 = (by1 * H - oy) / dh;
      const x2 = (bx2 * W - ox) / dw;
      const y2 = (by2 * H - oy) / dh;
      const box = { x: Math.max(0, x1), y: Math.max(0, y1), w: Math.min(1, x2) - Math.max(0, x1), h: Math.min(1, y2) - Math.max(0, y1) };
      if (box.w > 0.005 && box.h > 0.005) out.push({ box, score });
    }
    return out;
  };
  const found = [
    ...(await runPass({ stepped: false, stretch: false, minScore: NEAR_MISS })),
    ...(await runPass({ stepped: true, stretch: false, minScore: NEAR_MISS })),
  ];
  const retry = found.some((f) => f.score >= threshold) ? [] : await runPass({ stepped: true, stretch: true, minScore: NEAR_MISS });
  return finalizeAll(found, retry, threshold);
}

async function detectPass(src: CanvasImageSource, w: number, h: number, pass: Pass): Promise<{ box: Crop; score: number }[]> {
  const s = await getSession();
  if (!s || !ortModule) return [];
  const { px, ox, oy, dw, dh } = prepareFacePass(src, w, h, pass);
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
    if (score < pass.minScore) continue;
    // Undo the letterbox → fractions of the original image.
    const x1 = (boxes[i * 4] * W - ox) / dw;
    const y1 = (boxes[i * 4 + 1] * H - oy) / dh;
    const x2 = (boxes[i * 4 + 2] * W - ox) / dw;
    const y2 = (boxes[i * 4 + 3] * H - oy) / dh;
    const box = { x: Math.max(0, x1), y: Math.max(0, y1), w: Math.min(1, x2) - Math.max(0, x1), h: Math.min(1, y2) - Math.max(0, y1) };
    if (box.w > 0.005 && box.h > 0.005) found.push({ box, score });
  }
  return found;
}

/**
 * Every detection (score ≥ `minScore`) in the windows along the photo's edges, in photo fractions
 * (edge-faces-plan.md). Not used by imports yet: preview and measurement first.
 */
export async function searchEdges(src: CanvasImageSource, w: number, h: number, minScore = NEAR_MISS, zoom = 2): Promise<{ box: Crop; score: number }[]> {
  const out: { box: Crop; score: number }[] = [];
  for (const win of edgeWindows(w, h, zoom)) {
    const pw = Math.max(1, Math.round(win.w * w));
    const ph = Math.max(1, Math.round(win.h * h));
    const c = makeCanvas(pw, ph);
    get2d(c).drawImage(src, Math.round(win.x * w), Math.round(win.y * h), pw, ph, 0, 0, pw, ph);
    for (const f of await detectPass(c, pw, ph, { stepped: true, stretch: false, minScore })) out.push({ box: fromWindow(f.box, win), score: f.score });
    releaseCanvas(c);
  }
  return out;
}
