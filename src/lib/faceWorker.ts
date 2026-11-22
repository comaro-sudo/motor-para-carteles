/**
 * Web Worker: face detection off the main thread (on-hold-plan.md §1, 2026-11-22). The detector code is
 * unchanged (faceDetect.ts); here it simply runs where clean-up, React and the other imports can't stall it.
 * Messages in: { id, bitmap } · out: { id, faces } (faces = [] when the model can't load).
 */
import { detectFacesHere } from './faceDetect';

self.onmessage = async (e: MessageEvent) => {
  const { id, bitmap } = e.data as { id: number; bitmap: ImageBitmap };
  let faces: unknown[] = [];
  try {
    faces = await detectFacesHere(bitmap, bitmap.width, bitmap.height);
  } catch (err) {
    console.warn('face detection failed', err);
  } finally {
    bitmap.close();
  }
  (self as unknown as Worker).postMessage({ id, faces });
};
