//! Parallel Rust gallery thumbnail renderer (rust-ab-stage-c-renderer.md / Track 6).
//! Renders batches of `FlyerDoc` thumbnails (320 px wide JPEG q=85) across all CPU cores
//! with `rayon`, `tiny-skia`, `cosmic-text`, and `flyer-imaging` (`grain`, `paper`, `folds`,
//! `cutout_alpha`). Assets are uploaded once per project session and cached in `ThumbState`.
//! Flyers using curved `arc` text return `None` so the frontend renders those rare cards with Konva.

use crate::fonts::FontState;
use base64::{engine::general_purpose::STANDARD as B64, Engine as _};
use cosmic_text::{
    Align, Attrs, Buffer, Family, FontSystem, Metrics, Shaping, Style as FontStyle, SwashCache,
    Weight, Wrap,
};
use image::{
    codecs::jpeg::JpegEncoder,
    imageops::FilterType,
    DynamicImage, GenericImageView, ImageDecoder, ImageReader, RgbaImage,
};
use rayon::prelude::*;
use serde::Deserialize;
use std::{
    collections::{HashMap, HashSet},
    io::Cursor,
    path::PathBuf,
    sync::{Arc, Mutex, RwLock},
};
use tauri::AppHandle;
use tiny_skia::{
    Color, FillRule, Paint, PathBuilder, Pixmap, PixmapPaint, Rect, Transform,
};

const MAX_CACHE_SIDE: u32 = 720;
const GRAIN_CELL: f64 = 1.4;
const GRAIN_STRENGTH: f64 = 0.09;

#[derive(Clone)]
pub struct CachedImage {
    pub rgba: Arc<RgbaImage>,
}

#[derive(Default)]
pub struct ThumbState {
    assets: RwLock<HashMap<String, CachedImage>>,
    /// Full-resolution decoded assets used transiently during parallel batch PNG export.
    full_assets: RwLock<HashMap<String, CachedImage>>,
    /// Loaded font binaries keyed by lowercase family name (or shipped file key).
    fonts: Mutex<HashMap<String, Vec<Arc<Vec<u8>>>>>,
    shipped_loaded: Mutex<bool>,
}

impl ThumbState {
    pub fn clear(&self) {
        self.assets.write().unwrap().clear();
        self.full_assets.write().unwrap().clear();
    }

    pub fn has_asset(&self, id: &str) -> bool {
        self.assets.read().unwrap().contains_key(id)
    }
}

