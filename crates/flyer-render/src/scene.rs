//! The port of `src/canvas/draw.ts` `drawDoc(doc, scale, imageOf, true)` as `renderThumbnail(doc, width, true)`
//! runs it (flyer-render-plan.md §2), through the Konva core in `konva.rs`.
//!
//! R2 (2026-12-25): the stage, the layer, the background, plain photos (crop, position, rotation, opacity), the
//! export canvas and the clean-up. What later stages port stops the render with `Unported`, naming it: text and
//! labels (R3), filters, mirrored crops, soft fill and tape (R4).

use crate::inputs::Inputs;
use crate::konva::{node_transform, release, draw_layer, Node, SceneCanvas, Shape, DEVICE_PIXEL_RATIO};
use crate::render::Renderer;
use serde_json::Value;

/// A part of the drawing chain not ported yet.
#[derive(Debug)]
pub struct Unported(pub String);

fn f(v: &Value) -> f64 {
    v.as_f64().unwrap_or(0.0)
}

/// `isFiltered` (attrs.ts): the image is cached with Konva filters.
fn is_filtered(el: &Value) -> bool {
    ["cutout", "finish", "outline", "levels", "duotone", "tint"].iter().any(|k| !el[*k].is_null())
        || el["grayscale"].as_bool().unwrap_or(false)
        || ["contrast", "saturation", "luminance"].iter().any(|k| el[*k].as_f64().is_some_and(|v| v != 0.0))
}

/// `cropNeedsMirror` (model/mirror.ts): the crop reaches outside the photo.
fn crop_needs_mirror(c: &Value) -> bool {
    let (x, y, w, h) = (f(&c["x"]), f(&c["y"]), f(&c["w"]), f(&c["h"]));
    x < 0.0 || y < 0.0 || x + w > 1.0 || y + h > 1.0
}

/// Draws the flyer; the canvas `stage.toCanvas` returns (the one `renderThumbnail` encodes).
pub fn draw(r: &mut Renderer, inputs: &Inputs) -> Result<Option<i64>, Unported> {
    let doc = &inputs.doc;
    let ab = &doc["artboard"];
    let (ab_w, ab_h) = (f(&ab["width"]), f(&ab["height"]));
    // renderThumbnail: scale = width / artboard width.
    let scale = inputs.width / ab_w;
    // Every canvas this render makes, in order: drawDoc frees all but the result at the end.
    let mut made: Vec<i64> = vec![];

    // new Konva.Stage: only its buffer hit canvas (not made here).
    // new Konva.Layer: its scene canvas at the device pixel ratio, then `_setSmoothEnabled`.
    let mut layer = SceneCanvas::new(r, 0.0, 0.0, DEVICE_PIXEL_RATIO);
    made.push(layer.id);
    layer.set_smoothing(r, true);
    // stage.add(layer): `_setSize`, `_setSmoothEnabled`, `layer.draw()` (nothing in it yet).
    layer.set_size(r, ab_w, ab_h);
    layer.set_smoothing(r, true);
    draw_layer(r, &layer, &[]);

    let mut children = vec![Node {
        transform: node_transform(0.0, 0.0, 0.0, 1.0, 1.0),
        opacity: 1.0,
        visible: true,
        shape: Shape::Rect { width: ab_w, height: ab_h, fill: ab["background"].as_str().unwrap_or("").to_string() },
    }];
    for el in doc["elements"].as_array().map(Vec::as_slice).unwrap_or(&[]) {
        if el["type"] == "text" {
            return Err(Unported(if el["label"].is_null() { "text (R3)" } else { "label (R3)" }.into()));
        }
        let asset = el["assetId"].as_str().and_then(|id| inputs.assets.get(id));
        let w = f(&el["w"]) * ab_w;
        let h = w * f(&el["aspect"]);
        if let Some(a) = asset {
            if el["softFill"].as_bool().unwrap_or(false) {
                return Err(Unported("soft fill (R4)".into()));
            }
            if el["mirrorPad"].as_bool().unwrap_or(false) && el["crop"].is_object() && crop_needs_mirror(&el["crop"]) {
                return Err(Unported("mirrored crop (R4)".into()));
            }
            if is_filtered(el) {
                return Err(Unported("filters (R4)".into()));
            }
            let _ = a;
        }
        let crop = match (&el["crop"], asset) {
            (c, Some(a)) if c.is_object() => {
                let (nw, nh) = (a.w as f64, a.h as f64);
                Some([f(&c["x"]) * nw, f(&c["y"]) * nh, f(&c["w"]) * nw, f(&c["h"]) * nh])
            }
            _ => None,
        };
        children.push(Node {
            transform: node_transform(f(&el["x"]) * ab_w, f(&el["y"]) * ab_h, f(&el["rotation"]), 1.0, 1.0),
            opacity: el["opacity"].as_f64().unwrap_or(1.0),
            visible: el["visible"].as_bool().unwrap_or(true),
            shape: Shape::Image { image: asset.map(|a| a.key.clone()), width: w, height: h, crop },
        });
        if !el["tape"].is_null() {
            return Err(Unported("tape (R4)".into()));
        }
    }
    // layer.draw(): the scene (the hit graph is not drawn here).
    draw_layer(r, &layer, &children);

    // stage.toCanvas({ pixelRatio: scale }) → Stage._toKonvaCanvas: the result canvas, then the layer drawn on its
    // own canvas (Layer/Node._toKonvaCanvas) and copied in.
    let out = SceneCanvas::new(r, ab_w, ab_h, scale);
    made.push(out.id);
    let tmp = SceneCanvas::new(r, ab_w, ab_h, scale);
    made.push(tmp.id);
    r.call(tmp.id, "save", vec![]);
    draw_layer(r, &tmp, &children);
    r.call(tmp.id, "restore", vec![]);
    let (tw, th) = (tmp.width as f64 / tmp.pixel_ratio, tmp.height as f64 / tmp.pixel_ratio);
    r.call(out.id, "drawImage", vec![serde_json::json!({ "canvas": tmp.id }), 0.into(), 0.into(), tw.into(), th.into()]);
    tmp.release(r);

    // drawWith's finally: children's caches cleared (none here), the layer's canvases to 0×0, stage.destroy()
    // (Layer.destroy releases its canvas again).
    layer.set_size(r, 0.0, 0.0);
    layer.release(r);
    // drawDoc's finally: every canvas made, except the result, freed again.
    for &id in made.iter().filter(|&&id| id != out.id) {
        release(r, id);
    }
    Ok(Some(out.id))
}

/// After `final`: renderThumbnail frees the result (`releaseCanvas`).
pub fn after_final(r: &mut Renderer, result: i64) {
    release(r, result);
}
