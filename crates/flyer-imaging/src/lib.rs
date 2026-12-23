//! Prototype for docs/plans/performance/rust-port-plan.md, phase 1: three pixel routines translated line by line from
//! TypeScript so their output can be compared bit for bit and timed. Not used by the app yet.
//!
//! - `grain`        ← src/model/effects/grit.ts
//! - `cutout_alpha` ← src/model/effects/cutout.ts (mask sampling + guided-filter refine)
//! - `patch_fill`   ← src/model/imaging/repair.ts
//!
//! JavaScript numbers are f64 and typed arrays round on store (Float32Array → f32, Uint8ClampedArray →
//! clamp + round half to even), so the same steps are kept here to give identical pixels.

/// The browser's own `drawImage` shrinking (Edge / Skia), for matching the TS photo analysis.
pub mod browser_resize;

/// Editor snapping (`src/model/snap.ts`), Rust UI stage U2.
pub mod snap;

/// RGBA pixels, row-major (like ImageData).
pub struct Pixels {
    pub data: Vec<u8>,
    pub width: usize,
    pub height: usize,
}

/// Grey mask (one channel).
pub struct Mask {
    pub data: Vec<u8>,
    pub width: usize,
    pub height: usize,
}

/// Fractions (0–1) of an image.
#[derive(Clone, Copy)]
pub struct Crop {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

// --- JavaScript number semantics -----------------------------------------------------------------

/// `Math.round`: nearest, ties towards +∞.
#[inline]
pub fn js_round(x: f64) -> f64 {
    let f = x.floor();
    if x - f >= 0.5 { f + 1.0 } else { f }
}

/// Storing into a Uint8ClampedArray: clamp to 0–255, round half to even.
#[inline]
pub fn to_u8_clamped(x: f64) -> u8 {
    if !(x > 0.0) {
        return 0;
    }
    if x >= 255.0 {
        return 255;
    }
    let f = x.floor();
    let d = x - f;
    let r = if d > 0.5 { f + 1.0 } else if d < 0.5 { f } else if f % 2.0 == 0.0 { f } else { f + 1.0 };
    r as u8
}

/// `x | 0` on a JavaScript number (ToInt32).
#[inline]
fn to_i32(x: f64) -> i32 {
    (x.trunc() as i128) as i32
}

// --- Grain (grit.ts) -----------------------------------------------------------------------------

/// Small deterministic hash → 0..1 (`hash01` in grit.ts).
#[inline]
pub fn hash01(x: f64, y: f64, seed: f64) -> f64 {
    let h = to_i32(x * 374761393.0 + y * 668265263.0 + seed * 2147483647.0) as u32;
    let mut h = (h ^ (h >> 13)).wrapping_mul(1274126177);
    h ^= h >> 16;
    h as f64 / 4294967295.0
}

/// Film-like grain: luminance noise in cells of `cell_px`, a little stronger in the shadows.
pub fn grain(px: &mut Pixels, cell_px: f64, strength: f64, seed: u32) {
    let (w, h) = (px.width, px.height);
    let cell = cell_px.max(1.0);
    let seed = seed as f64;
    let d = &mut px.data;
    for y in 0..h {
        let cy = (y as f64 / cell).floor();
        for x in 0..w {
            let i = (y * w + x) * 4;
            let n = hash01((x as f64 / cell).floor(), cy, seed) * 2.0 - 1.0;
            let l = (0.299 * d[i] as f64 + 0.587 * d[i + 1] as f64 + 0.114 * d[i + 2] as f64) / 255.0;
            let amp = strength * 255.0 * (1.15 - 0.3 * l);
            for c in 0..3 {
                d[i + c] = js_round(d[i + c] as f64 + n * amp).clamp(0.0, 255.0) as u8;
            }
        }
    }
}

/// Smooth value noise, 0–1, with cells of `cell` px (`valueNoise` in grit.ts).
#[inline]
fn value_noise(x: f64, y: f64, cell: f64, seed: f64) -> f64 {
    let gx = x / cell;
    let gy = y / cell;
    let x0 = gx.floor();
    let y0 = gy.floor();
    let fx = gx - x0;
    let fy = gy - y0;
    let sx = fx * fx * (3.0 - 2.0 * fx);
    let sy = fy * fy * (3.0 - 2.0 * fy);
    let a = hash01(x0, y0, seed);
    let b = hash01(x0 + 1.0, y0, seed);
    let c = hash01(x0, y0 + 1.0, seed);
    let d = hash01(x0 + 1.0, y0 + 1.0, seed);
    a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy
}

/// Paper: low-frequency mottling and faint fibres, multiplied in (5–8%) (`paper` in grit.ts).
pub fn paper(px: &mut Pixels, seed: u32) {
    let (w, h) = (px.width, px.height);
    let wf = w as f64;
    let s0 = seed as f64;
    let s1 = (seed as f64) + 1.0;
    let s2 = (seed as f64) + 2.0;
    let cell_a = wf * 0.08;
    let cell_b = wf * 0.02;
    let fibre_y = wf * 0.01;
    let d = &mut px.data;
    for y in 0..h {
        let yf = y as f64;
        let fy_cell = (yf / fibre_y).floor();
        for x in 0..w {
            let xf = x as f64;
            let i = (y * w + x) * 4;
            let m = 0.94 + 0.06 * (0.6 * value_noise(xf, yf, cell_a, s0) + 0.4 * value_noise(xf, yf, cell_b, s1));
            let fibre = if hash01((xf / 3.0).floor(), fy_cell, s2) > 0.985 { 0.96 } else { 1.0 };
            let mf = m * fibre;
            let warm = (1.0 - m) * 20.0;
            d[i] = to_u8_clamped(js_round(d[i] as f64 * mf + 2.0 * warm));
            d[i + 1] = to_u8_clamped(js_round(d[i + 1] as f64 * mf + 2.0 * warm));
            d[i + 2] = to_u8_clamped(js_round(d[i + 2] as f64 * mf - 2.0 * warm));
        }
    }
}

/// Folds: one horizontal and one vertical crease (thin highlight + soft shadow) (`folds` in grit.ts).
pub fn folds(px: &mut Pixels, seed: u32) {
    let (w, h) = (px.width, px.height);
    let s = seed as f64;
    let fy = h as f64 * (0.45 + hash01(7.0, 1.0, s) * 0.1);
    let fx = w as f64 * (0.45 + hash01(8.0, 1.0, s) * 0.1);
    let cw = w as f64 * 0.012;
    let crease = |dist: f64| -> f64 {
        let a = dist.abs();
        if a < 1.5 {
            1.18
        } else if dist > 0.0 {
            1.0 - 0.2 * (-a / cw).exp()
        } else {
            1.0 + 0.07 * (-a / cw).exp()
        }
    };
    let cx: Vec<f64> = (0..w).map(|x| crease(x as f64 - fx)).collect();
    let d = &mut px.data;
    for y in 0..h {
        let cy = crease(y as f64 - fy);
        for x in 0..w {
            let i = (y * w + x) * 4;
            let f = cy * cx[x];
            for c in 0..3 {
                d[i + c] = js_round(d[i + c] as f64 * f).clamp(0.0, 255.0) as u8;
            }
        }
    }
}

// --- Cut-out (cutout.ts) -------------------------------------------------------------------------

/// Box mean of `src` with radius r, via an integral image (f64 sums, f32 output, as in TS).
fn box_mean(src: &[f32], w: usize, h: usize, r: usize) -> Vec<f32> {
    let sw = w + 1;
    let mut s = vec![0f64; sw * (h + 1)];
    for y in 0..h {
        let mut row = 0f64;
        for x in 0..w {
            row += src[y * w + x] as f64;
            s[(y + 1) * sw + x + 1] = s[y * sw + x + 1] + row;
        }
    }
    let mut out = vec![0f32; w * h];
    for y in 0..h {
        let y0 = y.saturating_sub(r);
        let y1 = (y + r + 1).min(h);
        for x in 0..w {
            let x0 = x.saturating_sub(r);
            let x1 = (x + r + 1).min(w);
            let v = s[y1 * sw + x1] - s[y0 * sw + x1] - s[y1 * sw + x0] + s[y0 * sw + x0];
            out[y * w + x] = (v / (((x1 - x0) * (y1 - y0)) as f64)) as f32;
        }
    }
    out
}

/// Guided filter of `p` with guide `i` (He et al. 2010).
pub fn guided_filter(i: &[f32], p: &[f32], w: usize, h: usize, r: usize, eps: f64) -> Vec<f32> {
    let n = w * h;
    let ip: Vec<f32> = (0..n).map(|k| (i[k] as f64 * p[k] as f64) as f32).collect();
    let ii: Vec<f32> = (0..n).map(|k| (i[k] as f64 * i[k] as f64) as f32).collect();
    let m_i = box_mean(i, w, h, r);
    let m_p = box_mean(p, w, h, r);
    let m_ip = box_mean(&ip, w, h, r);
    let m_ii = box_mean(&ii, w, h, r);
    let mut a = vec![0f32; n];
    let mut b = vec![0f32; n];
    for k in 0..n {
        let (mi, mp) = (m_i[k] as f64, m_p[k] as f64);
        let v = m_ii[k] as f64 - mi * mi;
        a[k] = ((m_ip[k] as f64 - mi * mp) / (v + eps)) as f32;
        b[k] = (mp - a[k] as f64 * mi) as f32;
    }
    let ma = box_mean(&a, w, h, r);
    let mb = box_mean(&b, w, h, r);
    (0..n).map(|k| (ma[k] as f64 * i[k] as f64 + mb[k] as f64) as f32).collect()
}

/// The mask sampled bilinearly through `crop` at the frame's size (0–1).
pub fn mask_in_frame(w: usize, h: usize, m: &Mask, crop: Crop) -> Vec<f32> {
    let (mw, mh) = (m.width as i64, m.height as i64);
    let at = |x: i64, y: i64| m.data[(y.clamp(0, mh - 1) * mw + x.clamp(0, mw - 1)) as usize] as f64;
    let mut out = vec![0f32; w * h];
    for y in 0..h {
        let v = (crop.y + ((y as f64 + 0.5) / h as f64) * crop.h) * mh as f64 - 0.5;
        let y0 = v.floor();
        let fy = v - y0;
        let y0 = y0 as i64;
        for x in 0..w {
            let u = (crop.x + ((x as f64 + 0.5) / w as f64) * crop.w) * mw as f64 - 0.5;
            let x0 = u.floor();
            let fx = u - x0;
            let x0 = x0 as i64;
            let val = ((at(x0, y0) * (1.0 - fx) + at(x0 + 1, y0) * fx) * (1.0 - fy) + (at(x0, y0 + 1) * (1.0 - fx) + at(x0 + 1, y0 + 1) * fx) * fy) / 255.0;
            out[y * w + x] = val as f32;
        }
    }
    out
}

/// Multiplies the frame's alpha by the mask (through `crop`), refined to the photo's edges.
pub fn cutout_alpha(frame: &mut Pixels, m: &Mask, crop: Crop, refine: bool, lo: f64, hi: f64) {
    let (w, h) = (frame.width, frame.height);
    let mut a = mask_in_frame(w, h, m, crop);
    if refine && w > 8 && h > 8 {
        let d = &frame.data;
        let guide: Vec<f32> = (0..w * h).map(|k| ((0.299 * d[k * 4] as f64 + 0.587 * d[k * 4 + 1] as f64 + 0.114 * d[k * 4 + 2] as f64) / 255.0) as f32).collect();
        let r = js_round((w as f64 / (m.width as f64 * crop.w)) * 2.5).max(2.0) as usize;
        a = guided_filter(&guide, &a, w, h, r, 0.004);
    }
    for k in 0..w * h {
        let t = ((a[k] as f64 - lo) / (hi - lo)).max(0.0).min(1.0);
        let i = k * 4 + 3;
        frame.data[i] = to_u8_clamped(frame.data[i] as f64 * t * t * (3.0 - 2.0 * t));
    }
}

// --- Patch fill (repair.ts) ----------------------------------------------------------------------

/// 1 inside the boxes.
pub fn region_mask(w: usize, h: usize, boxes: &[Crop]) -> Vec<u8> {
    let mut mask = vec![0u8; w * h];
    for b in boxes {
        let x0 = ((b.x * w as f64).floor().max(0.0) as usize).min(w);
        let x1 = (((b.x + b.w) * w as f64).ceil().max(0.0) as usize).min(w);
        let y0 = ((b.y * h as f64).floor().max(0.0) as usize).min(h);
        let y1 = (((b.y + b.h) * h as f64).ceil().max(0.0) as usize).min(h);
        for y in y0..y1 {
            mask[y * w + x0..y * w + x1].fill(1);
        }
    }
    mask
}

/// Exemplar fill: the most-surrounded hole pixel first (ties: reading order), copied from the
/// best-matching clean 7 × 7 patch nearby (every 3rd position). Same order, ties and result as the TS
/// `patchFill` (model/imaging/repair.ts); faster since 2026-12-13 the same way: per-count min-heaps for
/// the next pixel, a summed-area table for candidates touching the hole, early exit once a candidate
/// can't beat the best (rust-ab-plan.md, Track 5).
pub fn patch_fill(p: &mut Pixels, boxes: &[Crop]) -> Result<(), &'static str> {
    use std::cmp::Reverse;
    use std::collections::BinaryHeap;
    let (w, h) = (p.width, p.height);
    let mut mask = region_mask(w, h, boxes);
    let radius: i64 = 3;
    let mut remaining: usize = mask.iter().map(|&v| v as usize).sum();
    if remaining as f64 > (w * h) as f64 * 0.3 {
        return Err("Select a smaller repair region (under 30% of the image).");
    }
    // Summed-area table of the original hole.
    let sw = w + 1;
    let mut s = vec![0i32; sw * (h + 1)];
    for y in 0..h {
        let mut row = 0i32;
        for x in 0..w {
            row += mask[y * w + x] as i32;
            s[(y + 1) * sw + x + 1] = s[y * sw + x + 1] + row;
        }
    }
    let hole_in = |x0: usize, y0: usize, x1: usize, y1: usize| s[y1 * sw + x1] - s[y0 * sw + x1] - s[y1 * sw + x0] + s[y0 * sw + x0];
    let known = |mask: &[u8], i: usize| -> u8 {
        let (x, y) = (i % w, i / w);
        (x > 0 && mask[i - 1] == 0) as u8 + (y > 0 && mask[i - w] == 0) as u8 + (x + 1 < w && mask[i + 1] == 0) as u8 + (y + 1 < h && mask[i + w] == 0) as u8
    };
    let mut count = vec![0u8; w * h];
    let mut heaps: Vec<BinaryHeap<Reverse<usize>>> = (0..5).map(|_| BinaryHeap::new()).collect();
    for i in 0..w * h {
        if mask[i] != 0 {
            count[i] = known(&mask, i);
            heaps[count[i] as usize].push(Reverse(i));
        }
    }
    let (wi, hi) = (w as i64, h as i64);
    let reach = js_round(w.max(h) as f64 * 0.2).min(120.0).max(40.0) as i64;
    let mut offsets: Vec<(i64, i64)> = Vec::with_capacity(49);
    // The previous target and its best source (the hint for the next target), as in TS.
    let mut prev: Option<(i64, i64, i64, i64)> = None;
    while remaining > 0 {
        let mut t: Option<usize> = None;
        for c in (1..=4).rev() {
            while let Some(&Reverse(top)) = heaps[c].peek() {
                if mask[top] == 0 || count[top] as usize != c {
                    heaps[c].pop();
                } else {
                    break;
                }
            }
            if let Some(&Reverse(top)) = heaps[c].peek() {
                t = Some(top);
                break;
            }
        }
        let Some(t) = t else { return Err("The mask needs some unselected surrounding texture.") };
        let (tx, ty) = ((t % w) as i64, (t / w) as i64);
        offsets.clear();
        for oy in -radius..=radius {
            for ox in -radius..=radius {
                let (dx, dy) = (tx + ox, ty + oy);
                if dx < 0 || dy < 0 || dx >= wi || dy >= hi || mask[(dy * wi + dx) as usize] != 0 {
                    continue;
                }
                offsets.push((ox, oy));
            }
        }
        let (mut bx, mut by, mut best) = (-1i64, -1i64, f64::INFINITY);
        let score = |data: &[u8], offsets: &[(i64, i64)], x: i64, y: i64, bound: f64| -> f64 {
            let mut error = 0f64;
            for &(ox, oy) in offsets {
                if error >= bound {
                    break;
                }
                let a = (((ty + oy) * wi + tx + ox) * 4) as usize;
                let b = (((y + oy) * wi + x + ox) * 4) as usize;
                for c in 0..3 {
                    let e = data[a + c] as f64 - data[b + c] as f64;
                    error += e * e;
                }
            }
            error
        };
        if !offsets.is_empty() {
            let (gx0, gx1) = (radius.max(tx - reach), (wi - radius).min(tx + reach));
            let (gy0, gy1) = (radius.max(ty - reach), (hi - radius).min(ty + reach));
            let clean = |x: i64, y: i64| hole_in((x - radius) as usize, (y - radius) as usize, (x + radius + 1) as usize, (y + radius + 1) as usize) == 0;
            // Bound from the hint: one above its (integer) error, so the result and its ties don't change.
            if let Some((ptx, pty, pbx, pby)) = prev {
                let hx = gx0 + 3 * ((pbx + (tx - ptx) - gx0) as f64 / 3.0).round() as i64;
                let hy = gy0 + 3 * ((pby + (ty - pty) - gy0) as f64 / 3.0).round() as i64;
                if hx >= gx0 && hx < gx1 && hy >= gy0 && hy < gy1 && clean(hx, hy) {
                    best = score(&p.data, &offsets, hx, hy, f64::INFINITY) + 1.0;
                }
            }
            let mut y = gy0;
            while y < gy1 {
                let mut x = gx0;
                while x < gx1 {
                    if clean(x, y) {
                        let error = score(&p.data, &offsets, x, y, best);
                        if error < best {
                            best = error;
                            bx = x;
                            by = y;
                        }
                    }
                    x += 3;
                }
                y += 3;
            }
        }
        if bx < 0 {
            return Err("No clean nearby patch found. Reduce the selection or use a duplicate.");
        }
        prev = Some((tx, ty, bx, by));
        for oy in -radius..=radius {
            for ox in -radius..=radius {
                let (x, y) = (tx + ox, ty + oy);
                if x < 0 || y < 0 || x >= wi || y >= hi || mask[(y * wi + x) as usize] == 0 {
                    continue;
                }
                let i = (y * wi + x) as usize;
                let j = (((by + oy) * wi + bx + ox) * 4) as usize;
                p.data.copy_within(j..j + 4, i * 4);
                mask[i] = 0;
                remaining -= 1;
            }
        }
        for oy in -radius - 1..=radius + 1 {
            for ox in -radius - 1..=radius + 1 {
                let (x, y) = (tx + ox, ty + oy);
                if x < 0 || y < 0 || x >= wi || y >= hi {
                    continue;
                }
                let i = (y * wi + x) as usize;
                if mask[i] == 0 {
                    continue;
                }
                let c = known(&mask, i);
                if c != count[i] {
                    count[i] = c;
                    heaps[c as usize].push(Reverse(i));
                }
            }
        }
    }
    Ok(())
}

