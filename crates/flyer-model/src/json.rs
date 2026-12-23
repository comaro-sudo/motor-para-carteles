//! JSON the way JavaScript does it, so the Rust model writes the same bytes as `JSON.stringify` in the app:
//! - numbers are f64, parsed with correct rounding and written like `Number.prototype.toString`;
//! - objects keep JavaScript's key order: array-index keys ("0", "17") first in ascending order, then the other
//!   keys in the order they were first added (a repeated key keeps its first place, like `JSON.parse`);
//! - strings are escaped like `JSON.stringify` (ES2019).
//!
//! Strings with lone surrogates (possible in JavaScript, not in Rust) are refused, so the caller falls back to
//! the TypeScript path.

use indexmap::IndexMap;

#[derive(Clone, Debug, PartialEq)]
pub enum Value {
    Null,
    Bool(bool),
    Num(f64),
    Str(String),
    Arr(Vec<Value>),
    Obj(Obj),
}

/// An object with JavaScript's property order.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Obj {
    map: IndexMap<String, Value>,
    /// How many array-index keys sit at the front.
    index_keys: usize,
}

/// `"0"`, `"17"`, … up to 2³² − 2, written canonically (no sign, no leading zero).
fn array_index(k: &str) -> Option<u32> {
    if k.is_empty() || k.len() > 10 || (k.len() > 1 && k.starts_with('0')) || !k.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    let n: u64 = k.parse().ok()?;
    (n < u32::MAX as u64).then_some(n as u32)
}

impl Obj {
    pub fn new() -> Self {
        Self::default()
    }
    pub fn get(&self, k: &str) -> Option<&Value> {
        self.map.get(k)
    }
    pub fn get_mut(&mut self, k: &str) -> Option<&mut Value> {
        self.map.get_mut(k)
    }
    pub fn contains(&self, k: &str) -> bool {
        self.map.contains_key(k)
    }
    pub fn len(&self) -> usize {
        self.map.len()
    }
    pub fn is_empty(&self) -> bool {
        self.map.is_empty()
    }
    /// `o[k] = v`: an existing key keeps its place; a new one goes where JavaScript would put it.
    pub fn set(&mut self, k: impl Into<String>, v: Value) {
        let k = k.into();
        if let Some(slot) = self.map.get_mut(&k) {
            *slot = v;
            return;
        }
        match array_index(&k) {
            Some(n) => {
                let at = self.map.keys().take(self.index_keys).position(|e| array_index(e).unwrap() > n).unwrap_or(self.index_keys);
                self.map.shift_insert(at, k, v);
                self.index_keys += 1;
            }
            None => {
                self.map.insert(k, v);
            }
        }
    }
    /// `delete o[k]`.
    pub fn remove(&mut self, k: &str) -> Option<Value> {
        let v = self.map.shift_remove(k);
        if v.is_some() && array_index(k).is_some() {
            self.index_keys -= 1;
        }
        v
    }
    /// Keys and values in JavaScript's order (`Object.entries`).
    pub fn iter(&self) -> impl Iterator<Item = (&String, &Value)> {
        self.map.iter()
    }
    /// `{ ...self, ...other }`.
    pub fn spread(&mut self, other: &Obj) {
        for (k, v) in other.iter() {
            self.set(k.clone(), v.clone());
        }
    }
}

impl Value {
    pub fn as_obj(&self) -> Option<&Obj> {
        match self {
            Value::Obj(o) => Some(o),
            _ => None,
        }
    }
    pub fn as_str(&self) -> Option<&str> {
        match self {
            Value::Str(s) => Some(s),
            _ => None,
        }
    }
    pub fn as_num(&self) -> Option<f64> {
        match self {
            Value::Num(n) => Some(*n),
            _ => None,
        }
    }
    pub fn as_arr(&self) -> Option<&Vec<Value>> {
        match self {
            Value::Arr(a) => Some(a),
            _ => None,
        }
    }
    /// JavaScript truthiness.
    pub fn truthy(&self) -> bool {
        match self {
            Value::Null => false,
            Value::Bool(b) => *b,
            Value::Num(n) => *n != 0.0 && !n.is_nan(),
            Value::Str(s) => !s.is_empty(),
            Value::Arr(_) | Value::Obj(_) => true,
        }
    }
}

