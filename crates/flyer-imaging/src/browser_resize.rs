//! The browser's own image shrinking, as the TypeScript photo analysis gets it from
//! `OffscreenCanvas.drawImage` in Edge / WebView2 (Chromium, Skia, CPU canvas because the contexts use
//! `willReadFrequently`). Reverse-engineered on 2026-12-12 against Edge 159 on Windows ARM64 by drawing
//! known images and fitting models (docs/plans/performance/analysis-parity-plan.md → "The browser's method in Rust"):
//!
//! - **Default smoothing** (`imageSmoothingQuality` left at `'low'`; used by `analyze`, `gridAndQuality`
//!   and `shapeOf` in src/lib/assets.ts): plain **bilinear sampling at pixel centres, no mipmaps**, so a
//!   big shrink skips pixels (aliasing). This is why the TS sharpness is high. Matches Edge exactly except
//!   on exact .5 rounding ties, where Skia's float arithmetic goes either way: never more than 1 level off,
//!   ~99.4 % of channel values identical on the test cases.
//! - **`'high'`** (used only by `hashOf`, the 9 × 8 dHash): a **mipmap chain** (Skia's halving: 2-tap box on
//!   even sides, 1-2-1 on odd sides, truncated to 8 bits per level), the level just above the target
//!   (`floor(log2(scale))`, no blending between levels), then the same bilinear sampling. Within 1–3 levels
//!   of Edge on the test cases (not exact).
//!
//! This is an emulation of one browser's implementation detail: an Edge update can change it. Opaque
//! images only are verified (photos); with transparency Skia works on premultiplied colour, emulated here
//! but not checked against Edge.

/// Output of a shrink: RGBA bytes, `w × h`.
pub struct Resized {
    pub data: Vec<u8>,
    pub width: usize,
    pub height: usize,
}

#[inline]
fn round_half_up(v: f64) -> u8 {
    (v + 0.5).floor().clamp(0.0, 255.0) as u8
}

/// Premultiplied f64 copy (Skia samples premultiplied colour).
fn premultiplied(src: &[u8]) -> Vec<f64> {
    src.chunks_exact(4)
        .flat_map(|p| {
            let a = p[3] as f64;
            if p[3] == 255 {
                [p[0] as f64, p[1] as f64, p[2] as f64, a]
            } else {
                [(p[0] as f64 * a / 255.0).round(), (p[1] as f64 * a / 255.0).round(), (p[2] as f64 * a / 255.0).round(), a]
            }
        })
        .collect()
}

/// Bilinear sampling at pixel centres, edges clamped (the default `drawImage` shrink).
fn bilinear(src: &[f64], sw: usize, sh: usize, w: usize, h: usize) -> Resized {
    let mut out = vec![0u8; w * h * 4];
    let at = |x: i64, y: i64, c: usize| src[((y.clamp(0, sh as i64 - 1) as usize) * sw + x.clamp(0, sw as i64 - 1) as usize) * 4 + c];
    for y in 0..h {
        // Same operation order as the fitted model: ((y + 0.5) * H) / h − 0.5.
        let sy = ((y as f64 + 0.5) * sh as f64) / h as f64 - 0.5;
        let y0 = sy.floor();
        let fy = sy - y0;
        let y0 = y0 as i64;
        for x in 0..w {
            let sx = ((x as f64 + 0.5) * sw as f64) / w as f64 - 0.5;
            let x0 = sx.floor();
            let fx = sx - x0;
            let x0 = x0 as i64;
            let mut px = [0f64; 4];
            for (c, v) in px.iter_mut().enumerate() {
                *v = (at(x0, y0, c) * (1.0 - fx) + at(x0 + 1, y0, c) * fx) * (1.0 - fy) + (at(x0, y0 + 1, c) * (1.0 - fx) + at(x0 + 1, y0 + 1, c) * fx) * fy;
            }
            let o = (y * w + x) * 4;
            let a = px[3];
            out[o + 3] = round_half_up(a);
            for c in 0..3 {
                // getImageData un-premultiplies.
                out[o + c] = if out[o + 3] == 255 || a <= 0.0 { round_half_up(px[c]) } else { round_half_up(px[c] * 255.0 / a) };
            }
        }
    }
    Resized { data: out, width: w, height: h }
}

/// `drawImage(src, 0, 0, W, H, 0, 0, w, h)` with the default smoothing quality.
pub fn draw_image_default(rgba: &[u8], sw: usize, sh: usize, w: usize, h: usize) -> Resized {
    bilinear(&premultiplied(rgba), sw, sh, w, h)
}