// --- Zero-dependency C-ABI exports for WebAssembly (wasm32-unknown-unknown) ---------------------

#[no_mangle]
pub extern "C" fn wasm_alloc(len: usize) -> *mut u8 {
    let mut buf = Vec::<u8>::with_capacity(len);
    let ptr = buf.as_mut_ptr();
    std::mem::forget(buf);
    ptr
}

#[no_mangle]
pub unsafe extern "C" fn wasm_free(ptr: *mut u8, len: usize) {
    if !ptr.is_null() && len > 0 {
        drop(Vec::from_raw_parts(ptr, 0, len));
    }
}

#[no_mangle]
pub extern "C" fn wasm_alloc_f64(len: usize) -> *mut f64 {
    let mut buf = Vec::<f64>::with_capacity(len);
    let ptr = buf.as_mut_ptr();
    std::mem::forget(buf);
    ptr
}

#[no_mangle]
pub unsafe extern "C" fn wasm_free_f64(ptr: *mut f64, len: usize) {
    if !ptr.is_null() && len > 0 {
        drop(Vec::from_raw_parts(ptr, 0, len));
    }
}

#[no_mangle]
pub unsafe extern "C" fn wasm_grain(ptr: *mut u8, w: usize, h: usize, cell_px: f64, strength: f64, seed: u32) {
    let len = w * h * 4;
    let data = Vec::from_raw_parts(ptr, len, len);
    let mut px = Pixels { data, width: w, height: h };
    grain(&mut px, cell_px, strength, seed);
    std::mem::forget(px.data);
}

