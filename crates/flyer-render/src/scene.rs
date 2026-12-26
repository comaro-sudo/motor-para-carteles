//! The port of `src/canvas/draw.ts` `drawDoc(doc, scale, imageOf, true)` as `renderThumbnail(doc, width, true)`
//! runs it (flyer-render-plan.md §2), through the Konva core in `konva.rs`.
//!
//! R2 (2026-12-25): the stage, the layer, the background, plain photos (crop, position, rotation, opacity), the
//! export canvas and the clean-up. R3a: text (`text.rs`), with strokes, shadows and buffer canvases. R3b: labels
//! (`label.rs`) and text on an arc (`textpath.rs`). R4: soft fill, mirrored crops, the filter cache, every filter
//! and tape (`photo.rs`). Anything unusual the port doesn't cover stops the render with `Unported`, naming it.

use crate::inputs::Inputs;
use crate::js::number_to_string;
use crate::konva::{draw_layer, js_max, js_min, node_transform, release, ImageSource, Node, SceneCanvas, Shadow, Shape, DEVICE_PIXEL_RATIO};
use crate::text::Text;
use crate::textpath::TextPath;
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

/// Text outlines thinner than this (px at full size) are left out of software renders (attrs.ts `HAIRLINE`).
const HAIRLINE: f64 = 0.75;

/// `textAttrs` (attrs.ts) → a Konva Text node.
fn text_node(r: &mut Renderer, el: &Value, ab_w: f64, ab_h: f64) -> Node {
    let font_px = f(&el["fontSize"]) * ab_w;
    let stretch = match el["stretch"].as_f64() {
        Some(s) if s > 0.0 => s,
        _ => 1.0,
    };
    let stroke_width = f(&el["strokeWidth"]) * font_px;
    let weight = el["fontWeight"].as_f64().map(number_to_string).unwrap_or_else(|| el["fontWeight"].as_str().unwrap_or("").to_string());
    let text = Text::new(
        r,
        Text {
            text: el["text"].as_str().unwrap_or("").to_string(),
            font_size: font_px,
            font_family: el["fontFamily"].as_str().unwrap_or("Arial").to_string(),
            font_style: format!("{}{}", if el["italic"].as_bool().unwrap_or(false) { "italic " } else { "" }, weight),
            align: el["align"].as_str().unwrap_or("left").to_string(),
            line_height: el["lineHeight"].as_f64().unwrap_or(1.0),
            letter_spacing: f(&el["letterSpacing"]) * font_px,
            width: (f(&el["w"]) * ab_w) / stretch,
            fill: el["fill"].as_str().unwrap_or("").to_string(),
            stroke: if stroke_width > HAIRLINE { el["stroke"].as_str().map(str::to_string) } else { None },
            stroke_width,
            lines: vec![],
        },
    );
    let shadow = el["shadow"].as_bool().unwrap_or(false).then(|| Shadow { color: "#000000".into(), opacity: 0.7, blur: font_px * 0.25, offset_x: 0.0, offset_y: font_px * 0.04 });
    Node {
        transform: node_transform(f(&el["x"]) * ab_w, f(&el["y"]) * ab_h, f(&el["rotation"]), stretch, 1.0),
        opacity: el["opacity"].as_f64().unwrap_or(1.0),
        visible: el["visible"].as_bool().unwrap_or(true),
        shadow,
        shape: Shape::Text(text),
        cache: None,
    }
}

/// `textPathAttrs` (attrs.ts) → a Konva TextPath node: textAttrs' font, fill, stroke and shadow, the path from
/// `arcPath(width, fontPx, arc)` (model/label.ts), align left/center/right, no wrap width or stretch.
fn text_path_node(r: &mut Renderer, el: &Value, ab_w: f64, ab_h: f64) -> Node {
    let font_px = f(&el["fontSize"]) * ab_w;
    let stroke_width = f(&el["strokeWidth"]) * font_px;
    let weight = el["fontWeight"].as_f64().map(number_to_string).unwrap_or_else(|| el["fontWeight"].as_str().unwrap_or("").to_string());
    let width = f(&el["w"]) * ab_w;
    // arcPath: the sag, and the baseline one font size down (lower when the middle dips).
    let sag = f(&el["arc"]) * width * 0.25;
    let base = font_px + js_max(0.0, sag);
    let align = match el["align"].as_str() {
        Some("left") => "left",
        Some("right") => "right",
        _ => "center",
    };
    let text = TextPath::new(
        r,
        TextPath {
            text: el["text"].as_str().unwrap_or("").to_string(),
            font_size: font_px,
            font_family: el["fontFamily"].as_str().unwrap_or("Arial").to_string(),
            font_style: format!("{}{}", if el["italic"].as_bool().unwrap_or(false) { "italic " } else { "" }, weight),
            align: align.to_string(),
            letter_spacing: f(&el["letterSpacing"]) * font_px,
            fill: el["fill"].as_str().unwrap_or("").to_string(),
            stroke: if stroke_width > HAIRLINE { el["stroke"].as_str().map(str::to_string) } else { None },
            stroke_width,
            path: [base, width / 2.0, base - 2.0 * sag, width, base],
            glyphs: vec![],
        },
    );
    let shadow = el["shadow"].as_bool().unwrap_or(false).then(|| Shadow { color: "#000000".into(), opacity: 0.7, blur: font_px * 0.25, offset_x: 0.0, offset_y: font_px * 0.04 });
    Node {
        transform: node_transform(f(&el["x"]) * ab_w, f(&el["y"]) * ab_h, f(&el["rotation"]), 1.0, 1.0),
        opacity: el["opacity"].as_f64().unwrap_or(1.0),
        visible: el["visible"].as_bool().unwrap_or(true),
        shadow,
        shape: Shape::TextPath(text),
        cache: None,
    }
}

