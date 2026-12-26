//! Photos beyond a plain crop (R4): the mirrored 3×3 crop canvas (`renderMirrored3x3Canvas`, src/canvas/attrs.ts),
//! Konva's node cache with its filter canvas (`Node.cache`, `_getCachedSceneCanvas`), and the filters
//! (`imageFilters`). Pixel work reuses `crates/flyer-imaging` where the app's TypeScript and that Rust code are the
//! same arithmetic (grain, the hidden mirrored faces); each `putImageData` is checked against the browser's pixels
//! (`calls::first_put_difference`).

use crate::konva::{num, SceneCanvas};
use crate::render::Renderer;
use flyer_imaging::{js_round, to_u8_clamped, Crop, Pixels};
use serde_json::{json, Value};

fn f(v: &Value) -> f64 {
    v.as_f64().unwrap_or(0.0)
}

/// `hexToRgb` (model/color.ts): "#", 3 digits doubled, then `parseInt` of the first 6 (leading hex digits; none → 0).
pub fn hex_to_rgb(hex: &str) -> [u8; 3] {
    let h = hex.replacen('#', "", 1);
    let h: String = if h.chars().count() == 3 { h.chars().flat_map(|c| [c, c]).collect() } else { h };
    let head: String = h.chars().take(6).take_while(|c| c.is_ascii_hexdigit()).collect();
    let n = i64::from_str_radix(&head, 16).unwrap_or(0) as i32;
    [((n >> 16) & 255) as u8, ((n >> 8) & 255) as u8, (n & 255) as u8]
}

/// What a mirrored crop's hidden face copies need (`el.mirrorFaces`).
pub struct MirrorFaces {
    pub boxes: Vec<Crop>,
    pub style: String,
    pub seed: u32,
}

/// `renderMirrored3x3Canvas(img, crop, dstW, dstH, faces)` in a software render: a new canvas every time (no cache),
/// added to the render's canvases freed at the end. Returns its canvas id.
pub fn mirrored_3x3(r: &mut Renderer, bitmap: &str, crop: Crop, dst_w: f64, dst_h: f64, faces: Option<&MirrorFaces>) -> i64 {
    let cw = js_round(dst_w).max(1.0);
    let ch = js_round(dst_h).max(1.0);
    let id = r.canvas(300, 150);
    r.call(id, "size", vec!["width".into(), (cw as i64).into()]);
    r.call(id, "size", vec!["height".into(), (ch as i64).into()]);
    r.call(id, "getContext", vec![(cw as i64).into(), (ch as i64).into(), "{\"willReadFrequently\":true}".into()]);
    let tw = cw / crop.w;
    let th = ch / crop.h;
    for ty in -1i32..=1 {
        let tyf = ty as f64;
        if tyf + 1.0 <= crop.y || tyf >= crop.y + crop.h {
            continue;
        }
        for tx in -1i32..=1 {
            let txf = tx as f64;
            if txf + 1.0 <= crop.x || txf >= crop.x + crop.w {
                continue;
            }
            let dx = ((txf - crop.x) / crop.w) * cw;
            let dy = ((tyf - crop.y) / crop.h) * ch;
            let (flip_x, flip_y) = (tx != 0, ty != 0);
            r.call(id, "save", vec![]);
            r.call(id, "translate", vec![num(dx + if flip_x { tw } else { 0.0 }), num(dy + if flip_y { th } else { 0.0 })]);
            r.call(id, "scale", vec![(if flip_x { -1 } else { 1 }).into(), (if flip_y { -1 } else { 1 }).into()]);
            r.call(id, "drawImage", vec![json!({ "bitmap": bitmap }), 0.into(), 0.into(), num(tw), num(th)]);
            r.call(id, "restore", vec![]);
        }
    }
    // Darkening away from the [0, 1]×[0, 1] seams.
    let px = |u: f64| ((u - crop.x) / crop.w) * cw;
    let py = |v: f64| ((v - crop.y) / crop.h) * ch;
    let shade = |r: &mut Renderer, g: [f64; 4], rect: [f64; 4]| {
        let grad = r.linear_gradient(id, g[0], g[1], g[2], g[3]);
        r.add_color_stop(grad, 0.0, "rgba(0,0,0,0)");
        r.add_color_stop(grad, 1.0, "rgba(0,0,0,0.5)");
        r.call(id, "set", vec!["fillStyle".into(), json!({ "grad": grad })]);
        r.call(id, "fillRect", rect.iter().map(|&v| num(v)).collect());
    };
    if crop.y < 0.0 {
        let y0 = py(0.0);
        shade(r, [0.0, y0, 0.0, py(-1.0)], [0.0, 0.0, cw, ch.min(y0)]);
    }
    if crop.y + crop.h > 1.0 {
        let y1 = py(1.0);
        shade(r, [0.0, y1, 0.0, py(2.0)], [0.0, y1.max(0.0), cw, ch - y1.max(0.0)]);
    }
    if crop.x < 0.0 {
        let x0 = px(0.0);
        shade(r, [x0, 0.0, px(-1.0), 0.0], [0.0, 0.0, cw.min(x0), ch]);
    }
    if crop.x + crop.w > 1.0 {
        let x1 = px(1.0);
        shade(r, [x1, 0.0, px(2.0), 0.0], [x1.max(0.0), 0.0, cw - x1.max(0.0), ch]);
    }
    if let Some(fc) = faces.filter(|fc| !fc.boxes.is_empty()) {
        let (w, h) = (cw as i32, ch as i32);
        let data = r.get_image_data(id, 0, 0, w, h);
        let mut p = Pixels { data, width: w as usize, height: h as usize };
        flyer_imaging::mirror_faces(&mut p, crop, &fc.boxes, flyer_imaging::mirror_face_style_id(&fc.style), fc.seed);
        r.put_image_data(id, p.data, w, h, 0, 0);
    }
    r.made.push(id);
    id
}