// --- Simplified FlyerDoc deserialization (mirrors src/model/types.ts) -----------------------

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ThumbDoc {
    pub artboard: ThumbArtboard,
    pub elements: Vec<ThumbElement>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ThumbArtboard {
    pub width: f64,
    pub height: f64,
    pub background: String,
}

#[derive(Debug, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum ThumbElement {
    Text(ThumbText),
    Image(ThumbImage),
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ThumbText {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    #[serde(default)]
    pub rotation: f64,
    #[serde(default = "one")]
    pub opacity: f64,
    #[serde(default = "yes")]
    pub visible: bool,
    pub text: String,
    pub font_family: String,
    #[serde(default = "w400")]
    pub font_weight: u16,
    #[serde(default)]
    pub italic: bool,
    pub font_size: f64,
    pub fill: String,
    #[serde(default = "align_left")]
    pub align: String,
    #[serde(default = "one_two")]
    pub line_height: f64,
    #[serde(default)]
    pub stroke: String,
    #[serde(default)]
    pub stroke_width: f64,
    #[serde(default)]
    pub stretch: Option<f64>,
    #[serde(default)]
    pub shadow: Option<bool>,
    #[serde(default)]
    pub label: Option<ThumbLabel>,
    #[serde(default)]
    pub arc: Option<f64>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ThumbLabel {
    pub shape: String,
    pub fill: String,
    pub padding: f64,
    #[serde(default)]
    pub full_width: Option<bool>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ThumbCrop {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ThumbLevels {
    pub black: f64,
    pub white: f64,
    pub gamma: f64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ThumbTint {
    pub color: String,
    #[serde(default)]
    pub key: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ThumbOutline {
    pub color: String,
    pub width: f64,
    pub opacity: f64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ThumbFinish {
    pub kind: String,
    #[serde(default)]
    pub seed: u32,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ThumbCutout {
    pub mask_id: String,
}

/// Upside-down face copies in the mirrored floor reflection, hidden with a style (mirror-guards-plan.md).
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ThumbMirrorFaces {
    pub boxes: Vec<ThumbCrop>,
    pub style: String,
    pub seed: u32,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ThumbImage {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub aspect: f64,
    #[serde(default)]
    pub rotation: f64,
    #[serde(default = "one")]
    pub opacity: f64,
    #[serde(default = "yes")]
    pub visible: bool,
    pub asset_id: String,
    #[serde(default)]
    pub crop: Option<ThumbCrop>,
    #[serde(default)]
    pub grayscale: Option<bool>,
    #[serde(default)]
    pub levels: Option<ThumbLevels>,
    #[serde(default)]
    pub contrast: Option<f64>,
    #[serde(default)]
    pub saturation: Option<f64>,
    #[serde(default)]
    pub luminance: Option<f64>,
    #[serde(default)]
    pub finish: Option<ThumbFinish>,
    #[serde(default)]
    pub duotone: Option<[String; 2]>,
    #[serde(default)]
    pub tint: Option<ThumbTint>,
    #[serde(default)]
    pub outline: Option<ThumbOutline>,
    #[serde(default)]
    pub cutout: Option<ThumbCutout>,
    #[serde(default)]
    pub tape: Option<serde_json::Value>,
    #[serde(default)]
    pub mirror_pad: Option<bool>,
    #[serde(default)]
    pub mirror_faces: Option<ThumbMirrorFaces>,
    #[serde(default)]
    pub soft_fill: Option<bool>,
}

fn one() -> f64 { 1.0 }
fn one_two() -> f64 { 1.2 }
fn yes() -> bool { true }
fn w400() -> u16 { 400 }
fn align_left() -> String { "left".to_string() }

// --- Colour & pixel filter helpers (matching src/canvas/attrs.ts) ---------------------------

fn hex_to_rgb(hex: &str) -> [u8; 3] {
    let h = hex.trim().trim_start_matches('#');
    let expanded: String;
    let s = if h.len() == 3 {
        expanded = h.chars().flat_map(|c| [c, c]).collect();
        expanded.as_str()
    } else {
        h
    };
    let n = u32::from_str_radix(s.get(0..6).unwrap_or("000000"), 16).unwrap_or(0);
    [((n >> 16) & 255) as u8, ((n >> 8) & 255) as u8, (n & 255) as u8]
}

fn decode_image_for_cache(bytes: &[u8]) -> Result<CachedImage, String> {
    let reader = ImageReader::new(Cursor::new(bytes))
        .with_guessed_format()
        .map_err(|e| e.to_string())?;
    let mut decoder = reader.into_decoder().map_err(|e| e.to_string())?;
    let orient = decoder.orientation().unwrap_or(image::metadata::Orientation::NoTransforms);
    let mut img = DynamicImage::from_decoder(decoder).map_err(|e| e.to_string())?;
    if orient != image::metadata::Orientation::NoTransforms {
        img.apply_orientation(orient);
    }
    let (orig_w, orig_h) = img.dimensions();
    let max_d = orig_w.max(orig_h);
    let rgba = if max_d > MAX_CACHE_SIDE {
        let s = MAX_CACHE_SIDE as f64 / max_d as f64;
        let nw = ((orig_w as f64 * s).round() as u32).max(1);
        let nh = ((orig_h as f64 * s).round() as u32).max(1);
        img.resize_exact(nw, nh, FilterType::Triangle).to_rgba8()
    } else {
        img.to_rgba8()
    };
    Ok(CachedImage { rgba: Arc::new(rgba) })
}

fn decode_image_full_res(bytes: &[u8]) -> Result<CachedImage, String> {
    let reader = ImageReader::new(Cursor::new(bytes))
        .with_guessed_format()
        .map_err(|e| e.to_string())?;
    let mut decoder = reader.into_decoder().map_err(|e| e.to_string())?;
    let orient = decoder.orientation().unwrap_or(image::metadata::Orientation::NoTransforms);
    let mut img = DynamicImage::from_decoder(decoder).map_err(|e| e.to_string())?;
    if orient != image::metadata::Orientation::NoTransforms {
        img.apply_orientation(orient);
    }
    Ok(CachedImage { rgba: Arc::new(img.to_rgba8()) })
}

fn apply_hsl_shift(data: &mut [u8], sat_delta: f64, lum_delta: f64) {
    // Matches Konva.Filters.HSL: saturation & luminance are additive deltas (-2..2 / -1..1).
    for p in data.chunks_exact_mut(4) {
        let r = p[0] as f64 / 255.0;
        let g = p[1] as f64 / 255.0;
        let b = p[2] as f64 / 255.0;
        let max = r.max(g).max(b);
        let min = r.min(g).min(b);
        let mut l = (max + min) / 2.0;
        let d = max - min;
        let (h, mut s) = if d == 0.0 {
            (0.0, 0.0)
        } else {
            let s = if l > 0.5 { d / (2.0 - max - min) } else { d / (max + min) };
            let h = if max == r {
                (g - b) / d + if g < b { 6.0 } else { 0.0 }
            } else if max == g {
                (b - r) / d + 2.0
            } else {
                (r - g) / d + 4.0
            };
            (h * 60.0, s)
        };
        s = (s + sat_delta).clamp(0.0, 1.0);
        l = (l + lum_delta).clamp(0.0, 1.0);
        let k = |n: f64| (n + h / 30.0) % 12.0;
        let a = s * l.min(1.0 - l);
        let f = |n: f64| l - a * (-1.0f64).max((k(n) - 3.0).min((9.0 - k(n)).min(1.0)));
        p[0] = (f(0.0) * 255.0).round().clamp(0.0, 255.0) as u8;
        p[1] = (f(8.0) * 255.0).round().clamp(0.0, 255.0) as u8;
        p[2] = (f(4.0) * 255.0).round().clamp(0.0, 255.0) as u8;
    }
}

fn apply_outline(data: &mut [u8], w: usize, h: usize, radius: usize, color: [u8; 3], opacity: f64) {
    let n = w * h;
    let mut a = vec![0.0f32; n];
    for i in 0..n {
        a[i] = data[i * 4 + 3] as f32 / 255.0;
    }
    let mut tmp = vec![0.0f32; n];
    for y in 0..h {
        let row = y * w;
        for x in 0..w {
            let mut m = 0.0f32;
            for k in x.saturating_sub(radius)..=(x + radius).min(w - 1) {
                m = m.max(a[row + k]);
            }
            tmp[row + x] = m;
        }
    }
    let mut dil = vec![0.0f32; n];
    for x in 0..w {
        for y in 0..h {
            let mut m = 0.0f32;
            for k in y.saturating_sub(radius)..=(y + radius).min(h - 1) {
                m = m.max(tmp[k * w + x]);
            }
            dil[y * w + x] = m;
        }
    }
    for y in 0..h {
        for x in 0..w {
            let mut s = 0.0f32;
            let mut cnt = 0.0f32;
            for dy in -1i32..=1 {
                let yy = y as i32 + dy;
                if yy < 0 || yy >= h as i32 { continue; }
                for dx in -1i32..=1 {
                    let xx = x as i32 + dx;
                    if xx < 0 || xx >= w as i32 { continue; }
                    s += dil[yy as usize * w + xx as usize];
                    cnt += 1.0;
                }
            }
            let i = y * w + x;
            let la = a[i] as f64;
            let oa = (s / cnt) as f64 * opacity * (1.0 - la);
            let ra = la + oa;
            if ra <= 0.0 { continue; }
            let p = i * 4;
            data[p] = ((data[p] as f64 * la + color[0] as f64 * oa) / ra).round().clamp(0.0, 255.0) as u8;
            data[p + 1] = ((data[p + 1] as f64 * la + color[1] as f64 * oa) / ra).round().clamp(0.0, 255.0) as u8;
            data[p + 2] = ((data[p + 2] as f64 * la + color[2] as f64 * oa) / ra).round().clamp(0.0, 255.0) as u8;
            data[p + 3] = (ra * 255.0).round().clamp(0.0, 255.0) as u8;
        }
    }
}

fn premultiply_into_pixmap(rgba: &[u8], w: u32, h: u32) -> Option<Pixmap> {
    let mut pm = Pixmap::new(w, h)?;
    for (dst, src) in pm.data_mut().chunks_exact_mut(4).zip(rgba.chunks_exact(4)) {
        let a = src[3] as u16;
        if a == 255 {
            dst.copy_from_slice(src);
        } else if a == 0 {
            dst.copy_from_slice(&[0, 0, 0, 0]);
        } else {
            dst[0] = ((src[0] as u16 * a + 127) / 255) as u8;
            dst[1] = ((src[1] as u16 * a + 127) / 255) as u8;
            dst[2] = ((src[2] as u16 * a + 127) / 255) as u8;
            dst[3] = src[3];
        }
    }
    Some(pm)
}

fn render_image_element(
    canvas: &mut Pixmap,
    el: &ThumbImage,
    ab: &ThumbArtboard,
    scale: f64,
    assets: &HashMap<String, CachedImage>,
) {
    if !el.visible || el.opacity <= 0.0 {
        return;
    }
    let Some(cached) = assets.get(&el.asset_id) else { return };
    let node_w = el.w * ab.width;
    let node_h = node_w * el.aspect;
    let dst_w = (node_w * scale).round().max(1.0) as u32;
    let dst_h = (node_h * scale).round().max(1.0) as u32;
    let pad_node = el.outline.as_ref().map(|o| (o.width * node_w).ceil() + 2.0).unwrap_or(0.0);
    let pad_px = (pad_node * scale).round() as u32;

    // Crop from cached RGBA (coordinates are fractional 0..1, or outside 0..1 with virtual 3×3 mirror_pad).
    let src = &cached.rgba;
    let (sw, sh) = src.dimensions();
    let use_mirror_3x3 = el.mirror_pad.unwrap_or(false)
        && el.crop.as_ref().map(|c| {
            let eps = 1e-4;
            c.x < -eps || c.y < -eps || c.x + c.w > 1.0 + eps || c.y + c.h > 1.0 + eps
        }).unwrap_or(false);
    let resized = if use_mirror_3x3 {
        let c = el.crop.as_ref().unwrap();
        let mut out = image::RgbaImage::new(dst_w, dst_h);
        let sw_f = sw as f64;
        let sh_f = sh as f64;
        let max_x = (sw - 1) as f64;
        let max_y = (sh - 1) as f64;
        let raw = src.as_raw();
        let stride = (sw * 4) as usize;
        let mirror_coord = |t: f64| -> f64 {
            let m = if t < 0.0 { -t } else if t > 1.0 { 2.0 - t } else { t };
            m.clamp(0.0, 1.0)
        };
        for dy in 0..dst_h {
            let v = c.y + ((dy as f64 + 0.5) / dst_h as f64) * c.h;
            let mv = mirror_coord(v);
            let dy_out = if v < 0.0 { -v } else if v > 1.0 { v - 1.0 } else { 0.0 };
            let sy = (mv * sh_f - 0.5).clamp(0.0, max_y);
            let y0 = sy.floor() as usize;
            let y1 = (y0 + 1).min((sh - 1) as usize);
            let fy = sy - y0 as f64;
            for dx in 0..dst_w {
                let u = c.x + ((dx as f64 + 0.5) / dst_w as f64) * c.w;
                let mu = mirror_coord(u);
                let dx_out = if u < 0.0 { -u } else if u > 1.0 { u - 1.0 } else { 0.0 };
                let sx = (mu * sw_f - 0.5).clamp(0.0, max_x);
                let x0 = sx.floor() as usize;
                let x1 = (x0 + 1).min((sw - 1) as usize);
                let fx = sx - x0 as f64;
                let i00 = y0 * stride + x0 * 4;
                let i10 = y0 * stride + x1 * 4;
                let i01 = y1 * stride + x0 * 4;
                let i11 = y1 * stride + x1 * 4;
                let fade = 1.0 - (dx_out.max(dy_out).min(1.0) * 0.5);
                let mut px = [0u8; 4];
                for ch in 0..4 {
                    let top = raw[i00 + ch] as f64 * (1.0 - fx) + raw[i10 + ch] as f64 * fx;
                    let bot = raw[i01 + ch] as f64 * (1.0 - fx) + raw[i11 + ch] as f64 * fx;
                    let val = top * (1.0 - fy) + bot * fy;
                    px[ch] = if ch < 3 { (val * fade).round().clamp(0.0, 255.0) as u8 } else { val.round().clamp(0.0, 255.0) as u8 };
                }
                out.put_pixel(dx, dy, image::Rgba(px));
            }
        }
        // Upside-down face copies in the floor reflection: hidden (same pixels as Konva, model/effects/mirrorFaces.ts).
        if let Some(mf) = el.mirror_faces.as_ref().filter(|m| !m.boxes.is_empty()) {
            let (ow, oh) = out.dimensions();
            let mut pxs = flyer_imaging::Pixels { data: out.into_raw(), width: ow as usize, height: oh as usize };
            let boxes: Vec<flyer_imaging::Crop> = mf.boxes.iter().map(|b| flyer_imaging::Crop { x: b.x, y: b.y, w: b.w, h: b.h }).collect();
            let cr = flyer_imaging::Crop { x: c.x, y: c.y, w: c.w, h: c.h };
            flyer_imaging::mirror_faces(&mut pxs, cr, &boxes, flyer_imaging::mirror_face_style_id(&mf.style), mf.seed);
            image::RgbaImage::from_raw(ow, oh, pxs.data).expect("same size")
        } else {
            out
        }
    } else {
        let crop = el.crop.as_ref().map(|c| {
            let cx = (c.x * sw as f64).round().clamp(0.0, (sw - 1) as f64) as u32;
            let cy = (c.y * sh as f64).round().clamp(0.0, (sh - 1) as f64) as u32;
            let cw = (c.w * sw as f64).round().max(1.0).min((sw - cx) as f64) as u32;
            let ch = (c.h * sh as f64).round().max(1.0).min((sh - cy) as f64) as u32;
            (cx, cy, cw, ch)
        });
        let cropped = if let Some((cx, cy, cw, ch)) = crop {
            image::imageops::crop_imm(src.as_ref(), cx, cy, cw, ch).to_image()
        } else {
            (**src).clone()
        };
        if el.soft_fill.unwrap_or(false) {
            // Blurred small, then stretched (renderSoftFill, src/canvas/attrs.ts).
            let (w, h) = (flyer_imaging::SOFT_FILL_W, ((flyer_imaging::SOFT_FILL_W as f64 * el.aspect).round() as u32).max(1));
            let small = image::imageops::resize(&cropped, w, h, FilterType::Triangle);
            let mut pxs = flyer_imaging::Pixels { data: small.into_raw(), width: w as usize, height: h as usize };
            flyer_imaging::soft_fill(&mut pxs);
            let small = image::RgbaImage::from_raw(w, h, pxs.data).expect("same size");
            image::imageops::resize(&small, dst_w, dst_h, FilterType::Triangle)
        } else {
            image::imageops::resize(&cropped, dst_w, dst_h, FilterType::Triangle)
        }
    };

    let full_w = dst_w + 2 * pad_px;
    let full_h = dst_h + 2 * pad_px;
    let mut data = vec![0u8; (full_w * full_h * 4) as usize];
    for y in 0..dst_h {
        let src_row = (y * dst_w * 4) as usize;
        let dst_row = (((y + pad_px) * full_w + pad_px) * 4) as usize;
        data[dst_row..dst_row + (dst_w * 4) as usize]
            .copy_from_slice(&resized.as_raw()[src_row..src_row + (dst_w * 4) as usize]);
    }

    // Filter pipeline matching src/canvas/attrs.ts `imageFilters(el)`:
    if el.grayscale.unwrap_or(false) {
        for p in data.chunks_exact_mut(4) {
            let l = (0.299 * p[0] as f64 + 0.587 * p[1] as f64 + 0.114 * p[2] as f64).round().clamp(0.0, 255.0) as u8;
            p[0] = l;
            p[1] = l;
            p[2] = l;
        }
    }
    if let Some(lv) = &el.levels {
        let mut lut = [0u8; 256];
        let span = (lv.white - lv.black).max(1e-6);
        for i in 0..256 {
            let t = ((i as f64 / 255.0 - lv.black) / span).clamp(0.0, 1.0);
            lut[i] = (255.0 * t.powf(lv.gamma)).round().clamp(0.0, 255.0) as u8;
        }
        for p in data.chunks_exact_mut(4) {
            p[0] = lut[p[0] as usize];
            p[1] = lut[p[1] as usize];
            p[2] = lut[p[2] as usize];
        }
    }
    if let Some(c) = el.contrast {
        if c != 0.0 {
            let f = ((c + 100.0) / 100.0).powi(2);
            for p in data.chunks_exact_mut(4) {
                for ch in 0..3 {
                    let v = ((p[ch] as f64 / 255.0 - 0.5) * f + 0.5) * 255.0;
                    p[ch] = v.round().clamp(0.0, 255.0) as u8;
                }
            }
        }
    }
    if el.saturation.unwrap_or(0.0) != 0.0 || el.luminance.unwrap_or(0.0) != 0.0 {
        apply_hsl_shift(&mut data, el.saturation.unwrap_or(0.0), el.luminance.unwrap_or(0.0));
    }
    if let Some(fin) = &el.finish {
        if fin.kind != "clean" {
            let mut px = flyer_imaging::Pixels { data, width: full_w as usize, height: full_h as usize };
            let cache_scale = full_w as f64 / (node_w + 2.0 * pad_node).max(1.0);
            match fin.kind.as_str() {
                "grain" => flyer_imaging::grain(&mut px, GRAIN_CELL * cache_scale, GRAIN_STRENGTH, fin.seed),
                "folds" => flyer_imaging::folds(&mut px, fin.seed),
                "paper_folds" => {
                    flyer_imaging::paper(&mut px, fin.seed);
                    flyer_imaging::folds(&mut px, fin.seed);
                }
                _ => {}
            }
            data = px.data;
        }
    }
    if let Some(duo) = &el.duotone {
        let dk = hex_to_rgb(&duo[0]);
        let lt = hex_to_rgb(&duo[1]);
        for p in data.chunks_exact_mut(4) {
            let t = (0.299 * p[0] as f64 + 0.587 * p[1] as f64 + 0.114 * p[2] as f64) / 255.0;
            p[0] = (dk[0] as f64 + (lt[0] as f64 - dk[0] as f64) * t).round().clamp(0.0, 255.0) as u8;
            p[1] = (dk[1] as f64 + (lt[1] as f64 - dk[1] as f64) * t).round().clamp(0.0, 255.0) as u8;
            p[2] = (dk[2] as f64 + (lt[2] as f64 - dk[2] as f64) * t).round().clamp(0.0, 255.0) as u8;
        }
    }
    if let Some(tint) = &el.tint {
        let c = hex_to_rgb(&tint.color);
        let key = tint.key.as_deref().unwrap_or("alpha");
        for p in data.chunks_exact_mut(4) {
            let l = (0.299 * p[0] as f64 + 0.587 * p[1] as f64 + 0.114 * p[2] as f64) / 255.0;
            let a = match key {
                "light" => l,
                "dark" => 1.0 - l,
                _ => 1.0,
            };
            let shaped = if key == "alpha" { 1.0 } else { ((a - 0.12) / 0.7).clamp(0.0, 1.0) };
            p[3] = (p[3] as f64 * shaped).round().clamp(0.0, 255.0) as u8;
            p[0] = c[0];
            p[1] = c[1];
            p[2] = c[2];
        }
    }
    if let Some(ol) = &el.outline {
        if ol.width > 0.0 && ol.opacity > 0.0 {
            let r = (ol.width * node_w * scale).round().max(1.0) as usize;
            apply_outline(&mut data, full_w as usize, full_h as usize, r, hex_to_rgb(&ol.color), ol.opacity);
        }
    }
    if let Some(cut) = &el.cutout {
        if let Some(mask_img) = assets.get(&cut.mask_id) {
            let (mw, mh) = mask_img.rgba.dimensions();
            let mut mdata = Vec::with_capacity((mw * mh) as usize);
            for p in mask_img.rgba.as_raw().chunks_exact(4) {
                mdata.push(p[0]);
            }
            let mask = flyer_imaging::Mask { data: mdata, width: mw as usize, height: mh as usize };
            let c = el.crop.as_ref().map(|cr| flyer_imaging::Crop { x: cr.x, y: cr.y, w: cr.w, h: cr.h })
                .unwrap_or(flyer_imaging::Crop { x: 0.0, y: 0.0, w: 1.0, h: 1.0 });
            let mut frame = flyer_imaging::Pixels { data, width: full_w as usize, height: full_h as usize };
            flyer_imaging::cutout_alpha(&mut frame, &mask, c, true, 0.3, 0.7);
            data = frame.data;
        }
    }

    let Some(pm) = premultiply_into_pixmap(&data, full_w, full_h) else { return };
    let x = (el.x * ab.width - pad_node) * scale;
    let y = (el.y * ab.height - pad_node) * scale;
    let mut tf = Transform::identity();
    if el.rotation.abs() > 1e-4 {
        // Rotate around the element's top-left corner (x + pad, y + pad), matching Konva.
        let ox = (el.x * ab.width * scale) as f32;
        let oy = (el.y * ab.height * scale) as f32;
        tf = Transform::from_translate(-(pad_px as f32), -(pad_px as f32))
            .post_rotate(el.rotation as f32)
            .post_translate(ox, oy);
    } else {
        tf = tf.post_translate(x as f32, y as f32);
    }
    let paint = PixmapPaint { opacity: el.opacity as f32, ..PixmapPaint::default() };
    canvas.draw_pixmap(0, 0, pm.as_ref(), &paint, tf, None);
}

fn draw_label_shape(
    canvas: &mut Pixmap,
    el: &ThumbText,
    ab: &ThumbArtboard,
    scale: f64,
    text_w: f32,
    text_h: f32,
) {
    let Some(label) = &el.label else { return };
    let [r, g, b] = hex_to_rgb(&label.fill);
    let mut paint = Paint::default();
    paint.set_color(Color::from_rgba8(r, g, b, (el.opacity * 255.0).round() as u8));
    paint.anti_alias = true;

    let pad = (el.font_size * ab.width * label.padding * scale) as f32;
    let box_w = (el.w * ab.width * scale) as f32;
    let w = if label.full_width.unwrap_or(false) { box_w } else { text_w.min(box_w) };
    let lx = match el.align.as_str() {
        "center" => (box_w - w) * 0.5,
        "right" => box_w - w,
        _ => 0.0,
    };
    let rx = lx - pad;
    let ry = -pad * 0.6;
    let rw = w + 2.0 * pad;
    let rh = text_h + 1.2 * pad;

    let mut pb = PathBuilder::new();
    if label.shape == "starburst" {
        let cx = rx + rw * 0.5;
        let cy = ry + rh * 0.5;
        let outer_x = rw * 0.62;
        let outer_y = rh * 0.68;
        let points = 16;
        for i in 0..(points * 2) {
            let ang = (i as f32) * std::f32::consts::PI / points as f32;
            let mult = if i % 2 == 0 { 1.0 } else { 0.78 };
            let px = cx + ang.cos() * outer_x * mult;
            let py = cy + ang.sin() * outer_y * mult;
            if i == 0 { pb.move_to(px, py); } else { pb.line_to(px, py); }
        }
        pb.close();
    } else if label.shape == "pill" {
        let rad = (rh * 0.5).min(rw * 0.5);
        if let Some(rect) = Rect::from_xywh(rx, ry, rw, rh) {
            let _ = rad;
            pb.push_rect(rect);
        }
    } else if let Some(rect) = Rect::from_xywh(rx, ry, rw, rh) {
        pb.push_rect(rect);
    }

    if let Some(path) = pb.finish() {
        let ox = (el.x * ab.width * scale) as f32;
        let oy = (el.y * ab.height * scale) as f32;
        let tf = Transform::from_rotate(el.rotation as f32).post_translate(ox, oy);
        canvas.fill_path(&path, &paint, FillRule::Winding, tf, None);
    }
}

fn render_text_element(
    canvas: &mut Pixmap,
    el: &ThumbText,
    ab: &ThumbArtboard,
    scale: f64,
    font_system: &mut FontSystem,
    swash: &mut SwashCache,
) {
    if !el.visible || el.opacity <= 0.0 || el.text.is_empty() {
        return;
    }
    let stretch = el.stretch.filter(|&s| s > 0.0).unwrap_or(1.0) as f32;
    let font_px = (el.font_size * ab.width * scale) as f32;
    if font_px < 1.0 {
        return;
    }
    let line_px = (font_px * el.line_height as f32).max(font_px * 0.8);
    let wrap_w = ((el.w * ab.width * scale) as f32 / stretch).max(1.0);

    let mut buffer = Buffer::new(font_system, Metrics::new(font_px, line_px));
    buffer.set_wrap(font_system, Wrap::Word);
    buffer.set_size(font_system, Some(wrap_w), None);
    let align = match el.align.as_str() {
        "center" => Some(Align::Center),
        "right" => Some(Align::Right),
        _ => Some(Align::Left),
    };
    let attrs = Attrs::new()
        .family(Family::Name(&el.font_family))
        .weight(Weight(el.font_weight))
        .style(if el.italic { FontStyle::Italic } else { FontStyle::Normal });
    buffer.set_text(font_system, &el.text, attrs, Shaping::Advanced);
    for line in buffer.lines.iter_mut() {
        line.set_align(align);
    }
    buffer.shape_until_scroll(font_system, false);

    // Measure text bounds for label & local pixmap.
    let mut max_w = 0.0f32;
    let mut lines = 0usize;
    for run in buffer.layout_runs() {
        max_w = max_w.max(run.line_w);
        lines += 1;
    }
    let text_h = (lines.max(1) as f32) * line_px;
    draw_label_shape(canvas, el, ab, scale, max_w * stretch, text_h);

    let pad = 8i32;
    let local_w = (wrap_w.ceil() as i32 + pad * 2).max(2) as u32;
    let local_h = (text_h.ceil() as i32 + pad * 2).max(2) as u32;
    let Some(mut pm) = Pixmap::new(local_w, local_h) else { return };
    let pw = local_w as i32;
    let ph = local_h as i32;
    let pixels = pm.data_mut();
    let fill_rgb = hex_to_rgb(&el.fill);
    let has_shadow = el.shadow.unwrap_or(false);
    let stroke_px = (el.stroke_width as f32) * font_px;
    let has_stroke = stroke_px >= 0.35 && !el.stroke.is_empty();
    let stroke_rgb = if has_stroke { hex_to_rgb(&el.stroke) } else { [0, 0, 0] };

    let mut passes: Vec<(i32, i32, [u8; 3], f32)> = Vec::new();
    if has_shadow {
        passes.push((1, 2, [0, 0, 0], 0.55));
    }
    if has_stroke {
        let sa = (stroke_px * 0.55).clamp(0.2, 1.0);
        for (ox, oy) in [(-1, 0), (1, 0), (0, -1), (0, 1)] {
            passes.push((ox, oy, stroke_rgb, sa));
        }
    }
    passes.push((0, 0, fill_rgb, 1.0));

    for (ox, oy, rgb, alpha_scale) in passes {
        for run in buffer.layout_runs() {
            for glyph in run.glyphs.iter() {
                let physical = glyph.physical((pad as f32, pad as f32 + run.line_y), 1.0);
                let Some(img) = swash.get_image(font_system, physical.cache_key) else { continue };
                let gx0 = physical.x + img.placement.left + ox;
                let gy0 = physical.y - img.placement.top + oy;
                let gw = img.placement.width as i32;
                let gh = img.placement.height as i32;
                for dy in 0..gh {
                    let py = gy0 + dy;
                    if py < 0 || py >= ph { continue; }
                    for dx in 0..gw {
                        let px = gx0 + dx;
                        if px < 0 || px >= pw { continue; }
                        let src_a = (img.data[(dy * gw + dx) as usize] as f32 / 255.0) * alpha_scale;
                        if src_a <= 0.0 { continue; }
                        let i = ((py * pw + px) * 4) as usize;
                        // Premultiplied source-over blending into local pixmap.
                        let dst_a = pixels[i + 3] as f32 / 255.0;
                        let out_a = src_a + dst_a * (1.0 - src_a);
                        if out_a <= 0.0 { continue; }
                        let inv = 1.0 - src_a;
                        pixels[i] = ((rgb[0] as f32 * src_a + pixels[i] as f32 * inv).round().clamp(0.0, 255.0)) as u8;
                        pixels[i + 1] = ((rgb[1] as f32 * src_a + pixels[i + 1] as f32 * inv).round().clamp(0.0, 255.0)) as u8;
                        pixels[i + 2] = ((rgb[2] as f32 * src_a + pixels[i + 2] as f32 * inv).round().clamp(0.0, 255.0)) as u8;
                        pixels[i + 3] = (out_a * 255.0).round().clamp(0.0, 255.0) as u8;
                    }
                }
            }
        }
    }

    let ox = (el.x * ab.width * scale) as f32;
    let oy = (el.y * ab.height * scale) as f32;
    let tf = Transform::from_translate(-(pad as f32), -(pad as f32))
        .post_scale(stretch, 1.0)
        .post_rotate(el.rotation as f32)
        .post_translate(ox, oy);
    let paint = PixmapPaint { opacity: el.opacity as f32, ..PixmapPaint::default() };
    canvas.draw_pixmap(0, 0, pm.as_ref(), &paint, tf, None);
}

fn can_render_natively(doc: &ThumbDoc, require_assets: Option<&HashMap<String, CachedImage>>) -> bool {
    for el in &doc.elements {
        match el {
            ThumbElement::Text(t) if t.visible && t.arc.unwrap_or(0.0).abs() > 1e-4 => return false,
            ThumbElement::Image(im) if im.visible => {
                if im.tape.is_some() {
                    return false;
                }
                if let Some(assets) = require_assets {
                    if !assets.contains_key(&im.asset_id) {
                        return false;
                    }
                    if let Some(cut) = &im.cutout {
                        if !assets.contains_key(&cut.mask_id) {
                            return false;
                        }
                    }
                }
            }
            _ => {}
        }
    }
    true
}

fn render_doc_pixmap(
    doc: &ThumbDoc,
    width: u32,
    assets: &HashMap<String, CachedImage>,
    font_system: &mut FontSystem,
    swash: &mut SwashCache,
    require_all_assets: bool,
) -> Option<Pixmap> {
    if !can_render_natively(doc, require_all_assets.then_some(assets)) {
        return None;
    }
    let ab = &doc.artboard;
    let scale = width as f64 / ab.width.max(1.0);
    let height = (ab.height * scale).round().max(1.0) as u32;
    let mut canvas = Pixmap::new(width, height)?;
    let [bg_r, bg_g, bg_b] = hex_to_rgb(&ab.background);
    canvas.fill(Color::from_rgba8(bg_r, bg_g, bg_b, 255));

    for el in &doc.elements {
        match el {
            ThumbElement::Image(im) => render_image_element(&mut canvas, im, ab, scale, assets),
            ThumbElement::Text(tx) => render_text_element(&mut canvas, tx, ab, scale, font_system, swash),
        }
    }
    Some(canvas)
}

pub fn render_thumb_jpeg(
    doc: &ThumbDoc,
    width: u32,
    assets: &HashMap<String, CachedImage>,
    font_system: &mut FontSystem,
    swash: &mut SwashCache,
) -> Option<Vec<u8>> {
    let canvas = render_doc_pixmap(doc, width, assets, font_system, swash, false)?;
    let (w, h) = (canvas.width(), canvas.height());
    let mut rgb = Vec::with_capacity((w * h * 3) as usize);
    for p in canvas.data().chunks_exact(4) {
        rgb.push(p[0]);
        rgb.push(p[1]);
        rgb.push(p[2]);
    }
    let mut jpeg = Vec::new();
    let mut enc = JpegEncoder::new_with_quality(&mut jpeg, 85);
    enc.encode(&rgb, w, h, image::ExtendedColorType::Rgb8).ok()?;
    Some(jpeg)
}

pub fn render_full_png(
    doc: &ThumbDoc,
    assets: &HashMap<String, CachedImage>,
    font_system: &mut FontSystem,
    swash: &mut SwashCache,
) -> Option<Vec<u8>> {
    let width = doc.artboard.width.round().max(1.0) as u32;
    let canvas = render_doc_pixmap(doc, width, assets, font_system, swash, true)?;
    let (w, h) = (canvas.width(), canvas.height());
    let mut rgb = Vec::with_capacity((w * h * 3) as usize);
    for p in canvas.data().chunks_exact(4) {
        rgb.push(p[0]);
        rgb.push(p[1]);
        rgb.push(p[2]);
    }
    let mut out = Vec::with_capacity((w * h) as usize);
    {
        let mut enc = png::Encoder::new(&mut out, w, h);
        enc.set_color(png::ColorType::Rgb);
        enc.set_depth(png::BitDepth::Eight);
        enc.set_compression(png::Compression::Fast);
        let mut writer = enc.write_header().ok()?;
        writer.write_image_data(&rgb).ok()?;
    }
    Some(out)
}

// --- Font loading (shipped + system fonts from FontState) -----------------------------------

fn load_shipped_fonts(app: &AppHandle, state: &ThumbState) {
    let mut done = state.shipped_loaded.lock().unwrap();
    if *done {
        return;
    }
    let shipped = [
        ("bebas neue", "BebasNeue-Regular.ttf"),
        ("anton", "Anton-Regular.ttf"),
        ("oswald", "Oswald-Bold.ttf"),
        ("barlow condensed", "BarlowCondensed-Regular.ttf"),
        ("barlow condensed", "BarlowCondensed-Bold.ttf"),
        ("archivo black", "ArchivoBlack-Regular.ttf"),
        ("space grotesk", "SpaceGrotesk-Regular.ttf"),
        ("space grotesk", "SpaceGrotesk-Bold.ttf"),
        ("playfair display", "PlayfairDisplay-Regular.ttf"),
        ("playfair display", "PlayfairDisplay-Bold.ttf"),
        ("zilla slab", "ZillaSlab-Regular.ttf"),
        ("zilla slab", "ZillaSlab-Bold.ttf"),
        ("jetbrains mono", "JetBrainsMono-Regular.ttf"),
        ("jetbrains mono", "JetBrainsMono-Bold.ttf"),
        ("inter", "Inter-Regular.ttf"),
        ("inter", "Inter-Bold.ttf"),
    ];
    let mut map = state.fonts.lock().unwrap();
    for (family, file) in shipped {
        let bytes = app
            .asset_resolver()
            .get(format!("fonts/{file}"))
            .map(|a| a.bytes)
            .or_else(|| {
                for rel in [format!("public/fonts/{file}"), format!("../public/fonts/{file}")] {
                    if let Ok(b) = std::fs::read(&rel) {
                        return Some(b);
                    }
                }
                None
            });
        if let Some(b) = bytes {
            map.entry(family.to_string()).or_default().push(Arc::new(b));
        }
    }
    *done = true;
}

fn ensure_system_fonts(families: &HashSet<String>, state: &ThumbState, font_state: &FontState) {
    let missing: Vec<String> = {
        let map = state.fonts.lock().unwrap();
        families.iter().filter(|f| !map.contains_key(*f)).cloned().collect()
    };
    if missing.is_empty() {
        return;
    }
    let paths: Vec<(String, PathBuf)> = {
        let guard = font_state.0.lock().unwrap();
        let Some(list) = guard.as_ref() else { return };
        let mut seen = HashSet::new();
        let mut out = Vec::new();
        for f in list {
            let key = f.family.to_lowercase();
            if missing.contains(&key) && seen.insert((key.clone(), f.path.clone())) {
                out.push((key, f.path.clone()));
            }
        }
        out
    };
    let mut map = state.fonts.lock().unwrap();
    for (key, path) in paths {
        if let Ok(bytes) = std::fs::read(&path) {
            map.entry(key).or_default().push(Arc::new(bytes));
        }
    }
}

fn make_font_system_from(font_blobs: &[Arc<Vec<u8>>]) -> FontSystem {
    let mut db = cosmic_text::fontdb::Database::new();
    for fb in font_blobs {
        db.load_font_data((**fb).clone());
    }
    FontSystem::new_with_locale_and_db("en-US".into(), db)
}

// --- Tauri IPC commands --------------------------------------------------------------------

/// Decodes and caches one asset's pixels in `ThumbState` (header `x-asset-id`).
#[tauri::command]
pub async fn thumb_cache_asset(
    state: tauri::State<'_, ThumbState>,
    request: tauri::ipc::Request<'_>,
) -> Result<(), String> {
    let id = request
        .headers()
        .get("x-asset-id")
        .and_then(|v| v.to_str().ok())
        .ok_or("missing x-asset-id")?
        .to_string();
    if state.has_asset(&id) {
        return Ok(());
    }
    let raw = crate::files::raw_body(&request)?.to_vec();
    let cached = tauri::async_runtime::spawn_blocking(move || decode_image_for_cache(&raw))
        .await
        .map_err(|e| e.to_string())??;
    state.assets.write().unwrap().insert(id, cached);
    Ok(())
}

/// Clears cached thumbnail assets (called when switching/clearing projects).
#[tauri::command]
pub fn thumb_clear_cache(state: tauri::State<'_, ThumbState>) {
    state.clear();
}

/// Renders a batch of `FlyerDoc` thumbnails in parallel via `rayon`.
/// Returns `data:image/jpeg;base64,...` per doc, or `None` if that doc needs Konva fallback.
#[tauri::command]
pub async fn render_thumbs_batch(
    app: AppHandle,
    state: tauri::State<'_, ThumbState>,
    font_state: tauri::State<'_, FontState>,
    docs: Vec<ThumbDoc>,
    width: u32,
) -> Result<Vec<Option<String>>, String> {
    load_shipped_fonts(&app, &state);
    let mut needed = HashSet::new();
    for doc in &docs {
        for el in &doc.elements {
            if let ThumbElement::Text(t) = el {
                needed.insert(t.font_family.to_lowercase());
            }
        }
    }
    ensure_system_fonts(&needed, &state, &font_state);

    let font_blobs: Vec<Arc<Vec<u8>>> = {
        let map = state.fonts.lock().unwrap();
        let mut out = Vec::new();
        for f in &needed {
            if let Some(list) = map.get(f) {
                out.extend(list.iter().cloned());
            }
        }
        // Always include Bebas Neue fallback so unknown families still render cleanly.
        if out.is_empty() {
            if let Some(list) = map.get("bebas neue") {
                out.extend(list.iter().cloned());
            }
        }
        out
    };
    let assets_snapshot: HashMap<String, CachedImage> = state.assets.read().unwrap().clone();

    tauri::async_runtime::spawn_blocking(move || {
        docs.par_iter()
            .map_init(
                || (make_font_system_from(&font_blobs), SwashCache::new()),
                |(fsys, sw), doc| {
                    let jpeg = render_thumb_jpeg(doc, width, &assets_snapshot, fsys, sw)?;
                    Some(format!("data:image/jpeg;base64,{}", B64.encode(jpeg)))
                },
            )
            .collect()
    })
    .await
    .map_err(|e| e.to_string())
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportItem {
    pub file_name: String,
    pub doc: ThumbDoc,
}

/// Decodes and caches one asset at full resolution for batch PNG export (header `x-asset-id`).
/// Returns `false` if the asset format isn't supported natively (e.g. SVG) so flyers using it fall back to Konva.
#[tauri::command]
pub async fn export_cache_asset(
    state: tauri::State<'_, ThumbState>,
    request: tauri::ipc::Request<'_>,
) -> Result<bool, String> {
    let id = request
        .headers()
        .get("x-asset-id")
        .and_then(|v| v.to_str().ok())
        .ok_or("missing x-asset-id")?
        .to_string();
    if state.full_assets.read().unwrap().contains_key(&id) {
        return Ok(true);
    }
    let raw = crate::files::raw_body(&request)?.to_vec();
    let res = tauri::async_runtime::spawn_blocking(move || decode_image_full_res(&raw))
        .await
        .map_err(|e| e.to_string())?;
    match res {
        Ok(cached) => {
            state.full_assets.write().unwrap().insert(id, cached);
            Ok(true)
        }
        Err(_) => Ok(false),
    }
}

/// Clears full-resolution cached assets after a batch export to free RAM.
#[tauri::command]
pub fn export_clear_cache(state: tauri::State<'_, ThumbState>) {
    state.full_assets.write().unwrap().clear();
}

/// Renders a batch of full-resolution PNGs in parallel via `rayon` and writes them directly into the
/// chosen export folder (`ProjectState::export_dir_path`). Returns the indices of items that need Konva fallback.
#[tauri::command]
pub async fn export_batch_pngs(
    app: AppHandle,
    state: tauri::State<'_, ThumbState>,
    font_state: tauri::State<'_, FontState>,
    project_state: tauri::State<'_, crate::files::ProjectState>,
    items: Vec<ExportItem>,
) -> Result<Vec<usize>, String> {
    let dir = project_state.export_dir_path().ok_or("no export folder chosen")?;
    for item in &items {
        if !crate::files::safe_name(&item.file_name) {
            return Err(format!("invalid file name: {}", item.file_name));
        }
    }
    load_shipped_fonts(&app, &state);
    let mut needed = HashSet::new();
    for item in &items {
        for el in &item.doc.elements {
            if let ThumbElement::Text(t) = el {
                needed.insert(t.font_family.to_lowercase());
            }
        }
    }
    ensure_system_fonts(&needed, &state, &font_state);
    let font_blobs: Vec<Arc<Vec<u8>>> = {
        let map = state.fonts.lock().unwrap();
        let mut out = Vec::new();
        for f in &needed {
            if let Some(list) = map.get(f) {
                out.extend(list.iter().cloned());
            }
        }
        if out.is_empty() {
            if let Some(list) = map.get("bebas neue") {
                out.extend(list.iter().cloned());
            }
        }
        out
    };
    let assets_snapshot: HashMap<String, CachedImage> = state.full_assets.read().unwrap().clone();

    tauri::async_runtime::spawn_blocking(move || -> Result<Vec<usize>, String> {
        let results: Vec<Result<Option<usize>, String>> = items
            .par_iter()
            .enumerate()
            .map_init(
                || (make_font_system_from(&font_blobs), SwashCache::new()),
                |(fsys, sw), (idx, item)| {
                    let Some(png) = render_full_png(&item.doc, &assets_snapshot, fsys, sw) else {
                        return Ok(Some(idx));
                    };
                    std::fs::write(dir.join(&item.file_name), &png).map_err(|e| e.to_string())?;
                    Ok(None)
                },
            )
            .collect();
        let mut fallback = Vec::new();
        for r in results {
            if let Some(idx) = r? {
                fallback.push(idx);
            }
        }
        Ok(fallback)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn renders_poster_thumbnail_to_valid_jpeg() {
        let mut img = RgbaImage::new(200, 260);
        for y in 0..260 {
            for x in 0..200 {
                img.put_pixel(x, y, image::Rgba([(x % 255) as u8, (y % 255) as u8, 120, 255]));
            }
        }
        let mut assets = HashMap::new();
        assets.insert(
            "p1".to_string(),
            CachedImage { rgba: Arc::new(img) },
        );
        let doc = ThumbDoc {
            artboard: ThumbArtboard { width: 1080.0, height: 1440.0, background: "#111111".into() },
            elements: vec![
                ThumbElement::Image(ThumbImage {
                    x: 0.0, y: 0.0, w: 1.0, aspect: 1440.0 / 1080.0,
                    rotation: 0.0, opacity: 1.0, visible: true, asset_id: "p1".into(),
                    crop: None, grayscale: Some(true), levels: None, contrast: Some(12.0),
                    saturation: None, luminance: None,
                    finish: Some(ThumbFinish { kind: "grain".into(), seed: 7 }),
                    duotone: None, tint: None, outline: None, cutout: None, tape: None, mirror_pad: None, mirror_faces: None, soft_fill: None,
                }),
                ThumbElement::Text(ThumbText {
                    x: 0.05, y: 0.06, w: 0.9, rotation: 0.0, opacity: 1.0, visible: true,
                    text: "BRAILLE".into(), font_family: "Bebas Neue".into(), font_weight: 400,
                    italic: false, font_size: 0.14, fill: "#ffffff".into(), align: "center".into(),
                    line_height: 1.0, stroke: String::new(), stroke_width: 0.0,
                    stretch: None, shadow: Some(true), label: None, arc: None,
                }),
            ],
        };
        let mut font_blobs = Vec::new();
        for rel in ["../public/fonts/BebasNeue-Regular.ttf", "public/fonts/BebasNeue-Regular.ttf"] {
            if let Ok(b) = std::fs::read(rel) {
                font_blobs.push(Arc::new(b));
                break;
            }
        }
        let mut fsys = make_font_system_from(&font_blobs);
        let mut sw = SwashCache::new();
        let jpeg = render_thumb_jpeg(&doc, 320, &assets, &mut fsys, &mut sw).unwrap();
        assert_eq!(&jpeg[0..2], &[0xff, 0xd8], "JPEG SOI");
        assert_eq!(&jpeg[jpeg.len() - 2..], &[0xff, 0xd9], "JPEG EOI");
        let decoded = image::load_from_memory(&jpeg).unwrap();
        assert_eq!(decoded.dimensions(), (320, 427));

        let png = render_full_png(&doc, &assets, &mut fsys, &mut sw).unwrap();
        assert_eq!(&png[0..8], &[137, 80, 78, 71, 13, 10, 26, 10], "PNG signature");
        let decoded_png = image::load_from_memory(&png).unwrap();
        assert_eq!(decoded_png.dimensions(), (1080, 1440));
    }
}
