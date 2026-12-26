//! `Math.sin`, `Math.cos`, `Math.atan2`, `Math.exp` and `Math.pow` as the browser computes them. V8 takes them from LLVM libc
//! (`src/base/ieee754.cc`: `LIBC_NAMESPACE::shared::sin`), whose double functions are correctly rounded. A correctly
//! rounded result is unique, so any correctly rounded implementation gives the same bits. fdlibm (the `libm` crate,
//! Node) is off by one unit now and then: `sin(2.0943951023931957)` is 0.8660254037844385 in WebView2 159 and
//! 0.8660254037844386 in fdlibm (a starburst label, core flyer 27).
//!
//! Done in fixed point with big integers: reduce by π/2, sum the Taylor series with a bound on the error, and round
//! to the nearest double only when the whole error interval rounds to the same one; otherwise retry with twice the
//! bits. Slow next to fdlibm, but a flyer calls these a few hundred times at most.

use num_bigint::BigInt;
use num_traits::{One, Signed, Zero};
use std::cell::RefCell;
use std::collections::HashMap;

thread_local! {
    static PI: RefCell<HashMap<u64, BigInt>> = RefCell::new(HashMap::new());
}

/// atan(1/n) · 2^w, truncated (error under a few units per term).
fn atan_inv(n: u64, w: u64) -> BigInt {
    let n2 = BigInt::from(n * n);
    let mut power = (BigInt::one() << w) / BigInt::from(n); // 2^w / n^(2k+1)
    let mut sum = BigInt::zero();
    let mut k = 0u64;
    while !power.is_zero() {
        let term = &power / BigInt::from(2 * k + 1);
        if k % 2 == 0 {
            sum += term;
        } else {
            sum -= term;
        }
        power /= &n2;
        k += 1;
    }
    sum
}

/// π · 2^w (Machin's formula with 32 guard bits; off by at most one unit).
fn pi_fixed(w: u64) -> BigInt {
    PI.with(|c| {
        c.borrow_mut()
            .entry(w)
            .or_insert_with(|| {
                let g = w + 32;
                let p = atan_inv(5, g) * 16 - atan_inv(239, g) * 4;
                p >> 32u32
            })
            .clone()
    })
}

/// `x` as `m · 2^e` with an integer `m` (finite, non-zero `x`).
fn decompose(x: f64) -> (i64, i64) {
    let bits = x.to_bits();
    let exp = ((bits >> 52) & 0x7ff) as i64;
    let frac = (bits & ((1u64 << 52) - 1)) as i64;
    let (m, e) = if exp == 0 { (frac, -1074) } else { (frac | (1i64 << 52), exp - 1075) };
    (if x < 0.0 { -m } else { m }, e)
}

/// Floor division for big integers (`num-bigint`'s `/` truncates toward zero).
fn div_floor(a: &BigInt, b: &BigInt) -> BigInt {
    let q = a / b;
    if (a % b).is_zero() || (a.is_negative() == b.is_negative()) {
        q
    } else {
        q - 1
    }
}

/// The nearest double (ties to even) to `a · 2^-w`, `a` > 0, for results in the normal range.
fn round_scaled(a: &BigInt, w: u64) -> f64 {
    let bits = a.bits() as i64;
    let shift = bits - 53;
    let mut mant: u64;
    let mut e = shift - w as i64; // value = mant · 2^e
    if shift <= 0 {
        mant = u64::try_from(a).unwrap() << (-shift);
    } else {
        let s = shift as u64;
        let top: BigInt = a >> s;
        mant = u64::try_from(&top).unwrap();
        let rem = a - (&top << s);
        let half = BigInt::one() << (s - 1);
        if rem > half || (rem == half && mant & 1 == 1) {
            mant += 1;
            if mant == 1u64 << 53 {
                mant >>= 1;
                e += 1;
            }
        }
    }
    let biased = e + 52 + 1023;
    assert!(biased > 0 && biased < 2047, "jsmath: result out of the normal range");
    f64::from_bits(((biased as u64) << 52) | (mant & ((1u64 << 52) - 1)))
}

