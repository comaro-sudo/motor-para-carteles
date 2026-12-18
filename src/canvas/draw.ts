/**
 * Draws a FlyerDoc with Konva. Shared by the page (`render.ts`) and the render workers (`renderWorker.ts`), so
 * thumbnails and exports made in a worker run exactly the editor's drawing code (rust-ui-port-plan.md U1,
 * option B). `imageOf` gives the decoded image for an asset id (an <img> on the page, an ImageBitmap in a worker).
 */
import Konva from 'konva';
import type { FlyerDoc } from '../model/types';
import { imageAttrs, isFiltered, labelAttrs, outlinePad, setSoftwareCanvases, softwareCanvas, tapeAttrs, textAttrs, textPathAttrs } from './attrs';

/**
 * `software`: every canvas of this render is CPU-backed, so the page and a render worker draw the same pixels
 * (they differ by a few levels on photos when the page uses the GPU). Synchronous, so swapping Konva's canvas
 * factory for the duration is safe.
 */
export function drawDoc(doc: FlyerDoc, scale: number, imageOf: (assetId: string) => HTMLImageElement | null, software = false): HTMLCanvasElement {
  const makeCanvas = Konva.Util.createCanvasElement;
  if (software) {
    Konva.Util.createCanvasElement = () => softwareCanvas(makeCanvas.call(Konva.Util));
    setSoftwareCanvases(true);
  }
  try {
    return drawWith(doc, scale, imageOf);
  } finally {
    if (software) {
      Konva.Util.createCanvasElement = makeCanvas;
      setSoftwareCanvases(false);
    }
  }
}

function drawWith(doc: FlyerDoc, scale: number, imageOf: (assetId: string) => HTMLImageElement | null): HTMLCanvasElement {
  const ab = doc.artboard;
  // On the page Konva wants a container; in a worker it runs in its non-browser mode without one.
  const container = Konva.isBrowser ? document.createElement('div') : (undefined as unknown as HTMLDivElement);
  const stage = new Konva.Stage({ container, width: ab.width, height: ab.height });
  try {
    const layer = new Konva.Layer();
    stage.add(layer);
    layer.add(new Konva.Rect({ width: ab.width, height: ab.height, fill: ab.background }));
    for (const el of doc.elements) {
      if (el.type === 'text') {
        const label = labelAttrs(el, ab);
        if (label) layer.add(new Konva.Shape(label));
        layer.add(el.arc ? new Konva.TextPath(textPathAttrs(el, ab)) : new Konva.Text(textAttrs(el, ab)));
      } else {
        const img = imageOf(el.assetId);
        const node = new Konva.Image(imageAttrs(el, ab, img, el.cutout ? imageOf(el.cutout.maskId) : null));
        layer.add(node);
        if (img && isFiltered(el)) node.cache({ pixelRatio: Math.min(1, scale * 1.5) || 1, offset: outlinePad(el, ab) });
        const tape = tapeAttrs(el, ab);
        if (tape) layer.add(new Konva.Shape(tape));
      }
    }
    layer.draw();
    return stage.toCanvas({ pixelRatio: scale });
  } finally {
    // Free the layer's full-size canvases and the filter caches now, not at garbage collection
    // (memory-plan.md: they held GPU memory between thumbnails). Pixels already went into the returned canvas.
    for (const l of stage.getLayers()) {
      for (const n of l.getChildren()) n.clearCache();
      l.getCanvas().setSize(0, 0);
      l.getHitCanvas().setSize(0, 0);
    }
    stage.destroy();
  }
}