#[no_mangle]
pub unsafe extern "C" fn wasm_paper(ptr: *mut u8, w: usize, h: usize, seed: u32) {
    let len = w * h * 4;
    let data = Vec::from_raw_parts(ptr, len, len);
    let mut px = Pixels { data, width: w, height: h };
    paper(&mut px, seed);
    std::mem::forget(px.data);
}

#[no_mangle]
pub unsafe extern "C" fn wasm_folds(ptr: *mut u8, w: usize, h: usize, seed: u32) {
    let len = w * h * 4;
    let data = Vec::from_raw_parts(ptr, len, len);
    let mut px = Pixels { data, width: w, height: h };
    folds(&mut px, seed);
    std::mem::forget(px.data);
}

#[no_mangle]
pub unsafe extern "C" fn wasm_cutout_alpha(
    frame_ptr: *mut u8,
    w: usize,
    h: usize,
    mask_ptr: *const u8,
    mw: usize,
    mh: usize,
    cx: f64,
    cy: f64,
    cw: f64,
    ch: f64,
    refine: u32,
    lo: f64,
    hi: f64,
) {
    let flen = w * h * 4;
    let mlen = mw * mh;
    let fdata = Vec::from_raw_parts(frame_ptr, flen, flen);
    let mdata = std::slice::from_raw_parts(mask_ptr, mlen).to_vec();
    let mut frame = Pixels { data: fdata, width: w, height: h };
    let mask = Mask { data: mdata, width: mw, height: mh };
    cutout_alpha(&mut frame, &mask, Crop { x: cx, y: cy, w: cw, h: ch }, refine != 0, lo, hi);
    std::mem::forget(frame.data);
}