/// One Skia mipmap step: half size (floor), 2-tap on even sides, 1-2-1 on odd ones, truncated to 8 bits.
fn halve(src: &[f64], sw: usize, sh: usize) -> (Vec<f64>, usize, usize) {
    let (w2, h2) = ((sw / 2).max(1), (sh / 2).max(1));
    // Along x.
    let mut tmp = vec![0f64; w2 * sh * 4];
    for y in 0..sh {
        for x in 0..w2 {
            for c in 0..4 {
                let p = |i: usize| src[(y * sw + i.min(sw - 1)) * 4 + c];
                tmp[(y * w2 + x) * 4 + c] = if sw % 2 == 0 { (p(2 * x) + p(2 * x + 1)) / 2.0 } else { (p(2 * x) + 2.0 * p(2 * x + 1) + p(2 * x + 2)) / 4.0 };
            }
        }
    }
    // Along y, then truncate (Skia stores each level as 8-bit, shifting right).
    let mut out = vec![0f64; w2 * h2 * 4];
    for y in 0..h2 {
        for x in 0..w2 {
            for c in 0..4 {
                let p = |j: usize| tmp[(j.min(sh - 1) * w2 + x) * 4 + c];
                let v = if sh % 2 == 0 { (p(2 * y) + p(2 * y + 1)) / 2.0 } else { (p(2 * y) + 2.0 * p(2 * y + 1) + p(2 * y + 2)) / 4.0 };
                out[(y * w2 + x) * 4 + c] = v.floor();
            }
        }
    }
    (out, w2, h2)
}

/// `drawImage` after `imageSmoothingQuality = 'high'`: mipmap level just above the target, then bilinear.
pub fn draw_image_high(rgba: &[u8], sw: usize, sh: usize, w: usize, h: usize) -> Resized {
    let scale = (sw as f64 / w as f64).min(sh as f64 / h as f64);
    let levels = if scale > 1.0 { scale.log2().floor() as u32 } else { 0 };
    let (mut img, mut cw, mut ch) = (premultiplied(rgba), sw, sh);
    for _ in 0..levels {
        if cw == 1 && ch == 1 {
            break;
        }
        let (n, nw, nh) = halve(&img, cw, ch);
        img = n;
        cw = nw;
        ch = nh;
    }
    bilinear(&img, cw, ch, w, h)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::to_u8_clamped;

    /// Test images drawn in Edge by the probe (same generator as the probe script).
    fn make(w: usize, h: usize, kind: &str) -> Vec<u8> {
        let mut d = vec![0u8; w * h * 4];
        let mut s: u32 = 12345;
        for i in 0..w * h {
            s = ((s as f64 * 1103515245.0 + 12345.0) as u64) as u32;
            let (x, y) = (i % w, i / w);
            if kind == "noise" {
                d[i * 4] = (s & 255) as u8;
                d[i * 4 + 1] = ((s >> 8) & 255) as u8;
                d[i * 4 + 2] = ((s >> 16) & 255) as u8;
            } else {
                d[i * 4] = to_u8_clamped((x as f64 * 255.0) / (w - 1) as f64);
                d[i * 4 + 1] = to_u8_clamped((y as f64 * 255.0) / (h - 1) as f64);
                d[i * 4 + 2] = (((x + y) * 7) & 255) as u8;
            }
            d[i * 4 + 3] = 255;
        }
        d
    }

    fn b64(s: &str) -> Vec<u8> {
        let val = |c: u8| match c {
            b'A'..=b'Z' => c - b'A',
            b'a'..=b'z' => c - b'a' + 26,
            b'0'..=b'9' => c - b'0' + 52,
            b'+' => 62,
            _ => 63,
        };
        let bytes: Vec<u8> = s.bytes().filter(|&c| c != b'=').collect();
        let mut out = Vec::with_capacity(bytes.len() * 3 / 4);
        for chunk in bytes.chunks(4) {
            let v: Vec<u32> = chunk.iter().map(|&c| val(c) as u32).collect();
            let n = v.iter().enumerate().fold(0u32, |acc, (i, &x)| acc | (x << (18 - 6 * i)));
            for k in 0..chunk.len() - 1 {
                out.push((n >> (16 - 8 * k)) as u8);
            }
        }
        out
    }

    /// Edge 159's output for each case (tests/fixtures/edge159-drawimage.txt, one case per line:
    /// kind W H w h quality base64). Default smoothing: at most 1 level off, ≥ 96.5 % exact per case (97–100 % measured; ~99.4 % overall).
    /// 'high': at most 3 levels off.
    #[test]
    fn matches_edge_draw_image() {
        let fixture = include_str!("../tests/fixtures/edge159-drawimage.txt");
        let mut n = 0;
        for line in fixture.lines().filter(|l| !l.trim().is_empty()) {
            let f: Vec<&str> = line.split(' ').collect();
            let (kind, sw, sh, w, h, q) = (f[0], f[1].parse::<usize>().unwrap(), f[2].parse::<usize>().unwrap(), f[3].parse::<usize>().unwrap(), f[4].parse::<usize>().unwrap(), f[5]);
            let edge = b64(f[6]);
            let src = make(sw, sh, kind);
            let ours = if q == "high" { draw_image_high(&src, sw, sh, w, h) } else { draw_image_default(&src, sw, sh, w, h) };
            let (mut max, mut same, mut total) = (0i32, 0usize, 0usize);
            for i in 0..w * h {
                for c in 0..3 {
                    let d = (ours.data[i * 4 + c] as i32 - edge[i * 4 + c] as i32).abs();
                    max = max.max(d);
                    same += (d == 0) as usize;
                    total += 1;
                }
            }
            let exact = same as f64 / total as f64;
            if q == "high" {
                assert!(max <= 3, "{line:.40}: max diff {max}");
            } else {
                assert!(max <= 1 && exact >= 0.965, "{kind} {sw}x{sh} -> {w}x{h}: max {max}, exact {exact:.4}");
            }
            n += 1;
        }
        assert!(n >= 8, "fixture has {n} cases");
    }
}
