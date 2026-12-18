/**
 * Lets the flyer renderer (`attrs.ts` + Konva) run in a Web Worker (rust-ui-port-plan.md U1, option B: the
 * same Konva code on several cores, so thumbnails and exports stay identical to the editor). The only DOM the
 * renderer touches is `document.createElement('canvas')`; here that returns an OffscreenCanvas. Konva sees no
 * `window`, so it runs in its non-browser mode (no stage DOM). Import this module FIRST in the worker.
 */
const g = self as unknown as { document?: unknown };
if (!g.document) {
  g.document = {
    createElement: (tag: string) => (tag === 'canvas' ? Object.assign(new OffscreenCanvas(300, 150), { style: {} }) : { style: {} }),
  };
}
export {};