/// One of `imageFilters(el)`, in its order, with the attributes `imageAttrs` gives it.
pub enum Filter {
    Grayscale,
    Levels { black: f64, white: f64, gamma: f64 },
    Contrast(f64),
    Hsl { saturation: f64, luminance: f64 },
    Grit { kind: String, seed: f64 },
    Duotone { dark: [u8; 3], light: [u8; 3] },
    Tint { color: [u8; 3], key: String },
    /// Width in node px (`el.outline.width · w`).
    Outline { color: [u8; 3], width: f64, opacity: f64 },
    /// The mask (`maskPixels`, filled in by the scene when the mask is drawn) and the crop it is cut through.
    Cutout { mask: Option<flyer_imaging::Mask>, crop: Crop },
}

/// `imageFilters(el)`; `Err` names the first filter not ported yet.
pub fn filters_of(el: &Value, node_width: f64) -> Result<Vec<Filter>, String> {
    let mut out = vec![];
    let truthy = |k: &str| match &el[k] {
        Value::Null => false,
        Value::Bool(b) => *b,
        Value::Number(n) => n.as_f64().is_some_and(|v| v != 0.0),
        Value::String(s) => !s.is_empty(),
        _ => true,
    };
    if truthy("grayscale") {
        out.push(Filter::Grayscale);
    }
    if truthy("levels") {
        let l = &el["levels"];
        out.push(Filter::Levels { black: l["black"].as_f64().unwrap_or(0.0), white: l["white"].as_f64().unwrap_or(1.0), gamma: l["gamma"].as_f64().unwrap_or(1.0) });
    }
    if truthy("contrast") {
        out.push(Filter::Contrast(f(&el["contrast"])));
    }
    if truthy("saturation") || truthy("luminance") {
        out.push(Filter::Hsl { saturation: f(&el["saturation"]), luminance: f(&el["luminance"]) });
    }
    if truthy("finish") {
        let kind = el["finish"]["kind"].as_str().unwrap_or("").to_string();
        let seed = el["finish"]["seed"].as_f64().unwrap_or(0.0);
        match kind.as_str() {
            // grit.ts takes the seed as any number, the Rust kernel as a u32.
            "grain" | "folds" | "paper_folds" if seed < 0.0 || seed > u32::MAX as f64 || seed.fract() != 0.0 => return Err(format!("{kind} with an unusual seed")),
            "grain" | "folds" | "paper_folds" | "clean" | "" => {}
            k => return Err(format!("finish {k}")),
        }
        out.push(Filter::Grit { kind, seed });
    }
    if truthy("duotone") {
        let d = &el["duotone"];
        out.push(Filter::Duotone { dark: hex_to_rgb(d[0].as_str().unwrap_or("#000000")), light: hex_to_rgb(d[1].as_str().unwrap_or("#ffffff")) });
    }
    if truthy("tint") {
        let color = el["tint"]["color"].as_str().unwrap_or("#ffffff");
        out.push(Filter::Tint { color: hex_to_rgb(color), key: el["tint"]["key"].as_str().unwrap_or("alpha").to_string() });
    }
    if truthy("outline") {
        let o = &el["outline"];
        out.push(Filter::Outline { color: hex_to_rgb(o["color"].as_str().unwrap_or("#000000")), width: f(&o["width"]) * node_width, opacity: o["opacity"].as_f64().unwrap_or(0.0) });
    }
    if truthy("cutout") {
        let c = &el["crop"];
        let crop = if c.is_object() { Crop { x: f(&c["x"]), y: f(&c["y"]), w: f(&c["w"]), h: f(&c["h"]) } } else { Crop { x: 0.0, y: 0.0, w: 1.0, h: 1.0 } };
        out.push(Filter::Cutout { mask: None, crop });
    }
    Ok(out)
}

