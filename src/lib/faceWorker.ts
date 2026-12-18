/**
 * Web Worker: face detection off the main thread (on-hold-plan.md §1, 2026-11-22). The detector code is
 * unchanged (faceDetect.ts); here it simply runs where clean-up, React and the other imports can't stall it.
 * Since 2026-12-14 it also computes face fingerprints (faceIds.ts; face-learning-plan.md §2.1), as a separate
 * job run in the background after import, so imports stay as fast as before.
 * Messages in: { id, bitmap, threshold } (detect), { id, bitmap, boxes } (fingerprints) or
 * { id, bitmap, boxes, align: true } (aligned 112×112 faces only, for native SFace on the desktop)
 * · out: { id, faces, candidates }, { id, ids } or { id, aligned } (empty when the models can't load).
 */
import type { Crop } from '../model/types';
import { detectFacesAndCandidates, type FaceCandidate } from './faceDetect';
import { alignedFaces, computeFaceIds, webYunet } from './faceIds';

self.onmessage = async (e: MessageEvent) => {
  const { id, bitmap, threshold, tiles, edges, boxes, align } = e.data as { id: number; bitmap: ImageBitmap; threshold?: number; tiles?: boolean; edges?: boolean; boxes?: Crop[]; align?: boolean };
  if (boxes && align) {
    let aligned: { box: Crop; px: Uint8ClampedArray }[] = [];
    try {
      const yunet = await webYunet();
      if (yunet) aligned = await alignedFaces(bitmap, bitmap.width, bitmap.height, boxes, yunet);
    } catch (err) {
      console.warn('face alignment failed', err);
    } finally {
      bitmap.close();
    }
    (self as unknown as Worker).postMessage({ id, aligned }, aligned.map((f) => f.px.buffer as ArrayBuffer));
    return;
  }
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
  let edgeFaces: Crop[] | undefined;
  try {
    ({ faces, candidates, edgeFaces } = await detectFacesAndCandidates(bitmap, bitmap.width, bitmap.height, threshold, tiles, edges));
  } catch (err) {
    console.warn('face detection failed', err);
  } finally {
    bitmap.close();
  }
  (self as unknown as Worker).postMessage({ id, faces, candidates, edgeFaces });
};
