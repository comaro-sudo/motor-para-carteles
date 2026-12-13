import { keyGradient, patchFill, repairTwin, type Pixels } from '../model/imaging/repair';
import type { Crop } from '../model/types';
import { initImagingWasm, runWasmKeyGradient, runWasmPatchFill } from './imagingWasm';

self.onmessage = async (e: MessageEvent<{ image: Pixels; donor?: Pixels; boxes: Crop[]; mode: 'patch' | 'twin' | 'gradient' }>) => {
  try {
    const { image, donor, boxes, mode } = e.data;
    if (mode === 'gradient') {
      await initImagingWasm();
      if (!runWasmKeyGradient(image)) keyGradient(image);
    } else if (mode === 'twin' && donor) repairTwin(image, donor, boxes);
    else {
      await initImagingWasm();
      if (!runWasmPatchFill(image, boxes)) patchFill(image, boxes);
    }
    self.postMessage({ image }, { transfer: [image.data.buffer] });
  } catch (error) { self.postMessage({ error: error instanceof Error ? error.message : String(error) }); }
};