/// sin (`want_sin`) or cos of `x` in fixed point at `w` bits, and its error bound in units.
fn sin_cos_fixed(x: f64, w: u64, want_sin: bool) -> (BigInt, BigInt) {
    let (m, e) = decompose(x);
    // Guard bits so that k · (π/2's error) stays far below one unit.
    let guard = 64 + (e + 53).max(0) as u64;
    let scale = w as i64 + guard as i64 + e;
    assert!(scale >= 0, "jsmath: argument too small for the precision");
    let xg = BigInt::from(m) << (scale as u64);
    let half_pi = pi_fixed(w + guard) >> 1u32;
    // k = round(x / (π/2)); r = x − k·π/2 in [−π/4, π/4].
    let k = div_floor(&((&xg << 1u32) + &half_pi), &(&half_pi << 1u32));
    let rg = &xg - &k * &half_pi;
    let r: BigInt = div_floor(&rg, &(BigInt::one() << guard));
    let q = ((&k % 4u32) + 4u32) % 4u32;
    let q = u32::try_from(&q).unwrap();
    // sin(x) = [sin r, cos r, −sin r, −cos r][q]; cos(x) = [cos r, −sin r, −cos r, sin r][q].
    let (use_sin, negate) = match (want_sin, q) {
        (true, 0) => (true, false),
        (true, 1) => (false, false),
        (true, 2) => (true, true),
        (true, _) => (false, true),
        (false, 0) => (false, false),
        (false, 1) => (true, true),
        (false, 2) => (false, true),
        (false, _) => (true, false),
    };
    let one = BigInt::one() << w;
    let r2 = (&r * &r) >> w;
    let mut term = if use_sin { r.clone() } else { one };
    let mut sum = term.clone();
    let mut n: u64 = if use_sin { 1 } else { 0 };
    let mut steps = 0u64;
    while !term.is_zero() {
        term = -((&term * &r2) >> w) / BigInt::from((n + 1) * (n + 2));
        sum += &term;
        n += 2;
        steps += 1;
    }
    // Each step truncates twice (a unit each, plus r2's own error carried along); 8 units a step is generous.
    let err = BigInt::from(8 * steps + 16);
    (if negate { -sum } else { sum }, err)
}

/// The nearest double to a value computed in fixed point by `at(w)` (the value · 2^w and its error bound), with
/// twice the bits until the whole error interval rounds to one double.
fn correctly_rounded(at: impl Fn(u64) -> (BigInt, BigInt)) -> f64 {
    let mut w = 192;
    loop {
        let (y, err) = at(w);
        let (lo, hi) = (&y - &err, &y + &err);
        if lo.sign() == hi.sign() && !lo.is_zero() {
            let neg = y.is_negative();
            let (a, b) = (round_scaled(&lo.abs(), w), round_scaled(&hi.abs(), w));
            if a == b {
                return if neg { -a } else { a };
            }
        }
        w *= 2;
    }
}

/// atan(t) · 2^w for |t| ≤ 1 given as t · 2^w, and its error bound in units: three halvings
/// (atan t = 2 atan(t / (1 + √(1 + t²)))) bring |t| under tan(π/32), then the series.
fn atan_fixed(t: BigInt, w: u64) -> (BigInt, BigInt) {
    let one = BigInt::one() << w;
    let mut t = t;
    for _ in 0..3 {
        let t2 = (&t * &t) >> w;
        let s = ((&one + &t2) << w).sqrt();
        t = (&t << w) / (&one + s);
    }
    let t2 = (&t * &t) >> w;
    let mut power = t.clone();
    let mut sum = t;
    let mut k = 1u64;
    loop {
        power = -((&power * &t2) >> w);
        let term = &power / BigInt::from(2 * k + 1);
        if term.is_zero() {
            break;
        }
        sum += term;
        k += 1;
    }
    // A few units from each halving and each term, times 8 for the halvings undone.
    (sum << 3u32, BigInt::from(8 * (4 * k + 64)))
}