/// Runs the filters on a cache's pixels (`filter.call(node, imageData, ratio)`); `node_width` is the node's width,
/// `pad` its `outlinePad`.
fn apply(filters: &[Filter], p: &mut Pixels, node_width: f64, pad: f64) {
    for flt in filters {
        match flt {
            // `Grit`: grain sized in node px, converted to the cache's pixels.
            Filter::Grit { kind, seed } => {
                let scale = p.width as f64 / (node_width + 2.0 * pad);
                match kind.as_str() {
                    "grain" => flyer_imaging::grain(p, 1.4 * scale, 0.09, *seed as u32),
                    "folds" => folds(p, *seed),
                    "paper_folds" => {
                        flyer_imaging::paper(p, *seed as u32);
                        folds(p, *seed);
                    }
                    _ => {}
                }
            }
            // Konva.Filters.Grayscale
            Filter::Grayscale => {
                for px in p.data.chunks_exact_mut(4) {
                    let b = to_u8_clamped(0.34 * px[0] as f64 + 0.5 * px[1] as f64 + 0.16 * px[2] as f64);
                    px[0] = b;
                    px[1] = b;
                    px[2] = b;
                }
            }
            // `Levels`: a lookup table, `255 · clamp((i/255 − black) / (white − black)) ** gamma`.
            Filter::Levels { black, white, gamma } => {
                let mut lut = [0u8; 256];
                for (i, v) in lut.iter_mut().enumerate() {
                    let t = f64::min(1.0, f64::max(0.0, (i as f64 / 255.0 - black) / (white - black)));
                    *v = to_u8_clamped(255.0 * crate::jsmath::pow(t, *gamma));
                }
                for px in p.data.chunks_exact_mut(4) {
                    px[0] = lut[px[0] as usize];
                    px[1] = lut[px[1] as usize];
                    px[2] = lut[px[2] as usize];
                }
            }
            // Konva.Filters.Contrast: `applyContrast(data, ((contrast + 100) / 100) ** 2)`.
            Filter::Contrast(c) => {
                let adjust = crate::jsmath::pow((c + 100.0) / 100.0, 2.0);
                for px in p.data.chunks_exact_mut(4) {
                    for v in px[..3].iter_mut() {
                        let mut x = *v as f64;
                        x /= 255.0;
                        x -= 0.5;
                        x *= adjust;
                        x += 0.5;
                        x *= 255.0;
                        x = if x < 0.0 { 0.0 } else if x > 255.0 { 255.0 } else { x };
                        *v = to_u8_clamped(x);
                    }
                }
            }
            // Konva.Filters.HSL with hue 0.
            Filter::Hsl { saturation, luminance } => {
                let v = 1.0;
                let s = crate::jsmath::pow(2.0, *saturation);
                let h = ((0.0f64 % 360.0) + 360.0) % 360.0;
                let l = luminance * 127.0;
                let vsu = v * s * crate::jsmath::cos((h * std::f64::consts::PI) / 180.0);
                let vsw = v * s * crate::jsmath::sin((h * std::f64::consts::PI) / 180.0);
                let (rr, rg, rb) = (0.299 * v + 0.701 * vsu + 0.168 * vsw, 0.587 * v - 0.587 * vsu + 0.33 * vsw, 0.114 * v - 0.114 * vsu - 0.497 * vsw);
                let (gr, gg, gb) = (0.299 * v - 0.299 * vsu - 0.328 * vsw, 0.587 * v + 0.413 * vsu + 0.035 * vsw, 0.114 * v - 0.114 * vsu + 0.292 * vsw);
                let (br, bg, bb) = (0.299 * v - 0.3 * vsu + 1.25 * vsw, 0.587 * v - 0.588 * vsu - 1.05 * vsw, 0.114 * v + 0.886 * vsu - 0.203 * vsw);
                for px in p.data.chunks_exact_mut(4) {
                    let (r, g, b) = (px[0] as f64, px[1] as f64, px[2] as f64);
                    px[0] = to_u8_clamped(rr * r + rg * g + rb * b + l);
                    px[1] = to_u8_clamped(gr * r + gg * g + gb * b + l);
                    px[2] = to_u8_clamped(br * r + bg * g + bb * b + l);
                }
            }
            Filter::Duotone { dark, light } => {
                for px in p.data.chunks_exact_mut(4) {
                    let t = (0.299 * px[0] as f64 + 0.587 * px[1] as f64 + 0.114 * px[2] as f64) / 255.0;
                    for c in 0..3 {
                        px[c] = to_u8_clamped(dark[c] as f64 + (light[c] as f64 - dark[c] as f64) * t);
                    }
                }
            }
            Filter::Outline { color, width, opacity } => outline(p, *color, *width, *opacity, node_width, pad),
            Filter::Cutout { mask, crop } => {
                if let Some(m) = mask {
                    flyer_imaging::cutout_alpha(p, m, *crop, true, 0.3, 0.7);
                }
            }
            Filter::Tint { color, key } => {
                for px in p.data.chunks_exact_mut(4) {
                    let l = (0.299 * px[0] as f64 + 0.587 * px[1] as f64 + 0.114 * px[2] as f64) / 255.0;
                    let a = if key == "light" { l } else if key == "dark" { 1.0 - l } else { 1.0 };
                    let shaped = if key == "alpha" { 1.0 } else { f64::max(0.0, f64::min(1.0, (a - 0.12) / 0.7)) };
                    px[3] = to_u8_clamped(px[3] as f64 * shaped);
                    px[0] = color[0];
                    px[1] = color[1];
                    px[2] = color[2];
                }
            }
        }
    }
}

