/**
 * Cross-engine 2D canvas helper: uses `OffscreenCanvas` when available (Chromium, WebView2,
 * Safari 17+, Web Workers), falling back to `HTMLCanvasElement` on WebKit builds without
 * `OffscreenCanvas` (e.g. older WebKitGTK / WinCairo).
 */
export type AnyCanvas = OffscreenCanvas | HTMLCanvasElement;
export type AnyCtx2D = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;

export function makeCanvas(width: number, height: number): AnyCanvas {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(width, height);
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  return c;
}

export function get2d(c: AnyCanvas, opts?: CanvasRenderingContext2DSettings): AnyCtx2D {
  return c.getContext('2d', opts) as AnyCtx2D;
}

export function canvasToBlob(c: AnyCanvas, type: string, quality?: number): Promise<Blob> {
  if ('convertToBlob' in c) return c.convertToBlob({ type, quality });
  return new Promise((resolve, reject) =>
    c.toBlob((b) => (b ? resolve(b) : reject(new Error('Canvas encoding failed'))), type, quality),
  );
}
