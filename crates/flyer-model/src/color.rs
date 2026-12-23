//! `src/model/color.ts`, line by line.

use crate::js;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Rgb {
    pub r: f64,
    pub g: f64,
    pub b: f64,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Hsl {
    pub h: f64,
    pub s: f64,
    pub l: f64,
}

pub fn hex_to_rgb(hex: &str) -> Rgb {
    // hex.replace('#', '') replaces the first '#' only.
    let mut h: String = hex.replacen('#', "", 1);
    if js::len_utf16(&h) == 3 {
        h = h.chars().flat_map(|c| [c, c]).collect();
    }
    let n = js::parse_int_hex(js::slice_utf16(&h, 6));
    let n = if n.is_nan() || n == 0.0 { 0 } else { n as i64 as i32 };
    Rgb { r: ((n >> 16) & 255) as f64, g: ((n >> 8) & 255) as f64, b: (n & 255) as f64 }
}

pub fn rgb_to_hex(c: Rgb) -> String {
    let f = |v: f64| js::hex2(js::max(0.0, js::min(255.0, js::round(v))));
    format!("#{}{}{}", f(c.r), f(c.g), f(c.b))
}

pub fn rgb_to_hsl(c: Rgb) -> Hsl {
    let (r, g, b) = (c.r / 255.0, c.g / 255.0, c.b / 255.0);
    let max = js::max(js::max(r, g), b);
    let min = js::min(js::min(r, g), b);
    let l = (max + min) / 2.0;
    if max == min {
        return Hsl { h: 0.0, s: 0.0, l };
    }
    let d = max - min;
    let s = if l > 0.5 { d / (2.0 - max - min) } else { d / (max + min) };
    let mut h = if max == r {
        (g - b) / d + if g < b { 6.0 } else { 0.0 }
    } else if max == g {
        (b - r) / d + 2.0
    } else {
        (r - g) / d + 4.0
    };
    h *= 60.0;
    Hsl { h, s, l }
}

pub fn hsl_to_rgb(c: Hsl) -> Rgb {
    let k = |n: f64| (n + c.h / 30.0) % 12.0;
    let a = c.s * js::min(c.l, 1.0 - c.l);
    let f = |n: f64| c.l - a * js::max(-1.0, js::min(k(n) - 3.0, js::min(9.0 - k(n), 1.0)));
    Rgb { r: f(0.0) * 255.0, g: f(8.0) * 255.0, b: f(4.0) * 255.0 }
}

pub fn hex_to_hsl(hex: &str) -> Hsl {
    rgb_to_hsl(hex_to_rgb(hex))
}
pub fn hsl_to_hex(c: Hsl) -> String {
    rgb_to_hex(hsl_to_rgb(c))
}

/// WCAG relative luminance.
pub fn luminance(hex: &str) -> f64 {
    let c = hex_to_rgb(hex);
    let lin = |v: f64| {
        let c = v / 255.0;
        if c <= 0.03928 {
            c / 12.92
        } else {
            js::pow((c + 0.055) / 1.055, 2.4)
        }
    };
    0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b)
}

/// WCAG contrast ratio.
pub fn contrast(a: &str, b: &str) -> f64 {
    let (la, lb) = (luminance(a), luminance(b));
    // [la, lb].sort((p, q) => q - p): a comparator of NaN leaves the order as is.
    let (x, y) = if lb - la > 0.0 { (lb, la) } else { (la, lb) };
    (x + 0.05) / (y + 0.05)
}

pub fn text_on(bg: &str) -> &'static str {
    if contrast(bg, "#000000") >= contrast(bg, "#ffffff") {
        "#111111"
    } else {
        "#ffffff"
    }
}

pub fn shade(hex: &str, l: f64, s: Option<f64>) -> String {
    let c = hex_to_hsl(hex);
    hsl_to_hex(Hsl { h: c.h, s: s.unwrap_or(c.s), l })
}