/// `Outline` (attrs.ts): the alpha grown by the width (square dilation), softened by a 3×3 box, drawn in the
/// outline colour under the shape. Float32Array maths kept as f32.
fn outline(p: &mut Pixels, c: [u8; 3], width_px: f64, opacity: f64, node_width: f64, pad: f64) {
    if width_px == 0.0 || width_px.is_nan() || opacity == 0.0 || opacity.is_nan() {
        return;
    }
    let (w, h) = (p.width, p.height);
    let d = &mut p.data;
    let scale = w as f64 / (node_width + 2.0 * pad);
    let r = f64::max(1.0, js_round(width_px * scale)) as usize;
    let a: Vec<f32> = (0..w * h).map(|i| (d[i * 4 + 3] as f64 / 255.0) as f32).collect();
    let mut tmp = vec![0f32; w * h];
    for y in 0..h {
        for x in 0..w {
            let mut m = 0f32;
            for k in x.saturating_sub(r)..=(x + r).min(w - 1) {
                m = m.max(a[y * w + k]);
            }
            tmp[y * w + x] = m;
        }
    }
    let mut dil = vec![0f32; w * h];
    for x in 0..w {
        for y in 0..h {
            let mut m = 0f32;
            for k in y.saturating_sub(r)..=(y + r).min(h - 1) {
                m = m.max(tmp[k * w + x]);
            }
            dil[y * w + x] = m;
        }
    }
    for y in 0..h as i64 {
        for x in 0..w as i64 {
            let mut s = 0.0f64;
            let mut n = 0.0f64;
            for dy in -1..=1i64 {
                for dx in -1..=1i64 {
                    let (xx, yy) = (x + dx, y + dy);
                    if xx < 0 || yy < 0 || xx >= w as i64 || yy >= h as i64 {
                        continue;
                    }
                    s += dil[yy as usize * w + xx as usize] as f64;
                    n += 1.0;
                }
            }
            let i = y as usize * w + x as usize;
            let la = a[i] as f64;
            let oa = (s / n) * opacity * (1.0 - la);
            let ra = la + oa;
            if ra <= 0.0 {
                continue;
            }
            let q = i * 4;
            for k in 0..3 {
                d[q + k] = to_u8_clamped((d[q + k] as f64 * la + c[k] as f64 * oa) / ra);
            }
            d[q + 3] = to_u8_clamped(ra * 255.0);
        }
    }
}

