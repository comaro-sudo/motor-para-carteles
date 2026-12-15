//! Native photo import pipeline (rust-port-plan.md Phase 2):
//! decodes, resizes (<= 2560 px long side), analyzes (colour palette, luminance thirds,
//! 12x16 brightness grid, sharpness/exposure quality, background/content box, dHash),
//! and generates 3x-tall `_mirrors` companions in Rust, parallelized across CPU cores
//! with `rayon`.
//!
//! Security model: folder imports accept only numeric indices into `ProjectState::relink_files`;
//! raw filesystem paths never cross IPC.

use crate::files::ProjectState;
use image::{
    codecs::jpeg::JpegEncoder,
    codecs::png::PngEncoder,
    imageops::FilterType,
    DynamicImage, GenericImageView, ImageDecoder, ImageEncoder, ImageReader, Rgba, RgbaImage,
};
use rayon::prelude::*;
use serde::Serialize;
use std::{
    collections::HashMap,
    io::Cursor,
    path::PathBuf,
    sync::{
        atomic::{AtomicU64, Ordering},
        Mutex,
    },
};
use tauri::ipc::InvokeBody;

pub const MAX_SIDE: u32 = 2560;
const SAMPLE: u32 = 48;
const Q: u32 = 160;
const SHAPE: u32 = 160;
const GRID_W: usize = 12;
const GRID_H: usize = 16;

#[derive(Default)]
pub struct ImportCache {
    next_token: AtomicU64,
    bytes: Mutex<HashMap<u64, Vec<u8>>>,
}

impl ImportCache {
    fn put(&self, data: Vec<u8>) -> u64 {
        let token = self.next_token.fetch_add(1, Ordering::Relaxed) + 1;
        self.bytes.lock().unwrap().insert(token, data);
        token
    }