/// `Math.sin(x)`.
pub fn sin(x: f64) -> f64 {
    if !x.is_finite() {
        return f64::NAN;
    }
    // |x| < 2^-26: sin x = x − x³/6 + … lies within half a unit of x, so it rounds to x (zero keeps its sign).
    if x.abs() < 1.0 / (1u64 << 26) as f64 {
        return x;
    }
    correctly_rounded(|w| sin_cos_fixed(x, w, true))
}

/// `Math.cos(x)`.
pub fn cos(x: f64) -> f64 {
    if !x.is_finite() {
        return f64::NAN;
    }
    // |x| < 2^-27: cos x = 1 − x²/2 + … lies within half a unit below 1.
    if x.abs() < 1.0 / (1u64 << 27) as f64 {
        return 1.0;
    }
    correctly_rounded(|w| sin_cos_fixed(x, w, false))
}

/// `Math.atan2(y, x)`.
pub fn atan2(y: f64, x: f64) -> f64 {
    if !x.is_finite() || !y.is_finite() {
        return y.atan2(x);
    }
    if y == 0.0 {
        // ±0 toward positive x (or +0), ±π toward negative x (or −0).
        return if x > 0.0 || (x == 0.0 && x.is_sign_positive()) { y } else { std::f64::consts::PI.copysign(y) };
    }
    if x == 0.0 {
        return std::f64::consts::FRAC_PI_2.copysign(y);
    }
    let ((my, ey), (mx, ex)) = (decompose(y.abs()), decompose(x.abs()));
    let steep = y.abs() > x.abs();
    let a = correctly_rounded(|w| {
        // t = |y/x| (or |x/y| when steeper than 45°) in fixed point; its truncation is one unit.
        let (num, den, shift) = if steep { (mx, my, ex - ey) } else { (my, mx, ey - ex) };
        let scale = w as i64 + shift;
        let t = if scale >= 0 { (BigInt::from(num) << (scale as u64)) / BigInt::from(den) } else { BigInt::from(num) / (BigInt::from(den) << ((-scale) as u64)) };
        let (at, err) = atan_fixed(t, w);
        let mut v = if steep { (pi_fixed(w) >> 1u32) - at } else { at };
        if x < 0.0 {
            v = pi_fixed(w) - v;
        }
        (v, err + 4)
    });
    if y < 0.0 {
        -a
    } else {
        a
    }
}

/// ln 2 · 2^w (ln 2 = 2 atanh(1/3); off by a few units).
fn ln2_fixed(w: u64) -> BigInt {
    let g = w + 32;
    // atanh(1/3) = Σ 1 / ((2k+1) 3^(2k+1))
    let mut power = (BigInt::one() << g) / BigInt::from(3);
    let mut sum = BigInt::zero();
    let mut k = 0u64;
    while !power.is_zero() {
        sum += &power / BigInt::from(2 * k + 1);
        power /= BigInt::from(9);
        k += 1;
    }
    (sum << 1u32) >> 32u32
}

/// ln(x) · 2^w for a finite x > 0, and its error bound in units: x = m · 2^e with m in [1, 2),
/// ln x = e ln 2 + 2 atanh((m − 1) / (m + 1)).
fn ln_fixed(x: f64, w: u64) -> (BigInt, BigInt) {
    let (m, e) = decompose(x);
    // x = m · 2^e with a 53-bit integer m: write it as (m / 2^52) · 2^(e + 52), m / 2^52 in [1, 2) (normal x).
    let bits = 64 - (m as u64).leading_zeros() as i64; // 53 for normal numbers
    let k = e + bits - 1;
    let one = BigInt::one() << w;
    let mf = BigInt::from(m) << w >> ((bits - 1) as u64); // m / 2^(bits−1) in fixed point, exact
    let t = ((&mf - &one) << w) / (&mf + &one);
    let t2 = (&t * &t) >> w;
    let mut power = t.clone();
    let mut sum = BigInt::zero();
    let mut j = 0u64;
    while !power.is_zero() {
        sum += &power / BigInt::from(2 * j + 1);
        power = (&power * &t2) >> w;
        j += 1;
    }
    let ln = (sum << 1u32) + ln2_fixed(w) * BigInt::from(k);
    (ln, BigInt::from(4 * j + 8 + 4 * k.unsigned_abs()))
}

