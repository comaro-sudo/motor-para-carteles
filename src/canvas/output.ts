/**
 * Every image that leaves the canvas code: gallery thumbnails, PNG exports and the pictures inside PDFs. With
 * `rustAb.workerRender` they are drawn in the render workers (several at once), and on the page in software mode
 * when a worker can't, so all of them have the same pixels. Off: on the page, as before.
 */
import { rustAb } from '../lib/rustAb';
import type { FlyerDoc } from '../model/types';
import { renderPng, renderThumbnail } from './render';
import { RENDER_WORKERS, renderInWorker } from './renderPool';

/** How many images are worth asking for at once (a few wait in each worker, so none runs dry). */
export const outputsAtOnce = () => (rustAb.workerRender ? RENDER_WORKERS * 3 : 1);

export async function pngOf(doc: FlyerDoc): Promise<Blob> {
  if (!rustAb.workerRender) return renderPng(doc);
  return (await renderInWorker(doc, 1, 'image/png')) ?? renderPng(doc, true);
}

/** Small JPEG data URL for the gallery. */
export async function thumbOf(doc: FlyerDoc, width = 320): Promise<string> {
  if (!rustAb.workerRender) return renderThumbnail(doc, width);
  const blob = await renderInWorker(doc, width / doc.artboard.width, 'image/jpeg', 0.85);
  if (!blob) return renderThumbnail(doc, width, true);
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}
