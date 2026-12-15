/**
 * Web Worker: face detection off the main thread (on-hold-plan.md §1, 2026-11-22). The detector code is
 * unchanged (faceDetect.ts); here it simply runs where clean-up, React and the other imports can't stall it.
 * Since 2026-12-14 it also computes face fingerprints (faceIds.ts; face-learning-plan.md §2.1), as a separate
 * job run in the background after import, so imports stay as fast as before.
 * Messages in: { id, bitmap, threshold } (detect) or { id, bitmap, boxes } (fingerprints)
 * · out: { id, faces, candidates } or { id, ids } (empty when the models can't load).
 */
import type { Crop } from '../model/types';
import { detectFacesAndCandidates, type FaceCandidate } from './faceDetect';
import { computeFaceIds } from './faceIds';

self.onmessage = async (e: MessageEvent) => {
  const { id, bitmap, threshold, boxes } = e.data as { id: number; bitmap: ImageBitmap; threshold?: number; boxes?: Crop[] };
  if (boxes) {
    let ids: { box: Crop; id: string }[] = [];
    try {
      ids = await computeFaceIds(bitmap, bitmap.width, bitmap.height, boxes);
    } catch (err) {
      console.warn('face fingerprints failed', err);
    } finally {
      bitmap.close();
    }
    (self as unknown as Worker).postMessage({ id, ids });
    return;
  }
  let faces: Crop[] = [];
  let candidates: FaceCandidate[] = [];
  try {
    ({ faces, candidates } = await detectFacesAndCandidates(bitmap, bitmap.width, bitmap.height, threshold));
  } catch (err) {
    console.warn('face detection failed', err);
  } finally {
    bitmap.close();
  }
  (self as unknown as Worker).postMessage({ id, faces, candidates });
};