/// exp(z) · 2^w for z given as z · 2^w, and its error bound, given z's own error bound `ez` (in units):
/// z = n ln 2 + r, exp(r) by its series, shifted by n.
fn exp_fixed(z: &BigInt, ez: &BigInt, w: u64) -> (BigInt, BigInt) {
    let g = w + 64;
    let zg: BigInt = z << 64u32;
    let l2 = ln2_fixed(g);
    let n = div_floor(&zg, &l2);
    let r = &zg - &n * &l2; // in [0, ln 2)
    let one = BigInt::one() << g;
    let mut term = one.clone();
    let mut sum = one;
    let mut k = 1u64;
    while !term.is_zero() {
        term = ((&term * &r) >> g) / BigInt::from(k);
        sum += &term;
        k += 1;
    }
    let n = i64::try_from(&n).expect("jsmath: exponent out of range");
    // Back to w bits, times 2^n.
    let shift = 64 - n;
    let v: BigInt = if shift >= 0 { sum >> (shift as u64) } else { sum << ((-shift) as u64) };
    // exp's relative error is about z's absolute error (plus the series' few units).
    let series = BigInt::from(k + 2) << ((-shift).max(0) as u64);
    let err = ((&v * (ez + 2)) >> w) + 4 + series;
    (v, err)
}

/// `Math.exp(x)`, correctly rounded (finite results in the normal range; others go to Rust's `exp`).
pub fn exp(x: f64) -> f64 {
    if x == 0.0 {
        return 1.0;
    }
    let approx = x.exp();
    if !x.is_finite() || !(approx > 1e-300 && approx < 1e300) {
        return approx;
    }
    let (m, e) = decompose(x);
    correctly_rounded(|w| {
        let scale = w as i64 + e;
        let z = if scale >= 0 { BigInt::from(m) << (scale as u64) } else { div_floor(&BigInt::from(m), &(BigInt::one() << ((-scale) as u64))) };
        exp_fixed(&z, &BigInt::one(), w)
    })
}

