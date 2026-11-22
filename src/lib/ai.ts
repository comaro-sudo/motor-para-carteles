/**
 * Clean-up AI pack (image-cleanup-plan.md M3), main-thread side: one lazy worker (aiWorker.ts) that
 * keeps its models loaded. Nothing here runs unless the user clicks an AI button in Clean….
 */
import type { Crop } from '../model/types';

let worker: Worker | null = null;
let nextId = 1;
const waiting = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();

function getWorker(): Worker {
  if (worker) return worker;
  worker = new Worker(new URL('./aiWorker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = (e: MessageEvent) => {
    const w = waiting.get(e.data.id);
    if (!w) return;
    waiting.delete(e.data.id);
    if (e.data.type === 'error') w.reject(new Error(e.data.error));
    else w.resolve(e.data);
  };
  return worker;
}

function call<T>(msg: object, transfer: Transferable[]): Promise<T> {
  const id = nextId++;
  return new Promise<T>((resolve, reject) => {
    waiting.set(id, { resolve: resolve as (v: unknown) => void, reject });
    getWorker().postMessage({ ...msg, id }, transfer);
  });
}

/** Text regions in an image (fractions), biggest first. Scene text (graffiti, shirt prints) is found too: review. */
export async function findText(blob: Blob): Promise<Crop[]> {
  const bitmap = await createImageBitmap(blob);
  return (await call<{ boxes: Crop[] }>({ type: 'text', bitmap }, [bitmap])).boxes;
}

/** MI-GAN fill of the masked pixels (mask: 255 keep, 0 fill). Returns the whole image (RGBA). */
export async function inpaint(image: ImageData, mask: Uint8Array): Promise<Uint8ClampedArray> {
  const rgba = new Uint8ClampedArray(image.data);
  return (await call<{ rgba: Uint8ClampedArray }>({ type: 'inpaint', rgba, width: image.width, height: image.height, mask }, [rgba.buffer, mask.buffer])).rgba;
}
