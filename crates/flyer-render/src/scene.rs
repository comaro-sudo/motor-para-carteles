//! The port of `src/canvas/draw.ts` `drawDoc(doc, scale, imageOf, true)` and the Konva code it runs
//! (flyer-render-plan.md §2, stages R2–R4). It makes the browser's canvas calls through the `Renderer`.
//!
//! R1 (2026-12-25): not ported yet, so it makes no calls and every flyer differs from its trace at the first call.
//! R2 starts here: Konva's stage, layer and scene canvases, the background rect, plain photos.

use crate::inputs::Inputs;
use crate::render::Renderer;

/// Draws the flyer; the canvas that holds the result (what `stage.toCanvas` returns), if any.
pub fn draw(_r: &mut Renderer, _inputs: &Inputs) -> Option<i64> {
    None
}