// --- Parse ---------------------------------------------------------------------------------------------------

#[derive(Debug, PartialEq)]
pub enum ParseError {
    Syntax(usize),
    /// A lone surrogate: fine in JavaScript, not representable here.
    LoneSurrogate,
}

pub fn parse(s: &str) -> Result<Value, ParseError> {
    let mut p = Parser { b: s.as_bytes(), i: 0, s };
    p.ws();
    let v = p.value(0)?;
    p.ws();
    if p.i != p.b.len() {
        return Err(ParseError::Syntax(p.i));
    }
    Ok(v)
}

struct Parser<'a> {
    b: &'a [u8],
    i: usize,
    s: &'a str,
}

impl Parser<'_> {
    fn ws(&mut self) {
        while self.i < self.b.len() && matches!(self.b[self.i], b' ' | b'\t' | b'\n' | b'\r') {
            self.i += 1;
        }
    }
    fn err<T>(&self) -> Result<T, ParseError> {
        Err(ParseError::Syntax(self.i))
    }
    fn lit(&mut self, word: &str, v: Value) -> Result<Value, ParseError> {
        if self.b[self.i..].starts_with(word.as_bytes()) {
            self.i += word.len();
            Ok(v)
        } else {
            self.err()
        }
    }
    fn value(&mut self, depth: usize) -> Result<Value, ParseError> {
        if depth > 512 || self.i >= self.b.len() {
            return self.err();
        }
        match self.b[self.i] {
            b'{' => {
                self.i += 1;
                let mut o = Obj::new();
                self.ws();
                if self.b.get(self.i) == Some(&b'}') {
                    self.i += 1;
                    return Ok(Value::Obj(o));
                }
                loop {
                    self.ws();
                    if self.b.get(self.i) != Some(&b'"') {
                        return self.err();
                    }
                    let k = self.string()?;
                    self.ws();
                    if self.b.get(self.i) != Some(&b':') {
                        return self.err();
                    }
                    self.i += 1;
                    self.ws();
                    let v = self.value(depth + 1)?;
                    o.set(k, v);
                    self.ws();
                    match self.b.get(self.i) {
                        Some(b',') => self.i += 1,
                        Some(b'}') => {
                            self.i += 1;
                            return Ok(Value::Obj(o));
                        }
                        _ => return self.err(),
                    }
                }
            }
            b'[' => {
                self.i += 1;
                let mut a = Vec::new();
                self.ws();
                if self.b.get(self.i) == Some(&b']') {
                    self.i += 1;
                    return Ok(Value::Arr(a));
                }
                loop {
                    self.ws();
                    a.push(self.value(depth + 1)?);
                    self.ws();
                    match self.b.get(self.i) {
                        Some(b',') => self.i += 1,
                        Some(b']') => {
                            self.i += 1;
                            return Ok(Value::Arr(a));
                        }
                        _ => return self.err(),
                    }
                }
            }
            b'"' => Ok(Value::Str(self.string()?)),
            b't' => self.lit("true", Value::Bool(true)),
            b'f' => self.lit("false", Value::Bool(false)),
            b'n' => self.lit("null", Value::Null),
            b'-' | b'0'..=b'9' => self.number(),
            _ => self.err(),
        }
    }
    fn number(&mut self) -> Result<Value, ParseError> {
        let start = self.i;
        let b = self.b;
        if b.get(self.i) == Some(&b'-') {
            self.i += 1;
        }
        match b.get(self.i) {
            Some(b'0') => self.i += 1,
            Some(b'1'..=b'9') => {
                while matches!(b.get(self.i), Some(b'0'..=b'9')) {
                    self.i += 1;
                }
            }
            _ => return self.err(),
        }
        if b.get(self.i) == Some(&b'.') {
            self.i += 1;
            if !matches!(b.get(self.i), Some(b'0'..=b'9')) {
                return self.err();
            }
            while matches!(b.get(self.i), Some(b'0'..=b'9')) {
                self.i += 1;
            }
        }
        if matches!(b.get(self.i), Some(b'e' | b'E')) {
            self.i += 1;
            if matches!(b.get(self.i), Some(b'+' | b'-')) {
                self.i += 1;
            }
            if !matches!(b.get(self.i), Some(b'0'..=b'9')) {
                return self.err();
            }
            while matches!(b.get(self.i), Some(b'0'..=b'9')) {
                self.i += 1;
            }
        }
        // Rust's parse is correctly rounded, like JavaScript's.
        self.s[start..self.i].parse::<f64>().map(Value::Num).map_err(|_| ParseError::Syntax(start))
    }
    fn hex4(&mut self) -> Result<u32, ParseError> {
        let h = self.b.get(self.i..self.i + 4).ok_or(ParseError::Syntax(self.i))?;
        let s = std::str::from_utf8(h).map_err(|_| ParseError::Syntax(self.i))?;
        let n = u32::from_str_radix(s, 16).map_err(|_| ParseError::Syntax(self.i))?;
        self.i += 4;
        Ok(n)
    }
    fn string(&mut self) -> Result<String, ParseError> {
        self.i += 1; // opening quote
        let mut out = String::new();
        loop {
            let start = self.i;
            while self.i < self.b.len() && self.b[self.i] != b'"' && self.b[self.i] != b'\\' && self.b[self.i] >= 0x20 {
                self.i += 1;
            }
            out.push_str(&self.s[start..self.i]);
            match self.b.get(self.i) {
                Some(b'"') => {
                    self.i += 1;
                    return Ok(out);
                }
                Some(b'\\') => {
                    self.i += 1;
                    let c = *self.b.get(self.i).ok_or(ParseError::Syntax(self.i))?;
                    self.i += 1;
                    match c {
                        b'"' => out.push('"'),
                        b'\\' => out.push('\\'),
                        b'/' => out.push('/'),
                        b'b' => out.push('\u{8}'),
                        b'f' => out.push('\u{c}'),
                        b'n' => out.push('\n'),
                        b'r' => out.push('\r'),
                        b't' => out.push('\t'),
                        b'u' => {
                            let u = self.hex4()?;
                            if (0xD800..0xDC00).contains(&u) {
                                if self.b.get(self.i..self.i + 2) != Some(b"\\u") {
                                    return Err(ParseError::LoneSurrogate);
                                }
                                self.i += 2;
                                let lo = self.hex4()?;
                                if !(0xDC00..0xE000).contains(&lo) {
                                    return Err(ParseError::LoneSurrogate);
                                }
                                out.push(char::from_u32(0x10000 + ((u - 0xD800) << 10) + (lo - 0xDC00)).unwrap());
                            } else if (0xDC00..0xE000).contains(&u) {
                                return Err(ParseError::LoneSurrogate);
                            } else {
                                out.push(char::from_u32(u).unwrap());
                            }
                        }
                        _ => return Err(ParseError::Syntax(self.i - 1)),
                    }
                }
                _ => return self.err(), // end of input or a raw control character
            }
        }
    }
}