/// `folds` (grit.ts): two creases, with `Math.exp` as the browser computes it (flyer-imaging's `folds` uses the
/// platform's `exp`, which can differ in the last digit). The crease factors depend only on the row or the column.
fn folds(p: &mut Pixels, seed: f64) {
    let (w, h) = (p.width, p.height);
    let fy = h as f64 * (0.45 + flyer_imaging::hash01(7.0, 1.0, seed) * 0.1);
    let fx = w as f64 * (0.45 + flyer_imaging::hash01(8.0, 1.0, seed) * 0.1);
    let cw = w as f64 * 0.012;
    let crease = |dist: f64| -> f64 {
        let a = dist.abs();
        if a < 1.5 {
            1.18
        } else if dist > 0.0 {
            1.0 - 0.2 * crate::jsmath::exp(-a / cw)
        } else {
            1.0 + 0.07 * crate::jsmath::exp(-a / cw)
        }
    };
    let cx: Vec<f64> = (0..w).map(|x| crease(x as f64 - fx)).collect();
    for y in 0..h {
        let cy = crease(y as f64 - fy);
        for x in 0..w {
            let i = (y * w + x) * 4;
            let k = cy * cx[x];
            for c in 0..3 {
                p.data[i + c] = js_round(p.data[i + c] as f64 * k).clamp(0.0, 255.0) as u8;
            }
        }
    }
}

/// `renderSoftFill(img, crop, aspect)` in a software render: the crop drawn small (smoothing "high"), blurred and
/// darkened (`softFill`, flyer-imaging's `soft_fill`). Returns its canvas id.
pub fn soft_fill(r: &mut Renderer, bitmap: &str, nw: f64, nh: f64, crop: Crop, aspect: f64) -> i64 {
    let cw = flyer_imaging::SOFT_FILL_W as f64;
    let ch = js_round(cw * aspect).max(1.0);
    let (w, h) = (cw as i32, ch as i32);
    let id = r.canvas(300, 150);
    r.call(id, "size", vec!["width".into(), w.into()]);
    r.call(id, "size", vec!["height".into(), h.into()]);
    r.call(id, "getContext", vec![w.into(), h.into(), "{\"willReadFrequently\":true}".into()]);
    r.call(id, "set", vec!["imageSmoothingQuality".into(), "high".into()]);
    r.call(
        id,
        "drawImage",
        vec![json!({ "bitmap": bitmap }), num(crop.x * nw), num(crop.y * nh), num(crop.w * nw), num(crop.h * nh), 0.into(), 0.into(), num(cw), num(ch)],
    );
    let data = r.get_image_data(id, 0, 0, w, h);
    let mut p = Pixels { data, width: w as usize, height: h as usize };
    flyer_imaging::soft_fill(&mut p);
    r.put_image_data(id, p.data, w, h, 0, 0);
    r.made.push(id);
    id
}