/// Draws the flyer; the canvas `stage.toCanvas` returns (the one `renderThumbnail` encodes).
pub fn draw(r: &mut Renderer, inputs: &Inputs) -> Result<Option<i64>, Unported> {
    let doc = &inputs.doc;
    let ab = &doc["artboard"];
    let (ab_w, ab_h) = (f(&ab["width"]), f(&ab["height"]));
    // renderThumbnail: scale = width / artboard width.
    let scale = inputs.width / ab_w;

    // new Konva.Stage: only its buffer hit canvas (not made here).
    // new Konva.Layer: its scene canvas at the device pixel ratio, then `_setSmoothEnabled`.
    let mut layer = SceneCanvas::new(r, 0.0, 0.0, DEVICE_PIXEL_RATIO);
    layer.set_smoothing(r, true);
    // stage.add(layer): `_setSize`, `_setSmoothEnabled`, `layer.draw()` (nothing in it yet).
    layer.set_size(r, ab_w, ab_h);
    layer.set_smoothing(r, true);
    draw_layer(r, &mut layer, &mut []);

    let mut children = vec![Node {
        transform: node_transform(0.0, 0.0, 0.0, 1.0, 1.0),
        opacity: 1.0,
        visible: true,
        shadow: None,
        shape: Shape::Rect { width: ab_w, height: ab_h, fill: ab["background"].as_str().unwrap_or("").to_string() },
        cache: None,
    }];
    for el in doc["elements"].as_array().map(Vec::as_slice).unwrap_or(&[]) {
        if el["type"] == "text" {
            if !el["label"].is_null() {
                let ops = crate::label::label_path(r, el, ab_w, ab_h);
                children.push(Node {
                    transform: node_transform(f(&el["x"]) * ab_w, f(&el["y"]) * ab_h, f(&el["rotation"]), 1.0, 1.0),
                    opacity: el["opacity"].as_f64().unwrap_or(1.0),
                    visible: el["visible"].as_bool().unwrap_or(true),
                    shadow: None,
                    shape: Shape::Path { ops, fill: el["label"]["fill"].as_str().map(str::to_string) },
                    cache: None,
                });
            }
            // `el.arc ? TextPath : Text` (any number but 0 is truthy; NaN can't come from JSON).
            if el["arc"].as_f64().is_some_and(|a| a != 0.0) {
                children.push(text_path_node(r, el, ab_w, ab_h));
            } else {
                children.push(text_node(r, el, ab_w, ab_h));
            }
            continue;
        }
        let asset = el["assetId"].as_str().and_then(|id| inputs.assets.get(id));
        let w = f(&el["w"]) * ab_w;
        let h = w * f(&el["aspect"]);
        // imageAttrs: a canvas of its own (soft fill, mirrored crop) or the photo with its crop.
        let mut own_canvas = None;
        let mut filters = vec![];
        if let Some(a) = asset {
            if is_filtered(el) {
                filters = crate::photo::filters_of(el, w).map_err(|e| Unported(format!("{e} (R4)")))?;
            }
            let soft = el["softFill"].as_bool().unwrap_or(false) && a.w > 0 && a.h > 0;
            if soft {
                let c = &el["crop"];
                let crop = if c.is_object() { flyer_imaging::Crop { x: f(&c["x"]), y: f(&c["y"]), w: f(&c["w"]), h: f(&c["h"]) } } else { flyer_imaging::Crop { x: 0.0, y: 0.0, w: 1.0, h: 1.0 } };
                own_canvas = Some(crate::photo::soft_fill(r, &a.key, a.w as f64, a.h as f64, crop, f(&el["aspect"])));
            } else if el["mirrorPad"].as_bool().unwrap_or(false) && el["crop"].is_object() && crop_needs_mirror(&el["crop"]) && a.w > 0 && a.h > 0 {
                let c = &el["crop"];
                let crop = flyer_imaging::Crop { x: f(&c["x"]), y: f(&c["y"]), w: f(&c["w"]), h: f(&c["h"]) };
                let faces = crate::photo::mirror_faces_of(el);
                own_canvas = Some(crate::photo::mirrored_3x3(r, &a.key, crop, w, h, faces.as_ref()));
            }
            // `cutoutMask: maskPixels(mask)`, if the mask image is there.
            if el["cutout"].is_object() {
                if let Some(m) = el["cutout"]["maskId"].as_str().and_then(|id| inputs.assets.get(id)).filter(|m| m.w > 0 && m.h > 0) {
                    let mask = crate::photo::mask_pixels(r, &m.key, m.w as i32, m.h as i32);
                    for flt in filters.iter_mut() {
                        if let crate::photo::Filter::Cutout { mask: slot, .. } = flt {
                            *slot = Some(mask);
                            break;
                        }
                    }
                }
            }
        }
        let crop = match (&el["crop"], asset) {
            _ if own_canvas.is_some() => None,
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
            shadow: None,
            shape: Shape::Image {
                image: match own_canvas {
                    Some(id) => Some(ImageSource::Canvas(id)),
                    None => asset.map(|a| ImageSource::Bitmap(a.key.clone())),
                },
                width: w,
                height: h,
                crop,
            },
            cache: None,
        });
        // drawWith: `node.cache({ pixelRatio: min(1, scale · 1.5) || 1, offset: outlinePad })` for a filtered photo.
        if asset.is_some() && is_filtered(el) {
            let pr = match js_min(1.0, scale * 1.5) {
                v if v == 0.0 || v.is_nan() => 1.0,
                v => v,
            };
            let pad = if el["outline"].is_object() { (f(&el["outline"]["width"]) * f(&el["w"]) * ab_w).ceil() + 2.0 } else { 0.0 };
            let node = children.last_mut().unwrap();
            node.cache = Some(crate::photo::Cache::new(r, w, h, pr, pad, filters));
            node.draw_into_cache(r);
        }
        // tapeAttrs: masking tape over the corners, rotated with the photo.
        let tape = crate::photo::tape_path(el, ab_w);
        if !tape.is_empty() {
            children.push(Node {
                transform: node_transform(f(&el["x"]) * ab_w, f(&el["y"]) * ab_h, f(&el["rotation"]), 1.0, 1.0),
                opacity: el["opacity"].as_f64().unwrap_or(1.0) * 0.86,
                visible: el["visible"].as_bool().unwrap_or(true),
                shadow: Some(Shadow { color: "#000000".into(), opacity: 0.22, blur: ab_w * 0.004, offset_x: 0.0, offset_y: ab_w * 0.0015 }),
                shape: Shape::Path { ops: tape, fill: Some("#efe4c4".into()) },
                cache: None,
            });
        }
    }
    // layer.draw(): the scene (the hit graph is not drawn here).
    draw_layer(r, &mut layer, &mut children);

    // stage.toCanvas({ pixelRatio: scale }) → Stage._toKonvaCanvas: the result canvas, then the layer drawn on its
    // own canvas (Layer/Node._toKonvaCanvas) and copied in.
    let out = SceneCanvas::new(r, ab_w, ab_h, scale);
    let mut tmp = SceneCanvas::new(r, ab_w, ab_h, scale);
    r.call(tmp.id, "save", vec![]);
    draw_layer(r, &mut tmp, &mut children);
    r.call(tmp.id, "restore", vec![]);
    tmp.release_isolation(r);
    let (tw, th) = (tmp.width as f64 / tmp.pixel_ratio, tmp.height as f64 / tmp.pixel_ratio);
    r.call(out.id, "drawImage", vec![serde_json::json!({ "canvas": tmp.id }), 0.into(), 0.into(), tw.into(), th.into()]);
    tmp.release(r);

    // drawWith's finally: children's caches cleared, the layer's canvases to 0×0, stage.destroy() (Layer.destroy
    // releases its canvas again).
    for n in &children {
        if let Some(c) = &n.cache {
            c.release(r);
        }
    }
    layer.set_size(r, 0.0, 0.0);
    layer.release_isolation(r);
    layer.release(r);
    // drawDoc's finally: every canvas made, except the result, freed again.
    let made = r.made.clone();
    for &id in made.iter().filter(|&&id| id != out.id) {
        release(r, id);
    }
    Ok(Some(out.id))
}

/// After `final`: renderThumbnail frees the result (`releaseCanvas`).
pub fn after_final(r: &mut Renderer, result: i64) {
    release(r, result);
}