// --- Stringify -----------------------------------------------------------------------------------------------

/// `JSON.stringify(v)`.
pub fn stringify(v: &Value) -> String {
    let mut out = String::new();
    write_value(&mut out, v);
    out
}

fn write_value(out: &mut String, v: &Value) {
    match v {
        Value::Null => out.push_str("null"),
        Value::Bool(b) => out.push_str(if *b { "true" } else { "false" }),
        Value::Num(n) => {
            if n.is_finite() {
                out.push_str(&number_to_string(*n))
            } else {
                out.push_str("null")
            }
        }
        Value::Str(s) => write_str(out, s),
        Value::Arr(a) => {
            out.push('[');
            for (i, x) in a.iter().enumerate() {
                if i > 0 {
                    out.push(',');
                }
                write_value(out, x);
            }
            out.push(']');
        }
        Value::Obj(o) => {
            out.push('{');
            for (i, (k, x)) in o.iter().enumerate() {
                if i > 0 {
                    out.push(',');
                }
                write_str(out, k);
                out.push(':');
                write_value(out, x);
            }
            out.push('}');
        }
    }
}

fn write_str(out: &mut String, s: &str) {
    out.push('"');
    let mut start = 0;
    for (i, c) in s.char_indices() {
        let esc: Option<&str> = match c {
            '"' => Some("\\\""),
            '\\' => Some("\\\\"),
            '\u{8}' => Some("\\b"),
            '\u{c}' => Some("\\f"),
            '\n' => Some("\\n"),
            '\r' => Some("\\r"),
            '\t' => Some("\\t"),
            c if (c as u32) < 0x20 => None,
            _ => continue,
        };
        out.push_str(&s[start..i]);
        match esc {
            Some(e) => out.push_str(e),
            None => out.push_str(&format!("\\u{:04x}", c as u32)),
        }
        start = i + c.len_utf8();
    }
    out.push_str(&s[start..]);
    out.push('"');
}