/// Returns 0 on success, 1 = mask > 30%, 2 = no surrounding texture, 3 = no nearby patch.
#[no_mangle]
pub unsafe extern "C" fn wasm_patch_fill(ptr: *mut u8, w: usize, h: usize, boxes_ptr: *const f64, box_count: usize) -> i32 {
    let len = w * h * 4;
    let data = Vec::from_raw_parts(ptr, len, len);
    let raw = std::slice::from_raw_parts(boxes_ptr, box_count * 4);
    let boxes: Vec<Crop> = (0..box_count)
        .map(|i| Crop { x: raw[i * 4], y: raw[i * 4 + 1], w: raw[i * 4 + 2], h: raw[i * 4 + 3] })
        .collect();
    let mut px = Pixels { data, width: w, height: h };
    let code = match patch_fill(&mut px, &boxes) {
        Ok(()) => 0,
        Err(e) if e.contains("30%") => 1,
        Err(e) if e.contains("surrounding") => 2,
        Err(_) => 3,
    };
    std::mem::forget(px.data);
    code
}

// --- Clean-up & keying kernels (src/model/imaging/clean.ts & repair.ts) ----------------------------

/// sRGB (0–255) → CIE Lab (D65), matching `toLab` in `src/model/imaging/clean.ts`.
#[inline]
fn to_lab(r: u8, g: u8, b: u8, lin_lut: &[f64; 256]) -> (f64, f64, f64) {
    let rr = lin_lut[r as usize];
    let gg = lin_lut[g as usize];
    let bb = lin_lut[b as usize];
    let f = |t: f64| if t > 216.0 / 24389.0 { t.cbrt() } else { (24389.0 / 27.0 * t + 16.0) / 116.0 };
    let x = f((0.4124 * rr + 0.3576 * gg + 0.1805 * bb) / 0.95047);
    let y = f(0.2126 * rr + 0.7152 * gg + 0.0722 * bb);
    let z = f((0.0193 * rr + 0.1192 * gg + 0.9505 * bb) / 1.08883);
    (116.0 * y - 16.0, 500.0 * (x - y), 200.0 * (y - z))
}

