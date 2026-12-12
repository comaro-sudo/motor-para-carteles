//! Prototype for docs/rust-port-plan.md, phase 1: three pixel routines translated line by line from
//! TypeScript so their output can be compared bit for bit and timed. Not used by the app yet.
//!
//! - `grain`        ← src/model/effects/grit.ts
//! - `cutout_alpha` ← src/model/effects/cutout.ts (mask sampling + guided-filter refine)
//! - `patch_fill`   ← src/model/imaging/repair.ts
//!
//! JavaScript numbers are f64 and typed arrays round on store (Float32Array → f32, Uint8ClampedArray →
//! clamp + round half to even), so the same steps are kept here to give identical pixels.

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

/// Exemplar fill: the most-surrounded hole pixel first, copied from the best-matching clean 7 × 7
/// patch nearby (every 3rd position). Same order and ties as the TS version.
pub fn patch_fill(p: &mut Pixels, boxes: &[Crop]) -> Result<(), &'static str> {
    let (w, h) = (p.width, p.height);
    let mut mask = region_mask(w, h, boxes);
    let original = mask.clone();
    let radius: i64 = 3;
    let mut remaining: usize = mask.iter().map(|&v| v as usize).sum();
    if remaining as f64 > (w * h) as f64 * 0.3 {
        return Err("Select a smaller repair region (under 30% of the image).");
    }
    let fmin = |f: &dyn Fn(&Crop) -> f64| boxes.iter().map(f).fold(f64::INFINITY, f64::min);
    let fmax = |f: &dyn Fn(&Crop) -> f64| boxes.iter().map(f).fold(f64::NEG_INFINITY, f64::max);
    let x_min = (fmin(&|b| b.x) * w as f64).floor().max(0.0) as usize;
    let x_max = ((fmax(&|b| b.x + b.w) * w as f64).ceil() as usize).min(w);
    let y_min = (fmin(&|b| b.y) * h as f64).floor().max(0.0) as usize;
    let y_max = ((fmax(&|b| b.y + b.h) * h as f64).ceil() as usize).min(h);
    let (wi, hi) = (w as i64, h as i64);
    let reach = js_round(w.max(h) as f64 * 0.2).min(120.0).max(40.0) as i64;
    while remaining > 0 {
        let (mut tx, mut ty, mut most) = (-1i64, -1i64, -1i32);
        for y in y_min..y_max {
            for x in x_min..x_max {
                if mask[y * w + x] == 0 {
                    continue;
                }
                let known = (x > 0 && mask[y * w + x - 1] == 0) as i32
                    + (y > 0 && mask[(y - 1) * w + x] == 0) as i32
                    + (x + 1 < w && mask[y * w + x + 1] == 0) as i32
                    + (y + 1 < h && mask[(y + 1) * w + x] == 0) as i32;
                if known > most {
                    tx = x as i64;
                    ty = y as i64;
                    most = known;
                }
            }
        }
        if tx < 0 || most == 0 {
            return Err("The mask needs some unselected surrounding texture.");
        }
        let (mut bx, mut by, mut best) = (-1i64, -1i64, f64::INFINITY);
        let mut y = radius.max(ty - reach);
        while y < (hi - radius).min(ty + reach) {
            let mut x = radius.max(tx - reach);
            while x < (wi - radius).min(tx + reach) {
                let (mut error, mut n, mut valid) = (0f64, 0u32, true);
                'rows: for oy in -radius..=radius {
                    for ox in -radius..=radius {
                        let (sx, sy, dx, dy) = (x + ox, y + oy, tx + ox, ty + oy);
                        if original[(sy * wi + sx) as usize] != 0 {
                            valid = false;
                            break 'rows;
                        }
                        if dx < 0 || dy < 0 || dx >= wi || dy >= hi || mask[(dy * wi + dx) as usize] != 0 {
                            continue;
                        }
                        let a = ((dy * wi + dx) * 4) as usize;
                        let b = ((sy * wi + sx) * 4) as usize;
                        for c in 0..3 {
                            let e = p.data[a + c] as f64 - p.data[b + c] as f64;
                            error += e * e;
                        }
                        n += 1;
                    }
                }
                if valid && n > 0 && error / (n as f64) < best {
                    best = error / n as f64;
                    bx = x;
                    by = y;
                }
                x += 3;
            }
            y += 3;
        }
        if bx < 0 {
            return Err("No clean nearby patch found. Reduce the selection or use a duplicate.");
        }
        for oy in -radius..=radius {
            for ox in -radius..=radius {
                let (x, y) = (tx + ox, ty + oy);
                if x < 0 || y < 0 || x >= wi || y >= hi || mask[(y * wi + x) as usize] == 0 {
                    continue;
                }
                let i = ((y * wi + x) * 4) as usize;
                let j = (((by + oy) * wi + bx + ox) * 4) as usize;
                p.data.copy_within(j..j + 4, i);
                mask[(y * wi + x) as usize] = 0;
                remaining -= 1;
            }
        }
    }
    Ok(())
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
pub fn fnv(d: &[u8]) -> String {
    let mut h: u32 = 2166136261;
    for &b in d {
        h = (h ^ b as u32).wrapping_mul(16777619);
    }
    format!("{h:08x}")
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
