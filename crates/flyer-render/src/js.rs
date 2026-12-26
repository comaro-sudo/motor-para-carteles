//! JavaScript behaviour the ported code depends on, so strings and lengths come out as in the browser.

use unicode_segmentation::UnicodeSegmentation;

/// `String(n)` for a finite number (ECMAScript Number::toString): the shortest digits that round-trip, plain
/// notation for 1e-6 ≤ |n| < 1e21, exponent notation (`1.5e-7`, `1e+21`) outside.
pub fn number_to_string(n: f64) -> String {
    if n == 0.0 {
        return "0".into();
    }
    if !n.is_finite() {
        return if n.is_nan() { "NaN".into() } else if n > 0.0 { "Infinity".into() } else { "-Infinity".into() };
    }
    let a = n.abs();
    if (1e-6..1e21).contains(&a) {
        // Rust's Display prints the same shortest round-trip digits, positionally.
        return format!("{n}");
    }
    // `{:e}` gives "1.5e-7" / "1e21"; JS writes a sign on the exponent.
    let s = format!("{n:e}");
    match s.split_once('e') {
        Some((m, e)) if !e.starts_with('-') => format!("{m}e+{e}"),
        _ => s,
    }
}

/// ECMAScript WhiteSpace and LineTerminator (what `trim` removes): Unicode White_Space without U+0085, plus U+FEFF.
pub fn is_whitespace(c: char) -> bool {
    (c.is_whitespace() && c != '\u{85}') || c == '\u{feff}'
}

pub fn trim(s: &str) -> &str {
    s.trim_matches(is_whitespace)
}

pub fn trim_end(s: &str) -> &str {
    s.trim_end_matches(is_whitespace)
}

/// Konva's `stringToArray`: one entry per grapheme (`Intl.Segmenter`, granularity grapheme).
pub fn graphemes(s: &str) -> Vec<&str> {
    s.graphemes(true).collect()
}

/// `s.length` (UTF-16 code units).
pub fn utf16_len(s: &str) -> usize {
    s.encode_utf16().count()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn numbers_print_like_javascript() {
        // Font sizes from the traces.
        assert_eq!(number_to_string(116.63999999999999), "116.63999999999999");
        assert_eq!(number_to_string(0.108 * 1080.0 * 0.4), (0.108f64 * 1080.0 * 0.4).to_string());
        assert_eq!(number_to_string(44.84340349997629), "44.84340349997629");
        assert_eq!(number_to_string(31.104), "31.104");
        assert_eq!(number_to_string(100.0), "100");
        assert_eq!(number_to_string(-2.5), "-2.5");
        assert_eq!(number_to_string(1.5e-7), "1.5e-7");
        assert_eq!(number_to_string(1e21), "1e+21");
        assert_eq!(number_to_string(0.000001), "0.000001");
    }

    #[test]
    fn trims_and_splits_like_javascript() {
        assert_eq!(trim("\u{feff} a \u{a0}"), "a");
        assert_eq!(trim_end("a\u{85}"), "a\u{85}");
        assert_eq!(graphemes("Ölé 東京 🇲🇽"), ["Ö", "l", "é", " ", "東", "京", " ", "🇲🇽"]);
        assert_eq!(utf16_len("a🇲🇽"), 5);
    }
}
