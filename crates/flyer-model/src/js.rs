//! JavaScript number semantics the model relies on.
//!
//! `+ - * / sqrt` are IEEE 754 everywhere. `Math.sin/cos/exp/log/pow/cbrt` are not: V8's results differ from the
//! `libm` crate's in the last bit for 0.4–10% of inputs (checked 2026-12-23). So the WebAssembly build imports the
//! browser's own functions (module "js", given by src/lib/modelWasm.ts): identical by construction. Native builds
//! use `libm`, close but not identical.

#[cfg(target_arch = "wasm32")]
#[link(wasm_import_module = "js")]
extern "C" {
    fn math_sin(x: f64) -> f64;
    fn math_cos(x: f64) -> f64;
    fn math_exp(x: f64) -> f64;
    fn math_log(x: f64) -> f64;
    fn math_pow(x: f64, y: f64) -> f64;
    fn math_cbrt(x: f64) -> f64;
}

#[cfg(target_arch = "wasm32")]
mod m {
    pub fn sin(x: f64) -> f64 {
        unsafe { super::math_sin(x) }
    }
    pub fn cos(x: f64) -> f64 {
        unsafe { super::math_cos(x) }
    }
    pub fn exp(x: f64) -> f64 {
        unsafe { super::math_exp(x) }
    }
    pub fn log(x: f64) -> f64 {
        unsafe { super::math_log(x) }
    }
    pub fn pow(x: f64, y: f64) -> f64 {
        unsafe { super::math_pow(x, y) }
    }
    pub fn cbrt(x: f64) -> f64 {
        unsafe { super::math_cbrt(x) }
    }
}

#[cfg(not(target_arch = "wasm32"))]
mod m {
    pub use libm::{cbrt, cos, exp, log, sin};
    pub fn pow(x: f64, y: f64) -> f64 {
        // ES: NaN exponent → NaN; ±1 ** ±∞ → NaN (C's pow gives 1).
        if y.is_nan() || ((x == 1.0 || x == -1.0) && y.is_infinite()) {
            return f64::NAN;
        }
        libm::pow(x, y)
    }
}

pub use m::{cbrt, cos, exp, log, pow, sin};

/// `Math.round`: nearest, ties towards +∞ (not away from zero like Rust's `round`).
#[inline]
pub fn round(x: f64) -> f64 {
    if !x.is_finite() {
        return x;
    }
    let f = x.floor();
    let r = if x - f >= 0.5 { f + 1.0 } else { f };
    // -0.5 ≤ x < 0 rounds to −0 in JavaScript.
    if r == 0.0 && x < 0.0 {
        -0.0
    } else {
        r
    }
}

/// `Math.max(a, b)`: NaN wins, +0 beats −0.
#[inline]
pub fn max(a: f64, b: f64) -> f64 {
    if a.is_nan() || b.is_nan() {
        f64::NAN
    } else if a == b {
        if a == 0.0 && a.is_sign_negative() {
            b
        } else {
            a
        }
    } else if a > b {
        a
    } else {
        b
    }
}

/// `Math.min(a, b)`: NaN wins, −0 beats +0.
#[inline]
pub fn min(a: f64, b: f64) -> f64 {
    if a.is_nan() || b.is_nan() {
        f64::NAN
    } else if a == b {
        if a == 0.0 && a.is_sign_negative() {
            a
        } else {
            b
        }
    } else if a < b {
        a
    } else {
        b
    }
}

/// `n.toString(16)` for an integer 0–255, then `.padStart(2, '0')`.
pub fn hex2(n: f64) -> String {
    format!("{:02x}", n as u32)
}

/// `parseInt(s, 16)`: the leading hex digits (after whitespace and a sign), NaN if there are none.
pub fn parse_int_hex(s: &str) -> f64 {
    let t = s.trim_start();
    let (neg, t) = match t.as_bytes().first() {
        Some(b'-') => (true, &t[1..]),
        Some(b'+') => (false, &t[1..]),
        _ => (false, t),
    };
    let t = t.strip_prefix("0x").or_else(|| t.strip_prefix("0X")).unwrap_or(t);
    let digits: String = t.chars().take_while(|c| c.is_ascii_hexdigit()).collect();
    if digits.is_empty() {
        return f64::NAN;
    }
    let mut v = 0f64;
    for c in digits.chars() {
        v = v * 16.0 + c.to_digit(16).unwrap() as f64;
    }
    if neg {
        -v
    } else {
        v
    }
}

/// `s.slice(0, n)` counted in UTF-16 units, as JavaScript does (whole characters only; a cut surrogate pair
/// is dropped, which only matters for text that isn't a colour).
pub fn slice_utf16(s: &str, n: usize) -> &str {
    let mut units = 0;
    for (i, c) in s.char_indices() {
        units += c.len_utf16();
        if units > n {
            return &s[..i];
        }
    }
    s
}

/// `s.length`.
pub fn len_utf16(s: &str) -> usize {
    s.chars().map(char::len_utf16).sum()
}

/// The mulberry32 generator the templates use (`templates/common.ts`, `rng`): `Math.imul` and `>>>` on u32.
pub struct Mulberry32(u32);

impl Mulberry32 {
    pub fn new(seed: u32) -> Self {
        Mulberry32(seed)
    }
    pub fn next(&mut self) -> f64 {
        self.0 = self.0.wrapping_add(0x6d2b79f5);
        let mut t = self.0;
        t = (t ^ (t >> 15)).wrapping_mul(t | 1);
        t ^= t.wrapping_add((t ^ (t >> 7)).wrapping_mul(t | 61));
        ((t ^ (t >> 14)) as f64) / 4294967296.0
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn round_ties_up() {
        assert_eq!(round(2.5), 3.0);
        assert_eq!(round(-2.5), -2.0);
        assert_eq!(round(0.49999999999999994), 0.0);
        assert_eq!(round(-0.4).to_bits(), (-0.0f64).to_bits());
    }

    #[test]
    fn parse_int_hex_like_js() {
        assert_eq!(parse_int_hex("ff8800"), 16746496.0);
        assert_eq!(parse_int_hex("12zz"), 18.0);
        assert!(parse_int_hex("zz").is_nan());
    }
}