fn srgb_lin_lut() -> [f64; 256] {
    let mut lut = [0.0f64; 256];
    for i in 0..256 {
        let v = i as f64 / 255.0;
        lut[i] = if v <= 0.04045 { v / 12.92 } else { ((v + 0.055) / 1.055).powf(2.4) };
    }
    lut
}

/// Undoes Instagram's 70% hover darkening in place (`undarken` in `clean.ts`).
pub fn undarken(px: &mut Pixels, keep: Option<Crop>) {
    let w = px.width;
    let h = px.height;
    const HOVER_DIM: f64 = 0.7;
    let (kx0, ky0, kx1, ky1) = match keep {
        Some(k) => (k.x * w as f64, k.y * h as f64, (k.x + k.w) * w as f64, (k.y + k.h) * h as f64),
        None => (0.0, 0.0, -1.0, -1.0),
    };
    let has_keep = keep.is_some();
    for y in 0..h {
        let yf = y as f64;
        for x in 0..w {
            let xf = x as f64;
            if has_keep && xf >= kx0 && xf < kx1 && yf >= ky0 && yf < ky1 {
                continue;
            }
            let i = (y * w + x) * 4;
            for c in 0..3 {
                px.data[i + c] = js_round(px.data[i + c] as f64 / HOVER_DIM).min(255.0) as u8;
            }
        }
    }
}

/// Colour key against a flat background in place (`keyFlatBackground` in `clean.ts`).
/// Returns the trimmed content box (fractions) plus 2% padding.
pub fn key_flat_background(px: &mut Pixels, bg: [u8; 3], inner: f64) -> Crop {
    let w = px.width;
    let h = px.height;
    let lin = srgb_lin_lut();
    let bgl = to_lab(bg[0], bg[1], bg[2], &lin);
    let mut dist = vec![0.0f32; w * h];
    for k in 0..(w * h) {
        let i = k * 4;
        let l = to_lab(px.data[i], px.data[i + 1], px.data[i + 2], &lin);
        let dl = l.0 - bgl.0;
        let da = l.1 - bgl.1;
        let db = l.2 - bgl.2;
        dist[k] = (dl * dl + da * da + db * db).sqrt() as f32;
    }
    let inner32 = inner as f32;
    let is_bg = |x: isize, y: isize| -> bool {
        x < 0 || y < 0 || x >= w as isize || y >= h as isize || dist[y as usize * w + x as usize] < inner32
    };
    let mut x0 = w;
    let mut y0 = h;
    let mut x1: isize = -1;
    let mut y1: isize = -1;
    let bg_f = [bg[0] as f64, bg[1] as f64, bg[2] as f64];
    for y in 0..h {
        for x in 0..w {
            let k = y * w + x;
            let i = k * 4;
            let dk = dist[k] as f64;
            if dk < inner {
                px.data[i + 3] = 0;
                continue;
            }
            let mut alpha = 1.0f64;
            let xi = x as isize;
            let yi = y as isize;
            if is_bg(xi - 1, yi) || is_bg(xi + 1, yi) || is_bg(xi, yi - 1) || is_bg(xi, yi + 1) {
                let mut fg = dist[k];
                let y_lo = y.saturating_sub(2);
                let y_hi = (y + 2).min(h - 1);
                let x_lo = x.saturating_sub(2);
                let x_hi = (x + 2).min(w - 1);
                for yy in y_lo..=y_hi {
                    let row = yy * w;
                    for xx in x_lo..=x_hi {
                        let d = dist[row + xx];
                        if d > fg {
                            fg = d;
                        }
                    }
                }
                alpha = ((dk - inner * 0.5) / (fg as f64 - inner * 0.5)).clamp(0.0, 1.0);
            }
            alpha *= px.data[i + 3] as f64 / 255.0;
            if alpha <= 0.004 {
                px.data[i + 3] = 0;
                continue;
            }
            if alpha < 0.999 {
                for c in 0..3 {
                    let v = js_round((px.data[i + c] as f64 - (1.0 - alpha) * bg_f[c]) / alpha);
                    px.data[i + c] = v.clamp(0.0, 255.0) as u8;
                }
            }
            px.data[i + 3] = js_round(alpha * 255.0) as u8;
            if alpha > 0.1 {
                if x < x0 { x0 = x; }
                if y < y0 { y0 = y; }
                if xi > x1 { x1 = xi; }
                if yi > y1 { y1 = yi; }
            }
        }
    }
    if x1 < 0 {
        return Crop { x: 0.0, y: 0.0, w: 1.0, h: 1.0 };
    }
    let pad = 0.02 * ((x1 - x0 as isize).max(y1 - y0 as isize) as f64);
    let bx0 = (x0 as f64 - pad).max(0.0);
    let by0 = (y0 as f64 - pad).max(0.0);
    let bx1 = ((x1 + 1) as f64 + pad).min(w as f64);
    let by1 = ((y1 + 1) as f64 + pad).min(h as f64);
    Crop {
        x: bx0 / w as f64,
        y: by0 / h as f64,
        w: (bx1 - bx0) / w as f64,
        h: (by1 - by0) / h as f64,
    }
}