/// `maskPixels(img)`: the mask drawn on a canvas of its own and read back; its red channel.
pub fn mask_pixels(r: &mut Renderer, bitmap: &str, w: i32, h: i32) -> flyer_imaging::Mask {
    let id = r.canvas(300, 150);
    r.call(id, "size", vec!["width".into(), w.into()]);
    r.call(id, "size", vec!["height".into(), h.into()]);
    r.call(id, "getContext", vec![w.into(), h.into(), "{\"willReadFrequently\":true}".into()]);
    r.call(id, "drawImage", vec![json!({ "bitmap": bitmap }), 0.into(), 0.into()]);
    let rgba = r.get_image_data(id, 0, 0, w, h);
    flyer_imaging::Mask { data: rgba.chunks_exact(4).map(|p| p[0]).collect(), width: w as usize, height: h as usize }
}

/// A node's `_canvasCache` and its filters.
pub struct Cache {
    pub scene: SceneCanvas,
    pub filter: SceneCanvas,
    pub x: f64,
    pub y: f64,
    pub filters: Vec<Filter>,
    pub node_width: f64,
    pub pad: f64,
    pub filter_up_to_date: bool,
}

impl Cache {
    /// `node.cache({ pixelRatio, offset })` for a shape of `width`×`height` whose own rect is at the origin:
    /// the two canvases made; the caller draws the node into `scene` between `begin_draw` and `end_draw`.
    pub fn new(r: &mut Renderer, width: f64, height: f64, pixel_ratio: f64, offset: f64, filters: Vec<Filter>) -> Cache {
        // getClientRect({ skipTransform, relativeTo: parent }) = { 0, 0, width, height }.
        let (x0, y0) = (0.0f64.floor(), 0.0f64.floor());
        let w = (0.0 + width - x0).ceil() + offset * 2.0;
        let h = (0.0 + height - y0).ceil() + offset * 2.0;
        let scene = SceneCanvas::new(r, w, h, pixel_ratio);
        let filter = SceneCanvas::new(r, 0.0, 0.0, pixel_ratio);
        Cache { scene, filter, x: x0 - offset, y: y0 - offset, filters, node_width: width, pad: offset, filter_up_to_date: false }
    }

    /// `_getCachedSceneCanvas()`: the canvas the cached node is drawn from (filters run once).
    pub fn scene_canvas(&mut self, r: &mut Renderer) -> (i64, f64, f64) {
        let (sw, sh, ratio) = (self.scene.width as f64, self.scene.height as f64, self.scene.pixel_ratio);
        if self.filters.is_empty() {
            return (self.scene.id, sw, sh);
        }
        if !self.filter_up_to_date {
            let (lw, lh) = self.scene.logical_size();
            if self.filter.width != self.filter.bitmap_size(lw) || self.filter.height != self.filter.bitmap_size(lh) {
                self.filter.set_size(r, lw, lh);
            }
            self.filter.clear(r);
            let fid = self.filter.id;
            r.call(fid, "drawImage", vec![json!({ "canvas": self.scene.id }), 0.into(), 0.into(), num(sw / ratio), num(sh / ratio)]);
            let (w, h) = (self.filter.width as i32, self.filter.height as i32);
            let data = r.get_image_data(fid, 0, 0, w, h);
            let mut p = Pixels { data, width: w as usize, height: h as usize };
            apply(&self.filters, &mut p, self.node_width, self.pad);
            r.put_image_data(fid, p.data, w, h, 0, 0);
            self.filter_up_to_date = true;
        }
        (self.filter.id, self.filter.width as f64, self.filter.height as f64)
    }