/// `Number.prototype.toString()` for finite numbers (ECMA-262 Number::toString, radix 10).
pub fn number_to_string(n: f64) -> String {
    if n == 0.0 {
        return "0".into(); // also -0
    }
    if n < 0.0 {
        return format!("-{}", number_to_string(-n));
    }
    let (digits, nexp) = shortest_digits(n);
    let k = digits.len() as i32;
    if k <= nexp && nexp <= 21 {
        format!("{digits}{}", "0".repeat((nexp - k) as usize))
    } else if 0 < nexp && nexp <= 21 {
        format!("{}.{}", &digits[..nexp as usize], &digits[nexp as usize..])
    } else if -6 < nexp && nexp <= 0 {
        format!("0.{}{digits}", "0".repeat((-nexp) as usize))
    } else {
        let e = nexp - 1;
        let sign = if e < 0 { '-' } else { '+' };
        if k == 1 {
            format!("{digits}e{sign}{}", e.abs())
        } else {
            format!("{}.{}e{sign}{}", &digits[..1], &digits[1..], e.abs())
        }
    }
}

/// The shortest digits that read back as `n` and, among those, the closest to it (ECMA-262 Number::toString),
/// with `nexp` = where the decimal point goes (value = 0.digits × 10^nexp). From ryu, which picks the same digits.
fn shortest_digits(n: f64) -> (String, i32) {
    let mut buf = ryu::Buffer::new();
    let s = buf.format_finite(n); // "123.45", "1e21", "1.5e-7", "123456.0"
    let (mant, exp) = match s.split_once('e') {
        Some((m, e)) => (m, e.parse::<i32>().unwrap()),
        None => (s, 0),
    };
    let (int, frac) = mant.split_once('.').unwrap_or((mant, ""));
    let mut digits = format!("{int}{frac}");
    let mut nexp = int.len() as i32 + exp;
    let lead = digits.len() - digits.trim_start_matches('0').len();
    digits.drain(..lead);
    nexp -= lead as i32;
    let trimmed = digits.trim_end_matches('0').len();
    digits.truncate(trimmed);
    (digits, nexp)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn numbers_like_javascript() {
        for (n, s) in [
            (0.0, "0"),
            (-0.0, "0"),
            (1.0, "1"),
            (0.1, "0.1"),
            (1e21, "1e+21"),
            (1e20, "100000000000000000000"),
            (123456789012345680000.0, "123456789012345680000"),
            (0.000001, "0.000001"),
            (0.0000001, "1e-7"),
            (1.5e-7, "1.5e-7"),
            (-2.5, "-2.5"),
            (1.7976931348623157e308, "1.7976931348623157e+308"),
            (5e-324, "5e-324"),
            (0.30000000000000004, "0.30000000000000004"),
            (1440.0 * 0.0375, "54"),
            (23067164714621.312, "23067164714621.312"),
            (1452539866721517.2, "1452539866721517.2"),
            (0.5e-7, "5e-8"),
        ] {
            assert_eq!(number_to_string(n), s, "{n}");
        }
    }

    #[test]
    fn key_order_like_javascript() {
        let v = parse(r#"{"b":1,"2":2,"a":3,"10":4,"1":5,"b":6,"01":7}"#).unwrap();
        assert_eq!(stringify(&v), r#"{"1":5,"2":2,"10":4,"b":6,"a":3,"01":7}"#);
    }

    #[test]
    fn strings_like_javascript() {
        let v = parse(r#"["a\"b\\c\/d\u0001\u001f\b\f\n\r\t\u2028é😀\ud83d\ude00"]"#).unwrap();
        assert_eq!(stringify(&v), "[\"a\\\"b\\\\c/d\\u0001\\u001f\\b\\f\\n\\r\\t\u{2028}é😀😀\"]");
        assert_eq!(parse(r#""\ud83d""#), Err(ParseError::LoneSurrogate));
    }
}