/// Smooth bilinear background key estimated from corner patches (`keyGradient` in `repair.ts`).
pub fn key_gradient(px: &mut Pixels, softness: f64) {
    let w = px.width;
    let h = px.height;
    let side = (js_round(w.min(h) as f64 * 0.03) as usize).max(2);
    let corner = |right: bool, bottom: bool| -> [f64; 3] {
        let mut sum = [0.0f64; 3];
        let mut n = 0usize;
        for y in 0..side {
            for x in 0..side {
                let yy = if bottom { h - 1 - y } else { y };
                let xx = if right { w - 1 - x } else { x };
                let i = (yy * w + xx) * 4;
                for c in 0..3 {
                    sum[c] += px.data[i + c] as f64;
                }
                n += 1;
            }
        }
        [sum[0] / n as f64, sum[1] / n as f64, sum[2] / n as f64]
    };
    let corners = [corner(false, false), corner(true, false), corner(false, true), corner(true, true)];
    let denom_x = w.saturating_sub(1).max(1) as f64;
    let denom_y = h.saturating_sub(1).max(1) as f64;
    for y in 0..h {
        let v = y as f64 / denom_y;
        let iv = 1.0 - v;
        for x in 0..w {
            let u = x as f64 / denom_x;
            let iu = 1.0 - u;
            let i = (y * w + x) * 4;
            let mut bg = [0.0f64; 3];
            let mut d2 = 0.0f64;
            for c in 0..3 {
                let b = iv * (iu * corners[0][c] + u * corners[1][c]) + v * (iu * corners[2][c] + u * corners[3][c]);
                bg[c] = b;
                let diff = px.data[i + c] as f64 - b;
                d2 += diff * diff;
            }
            let a = ((d2.sqrt() - 8.0) / softness).clamp(0.0, 1.0);
            for c in 0..3 {
                px.data[i + c] = if a > 0.01 {
                    to_u8_clamped((px.data[i + c] as f64 - (1.0 - a) * bg[c]) / a)
                } else {
                    0
                };
            }
            px.data[i + 3] = js_round(px.data[i + 3] as f64 * a) as u8;
        }
    }
}

#[unsafe(no_mangle)]
pub unsafe extern "C" fn wasm_undarken(ptr: *mut u8, w: usize, h: usize, has_keep: u32, kx: f64, ky: f64, kw: f64, kh: f64) {
    let len = w * h * 4;
    let data = Vec::from_raw_parts(ptr, len, len);
    let mut px = Pixels { data, width: w, height: h };
    let keep = (has_keep != 0).then_some(Crop { x: kx, y: ky, w: kw, h: kh });
    undarken(&mut px, keep);
    std::mem::forget(px.data);
}

#[unsafe(no_mangle)]
pub unsafe extern "C" fn wasm_key_flat_background(ptr: *mut u8, w: usize, h: usize, r: u32, g: u32, b: u32, inner: f64, out_box: *mut f64) {
    let len = w * h * 4;
    let data = Vec::from_raw_parts(ptr, len, len);
    let mut px = Pixels { data, width: w, height: h };
    let crop = key_flat_background(&mut px, [r as u8, g as u8, b as u8], inner);
    let out = std::slice::from_raw_parts_mut(out_box, 4);
    out[0] = crop.x;
    out[1] = crop.y;
    out[2] = crop.w;
    out[3] = crop.h;
    std::mem::forget(px.data);
}

#[unsafe(no_mangle)]
pub unsafe extern "C" fn wasm_key_gradient(ptr: *mut u8, w: usize, h: usize, softness: f64) {
    let len = w * h * 4;
    let data = Vec::from_raw_parts(ptr, len, len);
    let mut px = Pixels { data, width: w, height: h };
    key_gradient(&mut px, softness);
    std::mem::forget(px.data);
}

// --- Test inputs shared with src/model/__tests__/imaging.perf.test.ts ------------------------------

/// The deterministic photo-like test image (`photo()` in imaging.perf.test.ts), bit for bit.
pub fn test_photo(w: usize, h: usize) -> Pixels {
    let mut data = vec![0u8; w * h * 4];
    let mut s: u32 = 12345;
    for i in 0..w * h {
        // `(s * 1103515245 + 12345) >>> 0` on f64 (the product loses low bits above 2^53, as in JS).
        let v = s as f64 * 1103515245.0 + 12345.0;
        s = (v as u64) as u32;
        let (x, y) = (i % w, i / w);
        data[i * 4] = to_u8_clamped((x as f64 * 255.0) / w as f64 + (s & 15) as f64);
        data[i * 4 + 1] = to_u8_clamped((y as f64 * 255.0) / h as f64 + ((s >> 4) & 15) as f64);
        data[i * 4 + 2] = to_u8_clamped(128.0 + ((s >> 8) & 31) as f64);
        data[i * 4 + 3] = 255;
    }
    Pixels { data, width: w, height: h }
}

/// The test mask: a disc (`mask()` in imaging.perf.test.ts).
pub fn test_mask() -> Mask {
    let mut data = vec![0u8; 320 * 320];
    for y in 0..320i64 {
        for x in 0..320i64 {
            if (x - 160).pow(2) + (y - 170).pow(2) < 110 * 110 {
                data[(y * 320 + x) as usize] = 255;
            }
        }
    }
    Mask { data, width: 320, height: 320 }
}

/// FNV-1a (`fnv()` in imaging.perf.test.ts).
// --- Hidden mirrored floor faces (src/model/effects/mirrorFaces.ts) -------------------------------

