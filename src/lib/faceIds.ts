/**
 * Face fingerprints (docs/plans/faces/face-learning-plan.md §2.1, step 4): for each face box, a 2.5× square region
 * goes to YuNet (face_detection_yunet_2023mar, MIT, 0.23 MB) for 5 points (eyes, nose, mouth corners); the face
 * is lined up with SFace's 112×112 template (least-squares similarity transform) and SFace (int8, Apache-2.0,
 * 9.9 MB) gives 128 numbers. No YuNet face there → a plain square crop. Runs in the face workers at import,
 * or on the main thread (desktop native path, older projects). Same steps as the 2026-12-14 Python test.
 */
import type { InferenceSession } from 'onnxruntime-web';
import { encodeId } from '../model/faceIds';
import type { Crop } from '../model/types';
import { get2d, makeCanvas } from './canvas2d';

const N = 640; // YuNet's fixed input
const S = 112; // SFace's input
/** SFace / ArcFace reference points of an aligned face: eyes, nose tip, mouth corners. */
const REF = [
  [38.2946, 51.6963],
  [73.5318, 51.5014],
  [56.0252, 71.7366],
  [41.5493, 92.3655],
  [70.7299, 92.2041],
];

type Ort = typeof import('onnxruntime-web/wasm');

/**
 * The two model runs, on prepared RGBA pixels: YuNet on 640×640 → `[score, x0, y0, … x4, y4]` rows (640 px,
 * score over 0.5), SFace on an aligned 112×112 face → 128 numbers. Web: ONNX Runtime Web (here, in a worker);
 * desktop: native `ort` in Rust (`faces.ts`, rust-ab-round-2-plan.md R1, switch `rustAb.nativeFaceIds`).
 */
export interface FaceIdModels {
  yunet(rgba640: Uint8ClampedArray): Promise<number[][]>;
  sface(rgba112: Uint8ClampedArray): Promise<ArrayLike<number>>;
}
let sessions: Promise<{ ort: Ort; yunet: InferenceSession; sface: InferenceSession } | null> | null = null;

function getSessions() {
  sessions ??= (async () => {
    try {
      const ort = await import('onnxruntime-web/wasm');
      ort.env.wasm.numThreads = 1;
      ort.env.logLevel = 'error';
      const opts = { executionProviders: ['wasm'], logSeverityLevel: 3 as const };
      const [yunet, sface] = await Promise.all([
        ort.InferenceSession.create('/models/face_detection_yunet_2023mar.onnx', opts),
        ort.InferenceSession.create('/models/face_recognition_sface_2021dec_int8.onnx', opts),
      ]);
      return { ort, yunet, sface };
    } catch (e) {
      console.warn('Face fingerprints unavailable:', e);
      return null;
    }
  })();
  return sessions;
}

/** RGBA pixels → BGR planes 0–255 (cv.dnn.blobFromImage). */
function bgrPlanes(px: Uint8ClampedArray, w: number, h: number): Float32Array {
  const out = new Float32Array(3 * w * h);
  for (let i = 0; i < w * h; i++) {
    out[i] = px[i * 4 + 2];
    out[w * h + i] = px[i * 4 + 1];
    out[2 * w * h + i] = px[i * 4];
  }
  return out;
}

/** YuNet's raw outputs → `[score, 5 points]` rows for every cell scoring over 0.5 (no NMS needed: callers pick one per box). */
async function webYunetRows(s: NonNullable<Awaited<ReturnType<typeof getSessions>>>, px: Uint8ClampedArray): Promise<number[][]> {
  const out = await s.yunet.run({ input: new s.ort.Tensor('float32', bgrPlanes(px, N, N), [1, 3, N, N]) });
  const found: number[][] = [];
  for (const st of [8, 16, 32]) {
    const cols = N / st;
    const cls = out[`cls_${st}`].data as Float32Array;
    const obj = out[`obj_${st}`].data as Float32Array;
    const kp = out[`kps_${st}`].data as Float32Array;
    for (let i = 0; i < cls.length; i++) {
      const score = Math.sqrt(Math.min(1, Math.max(0, cls[i])) * Math.min(1, Math.max(0, obj[i])));
      if (score <= 0.5) continue;
      const r = Math.floor(i / cols);
      const c = i % cols;
      const row = [score];
      for (let n = 0; n < 5; n++) row.push((kp[i * 10 + 2 * n] + c) * st, (kp[i * 10 + 2 * n + 1] + r) * st);
      found.push(row);
    }
  }
  return found;
}

/** The web models (ONNX Runtime Web, WASM CPU), or null when they can't load. */
export async function webModels(): Promise<FaceIdModels | null> {
  const s = await getSessions();
  if (!s) return null;
  return {
    yunet: (px) => webYunetRows(s, px),
    sface: async (px) => {
      const res = await s.sface.run({ [s.sface.inputNames[0]]: new s.ort.Tensor('float32', bgrPlanes(px, S, S), [1, 3, S, S]) });
      return res[s.sface.outputNames[0]].data as Float32Array;
    },
  };
}

/** The web YuNet alone (for `alignedFaces` in a worker). */
export async function webYunet(): Promise<FaceIdModels['yunet'] | null> {
  return (await webModels())?.yunet ?? null;
}

/** Rows → each detection's 5 points (640 px), best score first. */
function landmarksOf(rows: number[][]): number[][][] {
  return [...rows].sort((a, b) => b[0] - a[0]).map((r) => Array.from({ length: 5 }, (_, n) => [r[1 + 2 * n], r[2 + 2 * n]]));
}

