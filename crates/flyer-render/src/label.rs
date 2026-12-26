//! The shape behind a labelled text (`labelAttrs`, src/canvas/attrs.ts): its box from `labelBox` (src/model/label.ts),
//! which measures the text with the app's `measureText` (src/lib/measure.ts) through `textBox` (src/model/faceLayout.ts)
//! and `wrapCount` (src/model/wrap.ts), probe for probe, so the calls match the browser's.

use crate::js::{number_to_string, utf16_len};
use crate::konva::{js_max, js_min, Rect};
use crate::render::Renderer;
use serde_json::Value;

fn f(v: &Value) -> f64 {
    v.as_f64().unwrap_or(0.0)
}

/// `measureText(text, family, weight, italic)`: the width at 1 px, on the app's measuring canvas.
fn measure(r: &mut Renderer, text: &str, family: &str, weight: &str, italic: bool) -> f64 {
    let id = match r.measurer {
        Some(id) => id,
        None => {
            let id = r.canvas(300, 150);
            r.measurer = Some(id);
            id
        }
    };
    let font = format!("{}{} 100px \"{}\", sans-serif", if italic { "italic " } else { "" }, weight, family);
    r.call(id, "set", vec!["font".into(), font.into()]);
    r.measure_text(id, text) / 100.0
}

/// `wrapCount` (model/wrap.ts).
fn wrap_count(text: &str, width1px: &mut dyn FnMut(&str) -> f64, px: f64, box_w: f64) -> f64 {
    let mut n = 0.0;
    let space = width1px(" ") * px;
    for para in text.split('\n') {
        let words: Vec<&str> = para.split(' ').filter(|x| !x.is_empty()).collect();
        if words.is_empty() {
            n += 1.0;
            continue;
        }
        let mut lines = 1.0;
        let mut line_w = 0.0;
        for word in words {
            let ww = width1px(word) * px;
            if line_w == 0.0 {
                if ww > box_w + 1e-6 {
                    let k = (ww / box_w - 1e-6).ceil();
                    lines += k - 1.0;
                    line_w = ww - (k - 1.0) * box_w;
                } else {
                    line_w = ww;
                }
            } else if line_w + space + ww <= box_w + 1e-6 {
                line_w += space + ww;
            } else {
                lines += 1.0;
                line_w = js_min(ww, box_w);
            }
        }
        n += lines;
    }
    n
}

/// `textBox(el, W, H, measure)` (model/faceLayout.ts).
fn text_box(r: &mut Renderer, el: &Value, ab_w: f64, ab_h: f64) -> Rect {
    let font_px = f(&el["fontSize"]) * ab_w;
    let stretch = match el["stretch"].as_f64() {
        Some(s) if s > 0.0 => s,
        _ => 1.0,
    };
    let box_w = f(&el["w"]) * ab_w;
    let family = el["fontFamily"].as_str().unwrap_or("").to_string();
    let weight = el["fontWeight"].as_f64().map(number_to_string).unwrap_or_else(|| el["fontWeight"].as_str().unwrap_or("").to_string());
    let italic = el["italic"].as_bool().unwrap_or(false);
    let letter_spacing = f(&el["letterSpacing"]);
    let mut width1px = |t: &str| (measure(r, t, &family, &weight, italic) + letter_spacing * utf16_len(t) as f64) * stretch;
    let mut lines = 0.0;
    let mut widest: f64 = 0.0;
    let text = el["text"].as_str().unwrap_or("");
    for line in text.split('\n') {
        let lw = width1px(line) * font_px;
        lines += wrap_count(line, &mut width1px, font_px, box_w);
        widest = js_max(widest, js_min(lw, box_w));
    }
    let x0 = f(&el["x"]) * ab_w;
    let x = match el["align"].as_str() {
        Some("center") => x0 + (box_w - widest) / 2.0,
        Some("right") => x0 + box_w - widest,
        _ => x0,
    };
    let arc = f(&el["arc"]);
    let arc_extra = if arc != 0.0 { arc.abs() * box_w * 0.25 } else { 0.0 };
    Rect { x, y: f(&el["y"]) * ab_h, width: widest, height: font_px * f(&el["lineHeight"]) * lines + arc_extra }
}

/// `labelBox(el, W, H, measure)` (model/label.ts): local to the text's origin, with padding.
fn label_box(r: &mut Renderer, el: &Value, ab_w: f64, ab_h: f64) -> Rect {
    let b = text_box(r, el, ab_w, ab_h);
    let label = &el["label"];
    let pad = label["padding"].as_f64().unwrap_or(0.3) * f(&el["fontSize"]) * ab_w;
    if label["fullWidth"].as_bool().unwrap_or(false) {
        return Rect { x: -pad * 0.6, y: b.y - f(&el["y"]) * ab_h - pad, width: f(&el["w"]) * ab_w + pad * 1.2, height: b.height + 2.0 * pad };
    }
    Rect { x: b.x - f(&el["x"]) * ab_w - pad, y: b.y - f(&el["y"]) * ab_h - pad, width: b.width + 2.0 * pad, height: b.height + 2.0 * pad }
}

/// `starburst(box, 18)` (model/label.ts): the polygon's points.
fn starburst(b: &Rect) -> Vec<f64> {
    let points = 18.0;
    let cx = b.x + b.width / 2.0;
    let cy = b.y + b.height / 2.0;
    let rx = (b.width / 2.0) * 1.32;
    let ry = (b.height / 2.0) * 1.32 + b.width * 0.06;
    let mut out = vec![];
    for i in 0..36 {
        let a = (std::f64::consts::PI * i as f64) / points - std::f64::consts::PI / 2.0;
        let k = if i % 2 == 0 { 1.0 } else { 0.8 };
        out.push(cx + crate::jsmath::cos(a) * rx * k);
        out.push(cy + crate::jsmath::sin(a) * ry * k);
    }
    out
}

/// The label's path (`labelAttrs`' sceneFunc, before `fillStrokeShape`): context calls and their numbers.
pub fn label_path(r: &mut Renderer, el: &Value, ab_w: f64, ab_h: f64) -> Vec<(&'static str, Vec<f64>)> {
    let b = label_box(r, el, ab_w, ab_h);
    let label = &el["label"];
    let shape = label["shape"].as_str().unwrap_or("");
    let mut ops = vec![];
    if shape == "starburst" {
        let pts = starburst(&b);
        ops.push(("moveTo", vec![pts[0], pts[1]]));
        for p in pts[2..].chunks(2) {
            ops.push(("lineTo", vec![p[0], p[1]]));
        }
    } else {
        let rad = if label["fullWidth"].as_bool().unwrap_or(false) {
            0.0
        } else if shape == "pill" {
            b.height / 2.0
        } else if shape == "box" {
            js_min(b.height, b.width) * 0.06
        } else {
            0.0
        };
        let Rect { x, y, width: w, height: h } = b;
        ops.push(("moveTo", vec![x + rad, y]));
        ops.push(("arcTo", vec![x + w, y, x + w, y + h, rad]));
        ops.push(("arcTo", vec![x + w, y + h, x, y + h, rad]));
        ops.push(("arcTo", vec![x, y + h, x, y, rad]));
        ops.push(("arcTo", vec![x, y, x + w, y, rad]));
    }
    ops.push(("closePath", vec![]));
    ops
}