/// Style of the hidden faces: 0 = soft blur, 1 = light VHS (default), 2 = medium VHS.
pub fn mirror_face_style_id(s: &str) -> u32 {
    match s {
        "blur-soft" => 0,
        "vhs-medium" => 2,
        _ => 1,
    }
}

/// Box radius whose three passes approximate a Gaussian of `sigma` px (`boxRadius`).
pub fn box_radius(sigma: f64) -> usize {
    (js_round(((4.0 * sigma * sigma + 1.0).sqrt() - 1.0) / 2.0) as i64).max(1) as usize
}

/// Three passes of a horizontal + vertical box blur (edges clamped), RGB only (`blur3`).
fn blur3(src: &[f64], w: usize, h: usize, r: usize) -> Vec<f64> {
    let mut a = src.to_vec();
    let mut b = vec![0f64; a.len()];
    let n = (2 * r + 1) as f64;
    let (wi, hi, ri) = (w as i64, h as i64, r as i64);
    for _ in 0..3 {
        for y in 0..h {
            for c in 0..3 {
                let at = |x: i64| a[(y * w + x.clamp(0, wi - 1) as usize) * 4 + c];
                let mut sum = 0.0;
                for k in -ri..=ri {
                    sum += at(k);
                }
                for x in 0..wi {
                    b[(y * w + x as usize) * 4 + c] = js_round(sum / n);
                    sum += at((x + ri + 1).min(wi - 1)) - at((x - ri).max(0));
                }
            }
        }
        std::mem::swap(&mut a, &mut b);
        for x in 0..w {
            for c in 0..3 {
                let at = |y: i64| a[(y.clamp(0, hi - 1) as usize * w + x) * 4 + c];
                let mut sum = 0.0;
                for k in -ri..=ri {
                    sum += at(k);
                }
                for y in 0..hi {
                    b[(y as usize * w + x) * 4 + c] = js_round(sum / n);
                    sum += at((y + ri + 1).min(hi - 1)) - at((y - ri).max(0));
                }
            }
        }
        std::mem::swap(&mut a, &mut b);
    }
    a
}

/// One region (px, clipped to the image) with one style, blended in through a soft mask (`faceFx`).
pub fn face_fx(px: &mut Pixels, rx: i64, ry: i64, rw: i64, rh: i64, style: u32, seed: u32) {
    let x0 = rx.max(0);
    let y0 = ry.max(0);
    let x1 = (rx + rw).min(px.width as i64);
    let y1 = (ry + rh).min(px.height as i64);
    if x1 - x0 < 4 || y1 - y0 < 4 {
        return;
    }
    let (w, h) = ((x1 - x0) as usize, (y1 - y0) as usize);
    let (x0, y0) = (x0 as usize, y0 as usize);
    let pw = px.width;
    let mut src = vec![0f64; w * h * 4];
    for y in 0..h {
        for x in 0..w {
            for c in 0..4 {
                src[(y * w + x) * 4 + c] = px.data[((y0 + y) * pw + x0 + x) * 4 + c] as f64;
            }
        }
    }
    let wf = w as f64;
    let seed_f = seed as f64;
    let (fx, oval, feather) = if style == 0 {
        (blur3(&src, w, h, box_radius((wf * 0.035).max(1.0))), true, wf * 0.2)
    } else {
        let s = if style == 1 { 0.5 } else { 1.0 };
        let mut shifted = vec![0f64; src.len()];
        let amp = wf * 0.04 * s;
        let dark = (1.0 - 0.55 * s).max(0.2);
        let k = ((wf * 0.04 * s).floor() as i64).max(1);
        let wi = w as i64;
        for y in 0..h {
            let yf = y as f64;
            let nrm = (hash01(yf, 1.0, seed_f) + hash01(yf, 2.0, seed_f) + hash01(yf, 3.0, seed_f) - 1.5) * 2.0;
            let shift = js_round(nrm * amp) as i64;
            let f = if y % 2 == 0 { dark } else { 1.0 };
            for x in 0..wi {
                let sx = (((x - shift) % wi) + wi) % wi;
                let rxs = (((sx - k) % wi) + wi) % wi;
                let o = (y * w + x as usize) * 4;
                shifted[o] = (src[(y * w + rxs as usize) * 4] * f).floor();
                shifted[o + 1] = (src[(y * w + sx as usize) * 4 + 1] * f).floor();
                shifted[o + 2] = (src[(y * w + sx as usize) * 4 + 2] * f).floor();
                shifted[o + 3] = src[o + 3];
            }
        }
        (blur3(&shifted, w, h, box_radius((wf * 0.015 * s).max(1.0))), false, wf * 0.04)
    };
    let f = feather.max(1.0);
    let (cx, cy) = (wf / 2.0, h as f64 / 2.0);
    for y in 0..h {
        for x in 0..w {
            let dx = x as f64 + 0.5 - cx;
            let dy = y as f64 + 0.5 - cy;
            let sd = if oval {
                let ax = wf * 0.4;
                let ay = h as f64 * 0.4;
                (((dx / ax) * (dx / ax) + (dy / ay) * (dy / ay)).sqrt() - 1.0) * ax.min(ay)
            } else {
                (dx.abs() - wf * 0.44).max(dy.abs() - h as f64 * 0.44)
            };
            let a = (0.5 - sd / (2.5 * f)).max(0.0).min(1.0);
            if a <= 0.0 {
                continue;
            }
            let o = (y * w + x) * 4;
            let d = ((y0 + y) * pw + x0 + x) * 4;
            for c in 0..3 {
                px.data[d + c] = to_u8_clamped(js_round(src[o + c] * (1.0 - a) + fx[o + c] * a));
            }
        }
    }
}