/** Least-squares similarity transform src → dst (2-D closed form): x' = a·x − b·y + tx, y' = b·x + a·y + ty. */
export function similarity2d(src: number[][], dst: number[][]) {
  const n = src.length;
  const ms = [src.reduce((s, p) => s + p[0], 0) / n, src.reduce((s, p) => s + p[1], 0) / n];
  const md = [dst.reduce((s, p) => s + p[0], 0) / n, dst.reduce((s, p) => s + p[1], 0) / n];
  let num1 = 0;
  let num2 = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    const xs = src[i][0] - ms[0];
    const ys = src[i][1] - ms[1];
    const xd = dst[i][0] - md[0];
    const yd = dst[i][1] - md[1];
    num1 += xs * xd + ys * yd;
    num2 += xs * yd - ys * xd;
    den += xs * xs + ys * ys;
  }
  const a = num1 / (den || 1);
  const b = num2 / (den || 1);
  return { a, b, tx: md[0] - (a * ms[0] - b * ms[1]), ty: md[1] - (b * ms[0] + a * ms[1]) };
}

/**
 * A fingerprint for each face box (fractions of the image `src`, `w`×`h` px). Boxes too small to recognise
 * (< 24 px) are skipped. Returns [] when the models can't load.
 */
export async function computeFaceIds(src: CanvasImageSource, w: number, h: number, boxes: Crop[], models?: FaceIdModels): Promise<{ box: Crop; id: string }[]> {
  if (!boxes.length) return [];
  const s = models ?? (await webModels());
  if (!s) return [];
  const out: { box: Crop; id: string }[] = [];
  for (const { box, px } of await alignedFaces(src, w, h, boxes, s.yunet)) out.push({ box, id: encodeId(await s.sface(px)) });
  return out;
}

/**
 * Each face box lined up for SFace: the aligned 112×112 RGBA pixels. YuNet's points come from `yunet`.
 * Split out so the desktop can run SFace natively on exactly these pixels (rust-ab-round-2-plan.md R1):
 * native SFace is bit-identical to the web one, native YuNet isn't (last-digit float differences move the
 * alignment), so YuNet stays on the web path and the fingerprints stay identical (user, 2026-12-15).
 */
export async function alignedFaces(src: CanvasImageSource, w: number, h: number, boxes: Crop[], yunet: FaceIdModels['yunet']): Promise<{ box: Crop; px: Uint8ClampedArray }[]> {
  const s = { yunet };
  const region = makeCanvas(N, N);
  const rg = get2d(region, { willReadFrequently: true });
  const face = makeCanvas(S, S);
  const fg = get2d(face, { willReadFrequently: true });
  const out: { box: Crop; px: Uint8ClampedArray }[] = [];
  /** YuNet on the square (x0, y0, side) of the photo → every detection's 5 points, in photo px. */
  const runRegion = async (x0: number, y0: number, side: number) => {
    rg.setTransform(1, 0, 0, 1, 0, 0);
    rg.fillStyle = '#000';
    rg.fillRect(0, 0, N, N);
    rg.setTransform(N / side, 0, 0, N / side, -x0 * (N / side), -y0 * (N / side));
    rg.drawImage(src, 0, 0, w, h);
    return landmarksOf(await s.yunet(rg.getImageData(0, 0, N, N).data)).map((k) => k.map(([x, y]) => [x * (side / N) + x0, y * (side / N) + y0]));
  };
  // One YuNet run on the whole photo finds the points of most faces (2026-12-14: per-face runs made import 5× slower).
  const whole = Math.max(w, h);
  const wholeFaces = await runRegion((w - whole) / 2, (h - whole) / 2, whole);
  for (const f of boxes) {
    const side = Math.max(f.w * w, f.h * h);
    if (side < 24) continue;
    const cx = (f.x + f.w / 2) * w;
    const cy = (f.y + f.h / 2) * h;
    // The whole-photo detection whose nose sits in this box; else a close-up run on a 2.5× square
    // around the face, but only for faces too small (< 48 px in the 640 view) to be found in the whole photo.
    const inBox = (k: number[][]) => k[2][0] >= f.x * w && k[2][0] <= (f.x + f.w) * w && k[2][1] >= f.y * h && k[2][1] <= (f.y + f.h) * h;
    let k = wholeFaces.find(inBox);
    if (!k && side * (N / whole) < 48) {
      const big = side * 2.5;
      const near = await runRegion(cx - big / 2, cy - big / 2, big);
      k = near.sort((p, q) => (p[2][0] - cx) ** 2 + (p[2][1] - cy) ** 2 - ((q[2][0] - cx) ** 2 + (q[2][1] - cy) ** 2))[0];
    }
    fg.setTransform(1, 0, 0, 1, 0, 0);
    fg.fillStyle = '#000';
    fg.fillRect(0, 0, S, S);
    if (k) {
      // Lined up with the template: photo px → 112×112.
      const t = similarity2d(k, REF);
      fg.setTransform(t.a, t.b, -t.b, t.a, t.tx, t.ty);
    } else {
      const sq = side * 1.15;
      fg.setTransform(S / sq, 0, 0, S / sq, -(cx - sq / 2) * (S / sq), -(cy - sq / 2) * (S / sq));
    }
    fg.drawImage(src, 0, 0, w, h);
    out.push({ box: f, px: fg.getImageData(0, 0, S, S).data });
  }
  return out;
}