    /// `_releaseCanvasCache`: the scene and filter canvases.
    pub fn release(&self, r: &mut Renderer) {
        self.scene.release(r);
        self.filter.release(r);
    }
}

/// `el.mirrorFaces`, if any.
pub fn mirror_faces_of(el: &Value) -> Option<MirrorFaces> {
    let m = &el["mirrorFaces"];
    if !m.is_object() {
        return None;
    }
    let boxes = m["boxes"].as_array()?.iter().map(|b| Crop { x: f(&b["x"]), y: f(&b["y"]), w: f(&b["w"]), h: f(&b["h"]) }).collect();
    Some(MirrorFaces { boxes, style: m["style"].as_str().unwrap_or("").to_string(), seed: m["seed"].as_f64().unwrap_or(0.0) as u32 })
}

/// `rngFrom(seed)` (model/templates/common.ts): mulberry32.
pub struct Rng(u32);

impl Rng {
    pub fn new(seed: f64) -> Rng {
        // `seed >>> 0`: ToUint32.
        let s = if seed.is_finite() { (seed.trunc().rem_euclid(4294967296.0)) as u32 } else { 0 };
        Rng(s)
    }

    pub fn next(&mut self) -> f64 {
        self.0 = self.0.wrapping_add(0x6d2b79f5);
        let mut t = self.0;
        t = (t ^ (t >> 15)).wrapping_mul(t | 1);
        t ^= t.wrapping_add((t ^ (t >> 7)).wrapping_mul(t | 61));
        (t ^ (t >> 14)) as f64 / 4294967296.0
    }
}

/// `tapeStrips(el, W)` (model/tape.ts) as path calls (`tapeAttrs`' sceneFunc): one closed torn-end strip per corner.
pub fn tape_path(el: &Value, ab_w: f64) -> Vec<(&'static str, Vec<f64>)> {
    let corners: Vec<&str> = el["tape"]["corners"].as_array().map(|a| a.iter().filter_map(Value::as_str).collect()).unwrap_or_default();
    let mut ops = vec![];
    if corners.is_empty() {
        return ops;
    }
    let fw = f(&el["w"]) * ab_w;
    let fh = fw * f(&el["aspect"]);
    let mut rng = Rng::new(f(&el["tape"]["seed"]));
    let len = f64::max(ab_w * 0.07, f64::min(ab_w * 0.16, f64::min(fw, fh) * 0.34));
    let thick = len * 0.3;
    for c in corners {
        let (cx, cy, base) = match c {
            "tl" => (0.0, 0.0, -45.0),
            "tr" => (fw, 0.0, 45.0),
            "bl" => (0.0, fh, 45.0),
            _ => (fw, fh, -45.0),
        };
        let a = ((base + (rng.next() * 2.0 - 1.0) * 9.0) * std::f64::consts::PI) / 180.0;
        let shift = (rng.next() * 2.0 - 1.0) * len * 0.08;
        let half = len / 2.0;
        let teeth = 5;
        let mut pts: Vec<(f64, f64)> = vec![(-half, -thick / 2.0), (half, -thick / 2.0)];
        let sign = |i: i32| if i % 2 != 0 { 1.0 } else { -1.0 };
        for i in 1..teeth {
            pts.push((half + sign(i) * thick * 0.08 * (0.5 + rng.next()), -thick / 2.0 + (thick * i as f64) / teeth as f64));
        }
        pts.push((half, thick / 2.0));
        pts.push((-half, thick / 2.0));
        for i in (1..teeth).rev() {
            pts.push((-half + sign(i) * thick * 0.08 * (0.5 + rng.next()), -thick / 2.0 + (thick * i as f64) / teeth as f64));
        }
        let (cos, sin) = (crate::jsmath::cos(a), crate::jsmath::sin(a));
        for (k, (u, v)) in pts.iter().enumerate() {
            let p = vec![cx + (u + shift) * cos - v * sin, cy + (u + shift) * sin + v * cos];
            ops.push((if k == 0 { "moveTo" } else { "lineTo" }, p));
        }
        ops.push(("closePath", vec![]));
    }
    ops
}