/// Every hidden-face box (photo coordinates) of a mirrored image drawn from `crop` (`mirrorFaces`).
pub fn mirror_faces(px: &mut Pixels, crop: Crop, boxes: &[Crop], style: u32, seed: u32) {
    let (wf, hf) = (px.width as f64, px.height as f64);
    for (i, b) in boxes.iter().enumerate() {
        let gx = b.x - 0.35 * b.w;
        let gy = b.y - 0.25 * b.h;
        let rx = (((gx - crop.x) / crop.w) * wf).floor() as i64;
        let ry = (((gy - crop.y) / crop.h) * hf).floor() as i64;
        let rw = js_round(((1.7 * b.w) / crop.w) * wf) as i64;
        let rh = js_round(((1.5 * b.h) / crop.h) * hf) as i64;
        face_fx(px, rx, ry, rw, rh, style, seed.wrapping_add((i as u32).wrapping_mul(101)));
    }
}

/// The blurred, darker copy of a photo behind a narrower one (`softFill`, src/model/effects/softFill.ts).
pub const SOFT_FILL_W: u32 = 160;
pub fn soft_fill(px: &mut Pixels) {
    let src: Vec<f64> = px.data.iter().map(|&v| v as f64).collect();
    let b = blur3(&src, px.width, px.height, box_radius(px.width as f64 * 0.035));
    for (d, s) in px.data.chunks_exact_mut(4).zip(b.chunks_exact(4)) {
        for c in 0..3 {
            d[c] = to_u8_clamped(js_round(s[c] * 0.75));
        }
    }
}

pub fn fnv(d: &[u8]) -> String {
    let mut h: u32 = 2166136261;
    for &b in d {
        h = (h ^ b as u32).wrapping_mul(16777619);
    }
    format!("{h:08x}")
}

/// Editor snapping for one drag frame. `buf` holds, as f64: artboard (width, height, bleed, safe left, right,
/// top, bottom), the moving box (x, y, w, h), then `n_others` boxes (x, y, w, h). Writes to `out`:
/// dx, dy, has guide x (0/1), guide x, has guide y, guide y.
#[no_mangle]
pub unsafe extern "C" fn wasm_snap(buf: *const f64, n_others: usize, threshold: f64, out: *mut f64) {
    let v = std::slice::from_raw_parts(buf, 11 + n_others * 4);
    let ab = snap::Board { width: v[0], height: v[1], bleed: v[2], safe_left: v[3], safe_right: v[4], safe_top: v[5], safe_bottom: v[6] };
    let moving = snap::Rect { x: v[7], y: v[8], w: v[9], h: v[10] };
    let others: Vec<snap::Rect> =
        v[11..].chunks_exact(4).map(|c| snap::Rect { x: c[0], y: c[1], w: c[2], h: c[3] }).collect();
    let (xs, ys) = snap::snap_targets(&ab, &others);
    let s = snap::snap(moving, &xs, &ys, threshold);
    let o = std::slice::from_raw_parts_mut(out, 6);
    o[0] = s.dx;
    o[1] = s.dy;
    o[2] = if s.guide_x.is_some() { 1.0 } else { 0.0 };
    o[3] = s.guide_x.unwrap_or(0.0);
    o[4] = if s.guide_y.is_some() { 1.0 } else { 0.0 };
    o[5] = s.guide_y.unwrap_or(0.0);
}

#[cfg(test)]
mod tests {
    use super::*;

    const FULL: Crop = Crop { x: 0.0, y: 0.0, w: 1.0, h: 1.0 };

    // Checksums printed by `BENCH=1 npx vitest run src/model/__tests__/imaging.perf.test.ts -t parity`
    // (2026-12-12). Same pixels as the TypeScript code.
    #[test]
    fn same_pixels_as_typescript() {
        assert_eq!(fnv(&test_photo(1080, 1440).data), "d2359d53", "test image");
        let mut g = test_photo(1080, 1440);
        grain(&mut g, 1.4, 0.09, 7);
        assert_eq!(fnv(&g.data), "5b2d520a", "grain");
        let mut c = test_photo(1080, 1440);
        cutout_alpha(&mut c, &test_mask(), FULL, true, 0.3, 0.7);
        assert_eq!(fnv(&c.data), "2c8558e8", "cut-out");
        let mut p = test_photo(1600, 1200);
        patch_fill(&mut p, &[Crop { x: 0.45, y: 0.45, w: 0.1, h: 0.06 }]).unwrap();
        assert_eq!(fnv(&p.data), "b8aa3c4d", "patch fill");
    }

    /// Same inputs and checksums as `imaging.perf.test.ts` → "mirror floor faces".
    #[test]
    fn mirror_faces_same_as_typescript() {
        let crop = Crop { x: 0.0, y: -0.15, w: 1.0, h: 1.6 };
        let boxes = [Crop { x: 0.1, y: 1.45, w: 0.12, h: 0.16 }, Crop { x: 0.6, y: 1.4, w: 0.1, h: 0.14 }];
        let plain = fnv(&test_photo(540, 720).data);
        for (style, want) in [("vhs-light", "865a8b1f"), ("vhs-medium", "9c16bade"), ("blur-soft", "46228640")] {
            let mut p = test_photo(540, 720);
            mirror_faces(&mut p, crop, &boxes, mirror_face_style_id(style), 987654321);
            let got = fnv(&p.data);
            assert_ne!(got, plain, "{style} changed nothing");
            assert_eq!(got, want, "{style}");
        }
    }

    /// Same input and checksum as `imaging.perf.test.ts` → "blurred photo sides".
    #[test]
    fn soft_fill_same_as_typescript() {
        let mut p = test_photo(SOFT_FILL_W as usize, 85);
        soft_fill(&mut p);
        assert_eq!(fnv(&p.data), "86543efc");
    }

    #[test]
    fn js_rounding() {
        assert_eq!(js_round(-2.5), -2.0);
        assert_eq!(js_round(2.5), 3.0);
        assert_eq!(to_u8_clamped(2.5), 2);
        assert_eq!(to_u8_clamped(3.5), 4);
        assert_eq!(to_u8_clamped(-1.0), 0);
        assert_eq!(to_u8_clamped(300.0), 255);
    }
}