/// `Math.pow(x, y)` (`x ** y`) for x ≥ 0 and finite arguments, correctly rounded; other cases go to Rust's `powf`
/// (the flyers' filters never give them).
pub fn pow(x: f64, y: f64) -> f64 {
    if y == 0.0 {
        return 1.0;
    }
    if !x.is_finite() || !y.is_finite() || x < 0.0 || x.is_nan() || y.is_nan() {
        return x.powf(y);
    }
    if x == 0.0 {
        return if y > 0.0 { 0.0 } else { f64::INFINITY };
    }
    if x == 1.0 {
        return 1.0;
    }
    // Exact cases: a power of two to an integer, and small integer powers (one rounding, like a product).
    if y == 1.0 {
        return x;
    }
    if y == 2.0 {
        return x * x;
    }
    // Too big or too small for a normal result: leave it to powf.
    let approx = x.powf(y);
    if !(approx > 1e-300 && approx < 1e300) {
        return approx;
    }
    let (my, ey) = decompose(y);
    correctly_rounded(|w| {
        // z = y · ln x, with y exact as my · 2^ey.
        let (ln, eln) = ln_fixed(x, w + 64);
        let prod = ln * BigInt::from(my);
        let err = eln * BigInt::from(my.unsigned_abs()) + 1;
        let (z, ez) = if ey >= 0 { (prod << (ey as u64), err << (ey as u64)) } else { (div_floor(&prod, &(BigInt::one() << ((-ey) as u64))), (err >> ((-ey) as u64)) + 1) };
        // Back from w + 64 to w bits.
        let z = div_floor(&z, &(BigInt::one() << 64u32));
        let ez = (ez >> 64u32) + 1;
        exp_fixed(&z, &ez, w)
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pi_is_right() {
        // π's first 128 bits after the point: 243F6A8885A308D313198A2E03707344.
        let p = pi_fixed(128);
        assert_eq!(format!("{:x}", p), "3243f6a8885a308d313198a2e03707344");
    }

    /// Values from WebView2 159 (the browser the traces come from) and correct rounding.
    #[test]
    fn matches_the_browser() {
        let a = |i: f64| (std::f64::consts::PI * i) / 18.0 - std::f64::consts::PI / 2.0;
        assert_eq!(sin(a(21.0)), 0.8660254037844385); // fdlibm: 0.8660254037844386
        assert_eq!(sin(a(15.0)), 0.8660254037844385);
        assert_eq!(cos(0.0), 1.0);
        assert_eq!(sin(-0.0).to_bits(), (-0.0f64).to_bits());
        assert_eq!(sin(std::f64::consts::PI), 1.2246467991473532e-16);
        assert_eq!(cos(std::f64::consts::FRAC_PI_2), 6.123233995736766e-17);
        // Rotations from the core set (konva.rs tests): 7.5° and −12°.
        let r = 7.5f64 * std::f64::consts::PI / 180.0;
        assert_eq!((cos(r), sin(r)), (0.9914448613738104, 0.13052619222005157));
        // Glyph angles from the arc flyer's trace (core flyer 28: Konva TextPath, atan2 of point differences).
        assert_eq!(atan2(1.0, 1.0), std::f64::consts::FRAC_PI_4);
        assert_eq!(atan2(-1.0, -1.0), -3.0 * std::f64::consts::FRAC_PI_4);
        assert_eq!(atan2(-0.0, 1.0).to_bits(), (-0.0f64).to_bits());
        assert_eq!(atan2(0.0, -1.0), std::f64::consts::PI);
    }

    #[test]
    fn exp_is_close_to_fdlibm() {
        assert_eq!(exp(1.0), std::f64::consts::E);
        assert_eq!(exp(std::f64::consts::LN_2), 2.0);
        let mut x = -40.0;
        while x < 40.0 {
            let (ours, theirs) = (exp(x), libm::exp(x));
            let d = (ours.to_bits() as i64 - theirs.to_bits() as i64).abs();
            assert!(d <= 1, "exp({x}): {ours} vs {theirs}");
            x += 0.0371;
        }
    }

    #[test]
    fn pow_is_right() {
        assert_eq!(pow(2.0, 0.5), std::f64::consts::SQRT_2);
        assert_eq!(pow(2.0, -1.0), 0.5);
        assert_eq!(pow(2.0, 10.0), 1024.0);
        assert_eq!(pow(0.25, 0.5), 0.5);
        assert_eq!(pow(10.0, 3.0), 1000.0);
        assert_eq!(pow(0.5, 3.0), 0.125);
        let mut x = 0.01;
        while x < 3.0 {
            for y in [0.3, 0.45, 0.8, 1.7, 2.2, -0.6] {
                let (ours, theirs) = (pow(x, y), libm::pow(x, y));
                let d = (ours.to_bits() as i64 - theirs.to_bits() as i64).abs();
                assert!(d <= 1, "{x} ** {y}: {ours} vs {theirs}");
            }
            x += 0.0173;
        }
    }

    #[test]
    fn atan2_close_to_fdlibm() {
        let mut y = -7.0;
        while y < 7.0 {
            let mut x = -7.0;
            while x < 7.0 {
                let (ours, theirs) = (atan2(y, x), libm::atan2(y, x));
                let d = (ours.to_bits() as i64 - theirs.to_bits() as i64).abs();
                assert!(d <= 1, "{y} {x}: {ours} vs {theirs}");
                x += 0.173;
            }
            y += 0.191;
        }
    }

    /// Agrees with fdlibm to within one unit everywhere (fdlibm is under one unit off), over many arguments.
    #[test]
    fn close_to_fdlibm() {
        let mut x = -40.0;
        while x < 40.0 {
            for (ours, theirs) in [(sin(x), libm::sin(x)), (cos(x), libm::cos(x))] {
                let d = (ours.to_bits() as i64 - theirs.to_bits() as i64).abs();
                assert!(d <= 1, "{x}: {ours} vs {theirs}");
            }
            x += 0.0137;
        }
    }
}