    fn take(&self, token: u64) -> Option<Vec<u8>> {
        self.bytes.lock().unwrap().remove(&token)
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Crop {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PhotoQuality {
    pub sharpness: f64,
    pub blown: f64,
    pub crushed: f64,
    pub mean: f64,
    pub levels: [f64; 2],
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PhotoAnalysis {
    pub avg: String,
    pub palette: Vec<String>,
    /// Pixel counts of the palette's hue buckets (same order): when the top two are tied (model/palette.ts).
    pub palette_counts: Vec<usize>,
    pub luma_top: f64,
    pub luma_mid: f64,
    pub luma_bottom: f64,
    pub background: String,
    pub content: Crop,
    pub grid: Vec<f64>,
    pub quality: PhotoQuality,
    pub hash: String,
    /// Which dHash bits noise can't flip (16 hex digits, 1 = reliable), as `dHashMask` in model/imaging/clean.ts.
    pub hash_mask: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportedFolderPhoto {
    pub index: usize,
    pub token: u64,
    pub width: u32,
    pub height: u32,
    pub mime: String,
    pub analysis: PhotoAnalysis,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeMirrorResult {
    pub token: u64,
    pub width: u32,
    pub height: u32,
    pub mime: String,
    pub analysis: PhotoAnalysis,
}

// --- Colour helpers (matching src/model/color.ts) ------------------------------------------

fn rgb_to_hex(r: f64, g: f64, b: f64) -> String {
    let ch = |v: f64| -> u8 { v.round().clamp(0.0, 255.0) as u8 };
    format!("#{:02x}{:02x}{:02x}", ch(r), ch(g), ch(b))
}

fn rgb_to_hsl(r: f64, g: f64, b: f64) -> (f64, f64, f64) {
    // Exact operation order of src/model/color.ts (`rgbToHsl`): `d / (2 - max - min)` vs
    // `d / (1 - |2*l - 1|)` can differ by 1 ULP right on the s = 0.25 bucket threshold
    // (e.g. RGB(200, 222, 201) → 0.25000000000000006 in TS vs 0.25).
    let r = r / 255.0;
    let g = g / 255.0;
    let b = b / 255.0;
    let max = r.max(g).max(b);
    let min = r.min(g).min(b);
    let l = (max + min) / 2.0;
    if max == min {
        return (0.0, 0.0, l);
    }
    let d = max - min;
    let s = if l > 0.5 { d / (2.0 - max - min) } else { d / (max + min) };
    let h = if max == r {
        (g - b) / d + if g < b { 6.0 } else { 0.0 }
    } else if max == g {
        (b - r) / d + 2.0
    } else {
        (r - g) / d + 4.0
    };
    (h * 60.0, s, l)
}

fn hsl_to_rgb(h: f64, s: f64, l: f64) -> (f64, f64, f64) {
    // Exact operation order of src/model/color.ts (`hslToRgb`).
    let k = |n: f64| (n + h / 30.0) % 12.0;
    let a = s * l.min(1.0 - l);
    let f = |n: f64| l - a * (-1.0f64).max((k(n) - 3.0).min((9.0 - k(n)).min(1.0)));
    (f(0.0) * 255.0, f(8.0) * 255.0, f(4.0) * 255.0)
}

// --- Photo analysis (matching src/lib/assets.ts) -------------------------------------------

/// The small copies the analysis measures, shrunk the way the browser's `drawImage` does it (the TS
/// analysis gets them from an OffscreenCanvas): default smoothing = bilinear without mipmaps; `high`
/// (only the 9 × 8 dHash) = Skia's mipmaps + bilinear. See crates/flyer-imaging/src/browser_resize.rs.
/// Using `FilterType::Triangle` here made sharpness, grid, levels and content boxes differ from TS
/// (docs/plans/performance/rust-port-plan.md → "Checked after phases 1, 2 and 4").
fn browser_shrink(img: &DynamicImage, w: u32, h: u32, high: bool) -> RgbaImage {
    let src = img.to_rgba8();
    let (sw, sh) = src.dimensions();
    let r = if high {
        flyer_imaging::browser_resize::draw_image_high(src.as_raw(), sw as usize, sh as usize, w as usize, h as usize)
    } else {
        flyer_imaging::browser_resize::draw_image_default(src.as_raw(), sw as usize, sh as usize, w as usize, h as usize)
    };
    RgbaImage::from_raw(w, h, r.data).expect("browser_shrink: size")
}

/// Two palette counts are tied when the smaller is at least (1 − PALETTE_TIE) of the larger (model/palette.ts).
const PALETTE_TIE: f64 = 0.08;
/// Distance from the dead-zone edge for a reliable dHash bit (`HASH_MARGIN` in model/imaging/clean.ts).
const HASH_MARGIN: f64 = 3.0;

fn bits_to_hex(bits: &[u8; 64]) -> String {
    let mut hex = String::with_capacity(16);
    for k in (0..64).step_by(4) {
        let v = (bits[k] << 3) | (bits[k + 1] << 2) | (bits[k + 2] << 1) | bits[k + 3];
        hex.push(char::from_digit(v as u32, 16).unwrap());
    }
    hex
}

/// Palette buckets (k, count, r, g, b) in order, as `rankBuckets` in model/palette.ts: by count, and a
/// run of counts tied with its first one in hue order.
fn rank_buckets(buckets: &[(usize, usize, f64, f64, f64)], min_count: f64, max: usize) -> Vec<(usize, usize, f64, f64, f64)> {
    let tied = |a: usize, b: usize| (a.min(b) as f64) >= (a.max(b) as f64) * (1.0 - PALETTE_TIE);
    let mut sorted: Vec<_> = buckets.iter().copied().filter(|b| b.1 as f64 >= min_count).collect();
    sorted.sort_by(|a, b| b.1.cmp(&a.1).then(a.0.cmp(&b.0)));
    let mut out = Vec::with_capacity(sorted.len());
    let mut i = 0;
    while i < sorted.len() {
        let mut j = i + 1;
        while j < sorted.len() && tied(sorted[i].1, sorted[j].1) {
            j += 1;
        }
        let mut run = sorted[i..j].to_vec();
        run.sort_by(|a, b| a.0.cmp(&b.0));
        out.extend(run);
        i = j;
    }
    out.truncate(max);
    out
}

fn dhash_from_9x8(img: &DynamicImage) -> (String, String) {
    let small = browser_shrink(img, 9, 8, true);
    let mut g = [0.0f64; 72];
    for i in 0..72 {
        let p = small.get_pixel((i % 9) as u32, (i / 9) as u32);
        g[i] = 0.299 * p[0] as f64 + 0.587 * p[1] as f64 + 0.114 * p[2] as f64;
    }
    let mut bits = [0u8; 64];
    let mut mask = [0u8; 64];
    for y in 0..8 {
        for x in 0..8 {
            let (l, r) = (g[y * 9 + x], g[y * 9 + x + 1]);
            bits[y * 8 + x] = u8::from(l > r + 3.0);
            mask[y * 8 + x] = u8::from((l - r - 3.0).abs() > HASH_MARGIN);
        }
    }
    (bits_to_hex(&bits), bits_to_hex(&mask))
}

fn shape_of(img: &DynamicImage) -> (String, Crop) {
    let small = browser_shrink(img, SHAPE, SHAPE, false);
    let luma = |p: &Rgba<u8>| (0.299 * p[0] as f64 + 0.587 * p[1] as f64 + 0.114 * p[2] as f64) / 255.0;

    let mut transparent_px = 0usize;
    let mut border_sum = 0.0f64;
    let mut border_n = 0usize;
    for y in 0..SHAPE {
        for x in 0..SHAPE {
            let p = small.get_pixel(x, y);
            if p[3] < 200 {
                transparent_px += 1;
            }
            if x == 0 || y == 0 || x == SHAPE - 1 || y == SHAPE - 1 {
                border_sum += luma(p);
                border_n += 1;
            }
        }
    }
    let transparent = (transparent_px as f64) > (SHAPE * SHAPE) as f64 * 0.05;
    let border_luma = border_sum / border_n.max(1) as f64;
    let background = if transparent {
        "transparent"
    } else if border_luma < 0.5 {
        "dark"
    } else {
        "light"
    };

    let mut x0 = SHAPE;
    let mut y0 = SHAPE;
    let mut x1: i32 = -1;
    let mut y1: i32 = -1;
    for y in 0..SHAPE {
        for x in 0..SHAPE {
            let p = small.get_pixel(x, y);
            let is_content = if transparent {
                p[3] > 40
            } else {
                (luma(p) - border_luma).abs() > 0.25
            };
            if !is_content {
                continue;
            }
            if x < x0 {
                x0 = x;
            }
            if y < y0 {
                y0 = y;
            }
            if x as i32 > x1 {
                x1 = x as i32;
            }
            if y as i32 > y1 {
                y1 = y as i32;
            }
        }
    }
    if x1 < 0 {
        return (background.to_string(), Crop { x: 0.0, y: 0.0, w: 1.0, h: 1.0 });
    }
    let x0 = x0.saturating_sub(1);
    let y0 = y0.saturating_sub(1);
    let x1 = ((x1 as u32) + 1).min(SHAPE - 1);
    let y1 = ((y1 as u32) + 1).min(SHAPE - 1);
    let s = SHAPE as f64;
    (
        background.to_string(),
        Crop {
            x: x0 as f64 / s,
            y: y0 as f64 / s,
            w: (x1 - x0 + 1) as f64 / s,
            h: (y1 - y0 + 1) as f64 / s,
        },
    )
}

fn grid_and_quality(img: &DynamicImage) -> (Vec<f64>, PhotoQuality) {
    let (w, h) = img.dimensions();
    let qw = if w >= h {
        Q
    } else {
        (((Q as f64) * (w as f64) / (h.max(1) as f64)).round() as u32).max(8)
    };
    let qh = if h > w {
        Q
    } else {
        (((Q as f64) * (h as f64) / (w.max(1) as f64)).round() as u32).max(8)
    };
    let small = browser_shrink(img, qw, qh, false);
    let qw_u = qw as usize;
    let qh_u = qh as usize;
    let mut g = vec![0.0f32; qw_u * qh_u];
    let mut blown = 0usize;
    let mut crushed = 0usize;
    let mut total = 0.0f64;
    for y in 0..qh_u {
        for x in 0..qw_u {
            let p = small.get_pixel(x as u32, y as u32);
            let v = ((0.299 * p[0] as f64 + 0.587 * p[1] as f64 + 0.114 * p[2] as f64) / 255.0) as f32;
            g[y * qw_u + x] = v;
            total += v as f64;
            if v > 0.97 {
                blown += 1;
            }
            if v < 0.03 {
                crushed += 1;
            }
        }
    }

    let mut sum = 0.0f64;
    let mut sum2 = 0.0f64;
    let mut n = 0usize;
    for y in 1..qh_u.saturating_sub(1) {
        for x in 1..qw_u.saturating_sub(1) {
            let i = y * qw_u + x;
            let lap = (g[i - 1] + g[i + 1] + g[i - qw_u] + g[i + qw_u] - 4.0 * g[i]) as f64;
            sum += lap;
            sum2 += lap * lap;
            n += 1;
        }
    }
    let sharpness = if n > 0 {
        let mean = sum / n as f64;
        sum2 / n as f64 - mean * mean
    } else {
        0.0
    };

    let mut grid = Vec::with_capacity(GRID_W * GRID_H);
    for gy in 0..GRID_H {
        for gx in 0..GRID_W {
            let x0 = (gx * qw_u) / GRID_W;
            let x1 = ((gx + 1) * qw_u) / GRID_W;
            let y0 = (gy * qh_u) / GRID_H;
            let y1 = ((gy + 1) * qh_u) / GRID_H;
            let mut s = 0.0f64;
            let mut k = 0usize;
            for y in y0..y1.max(y0 + 1).min(qh_u) {
                for x in x0..x1.max(x0 + 1).min(qw_u) {
                    s += g[y * qw_u + x] as f64;
                    k += 1;
                }
            }
            let avg = if k > 0 { s / k as f64 } else { 0.0 };
            grid.push((avg * 100.0).round() / 100.0);
        }
    }

    let r3 = |v: f64| (v * 1000.0).round() / 1000.0;
    let mut sorted = g.clone();
    sorted.sort_by(|a, b| a.total_cmp(b));
    let pct = |p: f64| -> f64 {
        let idx = ((p * sorted.len() as f64).floor() as usize).min(sorted.len().saturating_sub(1));
        sorted[idx] as f64
    };
    let len_f = g.len().max(1) as f64;
    (
        grid,
        PhotoQuality {
            sharpness: (sharpness * 1e6).round() / 1e6,
            blown: r3(blown as f64 / len_f),
            crushed: r3(crushed as f64 / len_f),
            mean: r3(total / len_f),
            levels: [r3(pct(0.02)), r3(pct(0.98))],
        },
    )
}

pub fn analyze_image(img: &DynamicImage) -> PhotoAnalysis {
    let small = browser_shrink(img, SAMPLE, SAMPLE, false);
    let mut rr = 0.0f64;
    let mut gg = 0.0f64;
    let mut bb = 0.0f64;
    let mut thirds = [0.0f64; 3];
    let mut counts = [0usize; 3];
    // (hue bucket, count, r, g, b)
    let mut buckets: Vec<(usize, usize, f64, f64, f64)> = (0..12).map(|k| (k, 0, 0.0, 0.0, 0.0)).collect();

    let x_min = (SAMPLE as f64 * 0.15).ceil() as u32;
    let x_max = (SAMPLE as f64 * 0.85).ceil() as u32;
    for y in 0..SAMPLE {
        for x in 0..SAMPLE {
            let p = small.get_pixel(x, y);
            let (r, g, b) = (p[0] as f64, p[1] as f64, p[2] as f64);
            rr += r;
            gg += g;
            bb += b;
            if x >= x_min && x < x_max {
                let t = (((y as f64 / SAMPLE as f64) * 3.0).floor() as usize).min(2);
                thirds[t] += (0.299 * r + 0.587 * g + 0.114 * b) / 255.0;
                counts[t] += 1;
            }
            let (h, s, l) = rgb_to_hsl(r, g, b);
            if s > 0.25 && l > 0.15 && l < 0.85 {
                let k = ((h / 30.0).floor() as usize) % 12;
                buckets[k].1 += 1;
                buckets[k].2 += r;
                buckets[k].3 += g;
                buckets[k].4 += b;
            }
        }
    }

    let n = (SAMPLE * SAMPLE) as f64;
    // Most pixels first; tied counts in hue order, as in TS (model/palette.ts).
    let ranked = rank_buckets(&buckets, n * 0.01, 5);
    let palette_counts = ranked.iter().map(|b| b.1).collect();
    let palette = ranked
        .into_iter()
        .map(|(_, cnt, r, g, b)| {
            let cnt_f = cnt as f64;
            let (h, s, l) = rgb_to_hsl(r / cnt_f, g / cnt_f, b / cnt_f);
            let (nr, ng, nb) = hsl_to_rgb(h, s.max(0.45), l.clamp(0.4, 0.6));
            rgb_to_hex(nr, ng, nb)
        })
        .collect();

    let (background, content) = shape_of(img);
    let (grid, quality) = grid_and_quality(img);
    let (hash, hash_mask) = dhash_from_9x8(img);

    PhotoAnalysis {
        avg: rgb_to_hex(rr / n, gg / n, bb / n),
        palette,
        palette_counts,
        luma_top: thirds[0] / counts[0].max(1) as f64,
        luma_mid: thirds[1] / counts[1].max(1) as f64,
        luma_bottom: thirds[2] / counts[2].max(1) as f64,
        background,
        content,
        grid,
        quality,
        hash,
        hash_mask,
    }
}

// --- Decode, resize, encode, mirrors -------------------------------------------------------

fn encode_image(img: &DynamicImage, keep_png: bool, jpeg_quality: u8) -> Result<(Vec<u8>, String), String> {
    let mut out = Vec::new();
    if keep_png {
        let rgba = img.to_rgba8();
        let enc = PngEncoder::new(&mut out);
        enc.write_image(rgba.as_raw(), rgba.width(), rgba.height(), image::ExtendedColorType::Rgba8)
            .map_err(|e| e.to_string())?;
        Ok((out, "image/png".to_string()))
    } else {
        let rgb = img.to_rgb8();
        let mut enc = JpegEncoder::new_with_quality(&mut out, jpeg_quality);
        enc.encode(rgb.as_raw(), rgb.width(), rgb.height(), image::ExtendedColorType::Rgb8)
            .map_err(|e| e.to_string())?;
        Ok((out, "image/jpeg".to_string()))
    }
}

fn decode_with_orientation(bytes: &[u8]) -> Result<(DynamicImage, bool), String> {
    let reader = ImageReader::new(Cursor::new(bytes))
        .with_guessed_format()
        .map_err(|e| e.to_string())?;
    let mut decoder = reader.into_decoder().map_err(|e| e.to_string())?;
    let orient = decoder.orientation().unwrap_or(image::metadata::Orientation::NoTransforms);
    let mut img = DynamicImage::from_decoder(decoder).map_err(|e| e.to_string())?;
    let rotated = orient != image::metadata::Orientation::NoTransforms;
    if rotated {
        img.apply_orientation(orient);
    }
    Ok((img, rotated))
}

fn mime_of_name(name: &str) -> &'static str {
    match name.rsplit('.').next().map(|e| e.to_ascii_lowercase()).as_deref() {
        Some("png") => "image/png",
        Some("webp") => "image/webp",
        Some("gif") => "image/gif",
        Some("svg") => "image/svg+xml",
        _ => "image/jpeg",
    }
}

/// Decodes, downscales to `MAX_SIDE` long side if needed, and analyzes an image.
pub fn process_photo_bytes(bytes: &[u8], orig_mime: &str) -> Result<(Vec<u8>, u32, u32, String, PhotoAnalysis), String> {
    let (img, rotated) = decode_with_orientation(bytes)?;
    let (w, h) = img.dimensions();
    let max_dim = w.max(h);
    let analysis = analyze_image(&img);

    if max_dim > MAX_SIDE || rotated {
        let scale = (MAX_SIDE as f64 / max_dim.max(1) as f64).min(1.0);
        let nw = ((w as f64 * scale).round() as u32).max(1);
        let nh = ((h as f64 * scale).round() as u32).max(1);
        let resized = if scale < 1.0 {
            img.resize_exact(nw, nh, FilterType::CatmullRom)
        } else {
            img
        };
        let keep_png = orig_mime == "image/png";
        let (encoded, mime) = encode_image(&resized, keep_png, 92)?;
        Ok((encoded, nw, nh, mime, analysis))
    } else {
        Ok((bytes.to_vec(), w, h, orig_mime.to_string(), analysis))
    }
}

/// Builds the 3x-tall `_mirrors` companion (flipped top + original middle + flipped bottom,
/// with reflections fading to 50% black away from the joins) and computes its analysis.
pub fn build_mirror_bytes(bytes: &[u8], orig_mime: &str) -> Result<(Vec<u8>, u32, u32, String, PhotoAnalysis), String> {
    let (img, _) = decode_with_orientation(bytes)?;
    let src = img.to_rgba8();
    let (w, h) = src.dimensions();
    let mut out = RgbaImage::new(w, h * 3);

    // Middle: original.
    for y in 0..h {
        for x in 0..w {
            out.put_pixel(x, h + y, *src.get_pixel(x, y));
        }
    }

    // Top reflection: flipped vertically, fading from 0% black at join (y = h - 1) to 50% at y = 0.
    // Bottom reflection: flipped vertically, fading from 0% black at join (y = 2h) to 50% at y = 3h - 1.
    let h_f = h.max(1) as f64;
    for y in 0..h {
        // Top copy row y corresponds to source row (h - 1 - y); distance from join is (h - y) / h.
        let top_alpha = 0.5 * ((h - y) as f64 / h_f);
        let top_keep = 1.0 - top_alpha;
        // Bottom copy row (2h + y) corresponds to source row (h - 1 - y); distance from join is y / h.
        let bot_alpha = 0.5 * (y as f64 / h_f);
        let bot_keep = 1.0 - bot_alpha;
        let src_y = h - 1 - y;
        for x in 0..w {
            let p = src.get_pixel(x, src_y);
            let tp = Rgba([
                (p[0] as f64 * top_keep).round() as u8,
                (p[1] as f64 * top_keep).round() as u8,
                (p[2] as f64 * top_keep).round() as u8,
                p[3],
            ]);
            let bp = Rgba([
                (p[0] as f64 * bot_keep).round() as u8,
                (p[1] as f64 * bot_keep).round() as u8,
                (p[2] as f64 * bot_keep).round() as u8,
                p[3],
            ]);
            out.put_pixel(x, y, tp);
            out.put_pixel(x, 2 * h + y, bp);
        }
    }

    let dyn_out = DynamicImage::ImageRgba8(out);
    let analysis = analyze_image(&dyn_out);
    let keep_png = orig_mime == "image/png";
    let (encoded, mime) = encode_image(&dyn_out, keep_png, 90)?;
    Ok((encoded, w, h * 3, mime, analysis))
}

// --- Tauri IPC commands --------------------------------------------------------------------

/// Decodes, downscales and analyzes a batch of images from the picked source folder in parallel.
/// Only indices into `ProjectState::relink_files` are accepted (never paths).
#[tauri::command]
pub async fn import_folder_photos(
    files: tauri::State<'_, ProjectState>,
    cache: tauri::State<'_, ImportCache>,
    indices: Vec<usize>,
) -> Result<Vec<ImportedFolderPhoto>, String> {
    let paths: Vec<(usize, PathBuf)> = indices
        .into_iter()
        .map(|i| files.relink_path(i).map(|p| (i, p)).ok_or_else(|| format!("unknown file index {i}")))
        .collect::<Result<_, _>>()?;

    let processed: Vec<Result<(usize, Vec<u8>, u32, u32, String, PhotoAnalysis), String>> = tauri::async_runtime::spawn_blocking(move || {
        paths
            .into_par_iter()
            .map(|(index, path)| {
                let bytes = std::fs::read(&path).map_err(|e| format!("{}: {e}", path.file_name().unwrap_or_default().to_string_lossy()))?;
                let name = path.file_name().and_then(|n| n.to_str()).unwrap_or("");
                let mime = mime_of_name(name);
                let (out_bytes, width, height, out_mime, analysis) = process_photo_bytes(&bytes, mime)?;
                Ok((index, out_bytes, width, height, out_mime, analysis))
            })
            .collect()
    })
    .await
    .map_err(|e| e.to_string())?;

    let mut results = Vec::with_capacity(processed.len());
    for item in processed {
        let (index, out_bytes, width, height, mime, analysis) = item?;
        let token = cache.put(out_bytes);
        results.push(ImportedFolderPhoto { index, token, width, height, mime, analysis });
    }
    Ok(results)
}

/// Pops the binary image bytes cached by `import_folder_photos` or `make_mirror_native`.
#[tauri::command]
pub fn take_imported_bytes(cache: tauri::State<'_, ImportCache>, token: u64) -> Result<tauri::ipc::Response, String> {
    let bytes = cache.take(token).ok_or("imported bytes already consumed or expired")?;
    Ok(tauri::ipc::Response::new(bytes))
}

/// Builds a 3x-tall `_mirrors` companion in Rust from raw image bytes + `x-mime` header.
#[tauri::command]
pub async fn make_mirror_native(
    cache: tauri::State<'_, ImportCache>,
    request: tauri::ipc::Request<'_>,
) -> Result<NativeMirrorResult, String> {
    let mime = request
        .headers()
        .get("x-mime")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("image/jpeg")
        .to_string();
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("expected raw image bytes".into());
    };
    let raw = bytes.clone();
    let (out_bytes, width, height, out_mime, analysis) =
        tauri::async_runtime::spawn_blocking(move || build_mirror_bytes(&raw, &mime))
            .await
            .map_err(|e| e.to_string())??;
    let token = cache.put(out_bytes);
    Ok(NativeMirrorResult { token, width, height, mime: out_mime, analysis })
}

#[cfg(test)]
mod tests {
    use super::*;

    // Same cases and numbers as src/model/__tests__/ties.test.ts (the TS rules must match these).
    #[test]
    fn tied_palette_buckets_in_hue_order() {
        let b = |k: usize, n: usize| (k, n, 0.0, 0.0, 0.0);
        let ks = |v: Vec<(usize, usize, f64, f64, f64)>| v.into_iter().map(|x| x.0).collect::<Vec<_>>();
        assert_eq!(ks(rank_buckets(&[b(7, 500), b(2, 490), b(4, 100)], 23.0, 5)), vec![2, 7, 4]);
        assert_eq!(ks(rank_buckets(&[b(7, 490), b(2, 500), b(4, 100)], 23.0, 5)), vec![2, 7, 4]);
        assert_eq!(ks(rank_buckets(&[b(7, 600), b(2, 400)], 23.0, 5)), vec![7, 2]);
        assert_eq!(ks(rank_buckets(&[b(1, 10), b(3, 300)], 23.0, 5)), vec![3]);
        assert_eq!(rank_buckets(&(0..7).map(|k| b(k, 100 + k * 50)).collect::<Vec<_>>(), 23.0, 5).len(), 5);
    }

    #[test]
    fn hash_mask_marks_bits_near_the_dead_zone() {
        // 9 × 8 grey images, as in ties.test.ts: a 3-level step everywhere = on the edge; 20 levels = reliable.
        let grey = |f: &dyn Fn(u32) -> u8| DynamicImage::ImageRgba8(RgbaImage::from_fn(9, 8, |x, _| { let v = f(x); Rgba([v, v, v, 255]) }));
        let (_, edge) = dhash_from_9x8(&grey(&|x| 100 - 3 * x as u8));
        assert_eq!(edge, "0000000000000000");
        let (hash, steep) = dhash_from_9x8(&grey(&|x| 200 - 20 * x as u8));
        assert_eq!(steep, "ffffffffffffffff");
        assert_eq!(hash, "ffffffffffffffff");
    }

    fn make_png(w: u32, h: u32, pixel: impl Fn(u32, u32) -> Rgba<u8>) -> Vec<u8> {
        let mut img = RgbaImage::new(w, h);
        for y in 0..h {
            for x in 0..w {
                img.put_pixel(x, y, pixel(x, y));
            }
        }
        let (bytes, _) = encode_image(&DynamicImage::ImageRgba8(img), true, 92).unwrap();
        bytes
    }

    #[test]
    fn downscales_large_photos_and_keeps_small_ones() {
        let small = make_png(400, 300, |_, _| Rgba([100, 120, 140, 255]));
        let (out_s, ws, hs, mime_s, _) = process_photo_bytes(&small, "image/png").unwrap();
        assert_eq!((ws, hs), (400, 300));
        assert_eq!(mime_s, "image/png");
        assert_eq!(out_s, small, "small images should keep original bytes untouched");

        let big = make_png(2800, 140, |x, y| Rgba([(x % 255) as u8, (y % 255) as u8, 80, 255]));
        let (_, wb, hb, mime_b, _) = process_photo_bytes(&big, "image/png").unwrap();
        assert_eq!((wb, hb), (2560, 128));
        assert_eq!(mime_b, "image/png");
    }

    #[test]
    fn analyzes_thirds_palette_transparent_content_and_grid() {
        // Top third bright white, middle/bottom dark red.
        let bytes = make_png(120, 120, |_, y| {
            if y < 40 {
                Rgba([240, 240, 240, 255])
            } else {
                Rgba([200, 40, 40, 255])
            }
        });
        let (_, _, _, _, a) = process_photo_bytes(&bytes, "image/png").unwrap();
        assert!(a.luma_top > 0.9, "top third should be bright: {}", a.luma_top);
        assert!(a.luma_bottom < 0.4, "bottom third should be darker: {}", a.luma_bottom);
        assert_eq!(a.grid.len(), GRID_W * GRID_H);
        assert_eq!(a.hash.len(), 16);
        assert!(!a.palette.is_empty(), "saturated red should appear in palette");

        // Transparent logo with a solid centred square.
        let logo = make_png(100, 100, |x, y| {
            if (25..75).contains(&x) && (25..75).contains(&y) {
                Rgba([255, 255, 255, 255])
            } else {
                Rgba([0, 0, 0, 0])
            }
        });
        let (_, _, _, _, la) = process_photo_bytes(&logo, "image/png").unwrap();
        assert_eq!(la.background, "transparent");
        assert!(la.content.x > 0.2 && la.content.x < 0.3);
        assert!(la.content.w > 0.45 && la.content.w < 0.56);
    }

    #[test]
    fn builds_3x_tall_mirror_with_faded_reflections() {
        let src = make_png(80, 60, |_, _| Rgba([200, 200, 200, 255]));
        let (mirror_bytes, mw, mh, mime, ma) = build_mirror_bytes(&src, "image/png").unwrap();
        assert_eq!((mw, mh), (80, 180));
        assert_eq!(mime, "image/png");
        assert!(ma.luma_mid > ma.luma_top, "top reflection fades darker than middle");
        assert!(ma.luma_mid > ma.luma_bottom, "bottom reflection fades darker than middle");

        let decoded = image::load_from_memory(&mirror_bytes).unwrap().to_rgba8();
        // Very top row is faded ~50% (200 * 0.5 = 100); middle is 200.
        assert!((decoded.get_pixel(40, 0)[0] as i32 - 100).abs() <= 2);
        assert_eq!(decoded.get_pixel(40, 90)[0], 200);
        // Bottom-most row is faded ~50%.
        assert!((decoded.get_pixel(40, 179)[0] as i32 - 101).abs() <= 3);
    }

    #[test]
    fn rgb_to_hsl_matches_typescript_bucket_edges() {
        // Exact TS rgbToHsl values (src/model/color.ts) for boundary pixels, including
        // RGB(200, 222, 201) from WhatsApp 11.55.20 where s is mathematically 1/4 = 0.25
        // but IEEE-754 `d / (2 - max - min)` yields 0.25000000000000006 (> 0.25 → bucket 4).
        let classify = |r: u8, g: u8, b: u8| -> Option<usize> {
            let (h, s, l) = rgb_to_hsl(r as f64, g as f64, b as f64);
            if s > 0.25 && l > 0.15 && l < 0.85 {
                Some(((h / 30.0).floor() as usize) % 12)
            } else {
                None
            }
        };
        assert_eq!(classify(200, 222, 201), Some(4));
        // Dark green right at l ≈ 0.15 and bright green near l ≈ 0.85.
        assert_eq!(classify(25, 52, 25), Some(4)); // l = 0.15098 > 0.15, s > 0.25
        assert_eq!(classify(24, 52, 24), None); // l = 0.14902 <= 0.15
        assert_eq!(classify(204, 230, 204), None); // l = 0.85098 >= 0.85
        // Hue edges at 120° (bucket 4), 150° (bucket 5), and red wraparound (bucket 11).
        assert_eq!(classify(60, 180, 60), Some(4)); // 120°
        assert_eq!(classify(60, 180, 120), Some(5)); // 150°
        assert_eq!(classify(180, 60, 90), Some(11)); // 345°
    }
}
