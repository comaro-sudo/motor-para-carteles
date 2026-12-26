//! Call streams in the recorded-trace format of scripts/bench/n1-replay.mjs, and the check of flyer-render-plan.md
//! §3: the renderer's calls against the browser's, call by call, to the first one that differs.
//!
//! A stream is a list of calls: `[canvas id, name, args…]`, `["canvas", id, w, h, pixels]` for a canvas first used,
//! `[-1, "addColorStop", gradient id, offset, colour]`. The comparison:
//! - skips `check` calls (the CHECKS=1 pixel hashes), which only the recorder makes;
//! - matches canvases by the order they first appear and gradients by the order they are made, so the two sides may
//!   number them differently;
//! - compares numbers by value, bit for bit (the trace's JSON keeps every double exactly; JSON can't hold -0, so
//!   -0 equals 0), strings and bitmap names exactly;
//! - compares measureText's recorded width too, so a width that differs names its call;
//! - leaves out the calls on canvases that don't make the picture (`not_drawing`): Konva's hit canvases (for
//!   pointer events; filled with random colours, so never the same twice) and the previous render's destroyed
//!   layer, whose pending draw clears its 0×0 canvases at the start of the next render.

use serde_json::Value;
use std::collections::{HashMap, HashSet};

/// Where two streams first differ.
#[derive(Debug)]
pub struct Difference {
    /// Index of the call in each stream (counting every call, `check` ones included), `None` past the end.
    pub ours: Option<usize>,
    pub theirs: Option<usize>,
    /// The two calls, `Value::Null` past the end.
    pub our_call: Value,
    pub their_call: Value,
    /// Calls compared equal before this one (without `check`s).
    pub same: usize,
}

impl Difference {
    pub fn to_json(&self) -> Value {
        serde_json::json!({ "ours": self.ours, "theirs": self.theirs, "same": self.same, "ourCall": self.our_call, "theirCall": self.their_call })
    }
}

/// Numbering of canvases or gradients by first appearance.
#[derive(Default)]
struct Ids {
    map: HashMap<i64, i64>,
}

impl Ids {
    fn of(&mut self, id: i64) -> i64 {
        let n = self.map.len() as i64;
        *self.map.entry(id).or_insert(n)
    }
}

/// One side's numbering while walking its stream.
#[derive(Default)]
struct Side {
    canvases: Ids,
    grads: Ids,
}

impl Side {
    /// The call with canvas and gradient ids replaced by their order numbers.
    fn normalize(&mut self, call: &[Value]) -> Vec<Value> {
        let mut out: Vec<Value> = call.to_vec();
        if out.first().and_then(Value::as_str) == Some("canvas") {
            if let Some(id) = out.get(1).and_then(Value::as_i64) {
                out[1] = self.canvases.of(id).into();
            }
            // The 5th field is the blob index of a canvas's earlier pixels: blob numbers differ per side, only
            // whether there are pixels counts.
            if let Some(v) = out.get_mut(4) {
                *v = Value::Bool(!v.is_null());
            }
            return out;
        }
        let name = out.get(1).and_then(Value::as_str).unwrap_or("").to_string();
        if let Some(id) = out.first().and_then(Value::as_i64) {
            if id >= 0 {
                out[0] = self.canvases.of(id).into();
            }
        }
        if name == "addColorStop" {
            if let Some(g) = out.get(2).and_then(Value::as_i64) {
                out[2] = self.grads.of(g).into();
            }
        }
        for v in out.iter_mut().skip(2) {
            self.normalize_arg(v);
        }
        out
    }

    fn normalize_arg(&mut self, v: &mut Value) {
        if let Value::Object(o) = v {
            if let Some(c) = o.get("canvas").and_then(Value::as_i64) {
                o.insert("canvas".into(), self.canvases.of(c).into());
            }
            for k in ["grad", "gradId"] {
                if let Some(g) = o.get(k).and_then(Value::as_i64) {
                    o.insert(k.into(), self.grads.of(g).into());
                }
            }
            // putImageData pixels are compared by content elsewhere (the blob numbers differ per side).
            if o.contains_key("imagedata") {
                o.insert("imagedata".into(), Value::Null);
            }
        }
    }
}

/// True if two JSON values are the same call argument (numbers bit for bit, -0 = 0).
pub fn same_value(a: &Value, b: &Value) -> bool {
    match (a, b) {
        (Value::Number(x), Value::Number(y)) => {
            let (x, y) = (x.as_f64().unwrap_or(f64::NAN), y.as_f64().unwrap_or(f64::NAN));
            x.to_bits() == y.to_bits() || (x == 0.0 && y == 0.0)
        }
        (Value::Array(x), Value::Array(y)) => x.len() == y.len() && x.iter().zip(y).all(|(p, q)| same_value(p, q)),
        (Value::Object(x), Value::Object(y)) => x.len() == y.len() && x.iter().all(|(k, p)| y.get(k).is_some_and(|q| same_value(p, q))),
        _ => a == b,
    }
}

fn is_check(call: &Value) -> bool {
    call.get(1).and_then(Value::as_str) == Some("check")
}

/// The canvas a call is on (`["canvas", id, …]` declares `id`); `None` for gradient stops.
fn canvas_of(call: &Value) -> Option<i64> {
    let a = call.as_array()?;
    if a.first().and_then(Value::as_str) == Some("canvas") {
        return a.get(1).and_then(Value::as_i64);
    }
    a.first().and_then(Value::as_i64).filter(|&id| id >= 0)
}

/// Canvases whose calls don't make the picture:
/// - Konva's hit canvases: `HitCanvas` sets `imageSmoothingEnabled = false` right after getting its context, which
///   a `SceneCanvas` never does (Konva 10.9.1 `Canvas.js`); they are never drawn onto another canvas;
/// - a 0×0 canvas that is only cleared, never given a context in the stream: the previous render's layer, destroyed,
///   whose queued `batchDraw` runs at the start of this one.
pub fn not_drawing(calls: &[Value]) -> HashSet<i64> {
    let mut by: HashMap<i64, Vec<&Value>> = HashMap::new();
    let mut order = vec![];
    for c in calls.iter().filter(|c| !is_check(c)) {
        if let Some(id) = canvas_of(c) {
            by.entry(id).or_insert_with(|| {
                order.push(id);
                vec![]
            }).push(c);
        }
    }
    let mut out = HashSet::new();
    for id in order {
        let ops = &by[&id];
        let name = |c: &Value| c.get(1).and_then(Value::as_str).map(str::to_string);
        let gi = ops.iter().position(|c| name(c).as_deref() == Some("getContext"));
        if let Some(g) = gi {
            let next = ops.get(g + 1);
            if next.is_some_and(|c| name(c).as_deref() == Some("set") && c[2] == "imageSmoothingEnabled" && c[3] == false) {
                out.insert(id);
            }
        } else if ops[0][0] == "canvas" && ops[0][2] == 0 && ops[0][3] == 0 && ops.get(1).is_some_and(|c| name(c).as_deref() == Some("clearRect")) {
            out.insert(id);
        }
    }
    out
}

/// The first call where `ours` and `theirs` differ, or `None` if they are the same stream.
pub fn first_difference(ours: &[Value], theirs: &[Value]) -> Option<Difference> {
    let (mut a, mut b) = (Side::default(), Side::default());
    let (mut i, mut j, mut same) = (0, 0, 0);
    let (skip_a, skip_b) = (not_drawing(ours), not_drawing(theirs));
    let skip = |c: &Value, set: &HashSet<i64>| is_check(c) || canvas_of(c).is_some_and(|id| set.contains(&id));
    loop {
        while i < ours.len() && skip(&ours[i], &skip_a) {
            i += 1;
        }
        while j < theirs.len() && skip(&theirs[j], &skip_b) {
            j += 1;
        }
        match (ours.get(i), theirs.get(j)) {
            (None, None) => return None,
            (x, y) => {
                let equal = match (x, y) {
                    (Some(x), Some(y)) => {
                        let (nx, ny) = (a.normalize(x.as_array().map(Vec::as_slice).unwrap_or(&[])), b.normalize(y.as_array().map(Vec::as_slice).unwrap_or(&[])));
                        same_value(&Value::Array(nx), &Value::Array(ny))
                    }
                    _ => false,
                };
                if !equal {
                    return Some(Difference {
                        ours: x.map(|_| i),
                        theirs: y.map(|_| j),
                        our_call: x.cloned().unwrap_or(Value::Null),
                        their_call: y.cloned().unwrap_or(Value::Null),
                        same,
                    });
                }
            }
        }
        i += 1;
        j += 1;
        same += 1;
    }
}

/// A recorded trace: its calls and binary arguments (putImageData pixels, canvases' earlier pixels).
pub struct Trace {
    pub calls: Vec<Value>,
    pub blobs: Vec<Vec<u8>>,
}

/// Reads `flyer-XX.json` as n1-replay.mjs writes it.
pub fn load_trace(file: &std::path::Path) -> Result<Trace, String> {
    let text = std::fs::read_to_string(file).map_err(|e| format!("{}: {e}", file.display()))?;
    let mut t: Value = serde_json::from_str(&text).map_err(|e| format!("{}: {e}", file.display()))?;
    let calls = match t["ops"].take() {
        Value::Array(a) => a,
        _ => return Err(format!("{}: no ops", file.display())),
    };
    let blobs = t["blobs"].as_array().map(|b| b.iter().map(|x| base64_decode(x.as_str().unwrap_or(""))).collect()).unwrap_or_default();
    Ok(Trace { calls, blobs })
}

/// The bitmap names a stream draws (`{"bitmap": name}` arguments).
pub fn bitmaps(calls: &[Value]) -> std::collections::BTreeSet<String> {
    calls
        .iter()
        .filter_map(Value::as_array)
        .flat_map(|c| c.iter().skip(2))
        .filter_map(|v| v.get("bitmap").and_then(Value::as_str).map(str::to_string))
        .collect()
}

pub fn base64_decode(s: &str) -> Vec<u8> {
    let mut t = [255u8; 256];
    for (i, c) in b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/".iter().enumerate() {
        t[*c as usize] = i as u8;
    }
    let mut out = Vec::with_capacity(s.len() * 3 / 4);
    let (mut acc, mut bits) = (0u32, 0);
    for &c in s.as_bytes() {
        let v = t[c as usize];
        if v == 255 {
            continue;
        }
        acc = (acc << 6) | v as u32;
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            out.push((acc >> bits) as u8);
        }
    }
    out
}

/// The pixels of each `putImageData`, in order (the argument's blob).
fn puts<'a>(calls: &[Value], blobs: &'a [Vec<u8>]) -> Vec<&'a [u8]> {
    calls
        .iter()
        .filter(|c| c.get(1).and_then(Value::as_str) == Some("putImageData"))
        .filter_map(|c| c.get(2)?.get("imagedata")?.as_u64())
        .map(|b| blobs.get(b as usize).map(Vec::as_slice).unwrap_or(&[]))
        .collect()
}

/// The first `putImageData` whose pixels differ from the browser's (the call check compares only that there are
/// pixels): its number among the puts, how many bytes differ and by how much at most.
pub fn first_put_difference(ours: &[Value], our_blobs: &[Vec<u8>], theirs: &[Value], their_blobs: &[Vec<u8>]) -> Option<Value> {
    let (a, b) = (puts(ours, our_blobs), puts(theirs, their_blobs));
    for (i, (p, q)) in a.iter().zip(&b).enumerate() {
        if p != q {
            let (mut n, mut max) = (0usize, 0u8);
            for (x, y) in p.iter().zip(q.iter()) {
                if x != y {
                    n += 1;
                    max = max.max(x.abs_diff(*y));
                }
            }
            return Some(serde_json::json!({ "put": i, "bytes": p.len(), "theirBytes": q.len(), "differ": n, "maxDiff": max }));
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn s(v: Value) -> Vec<Value> {
        v.as_array().unwrap().clone()
    }

    #[test]
    fn same_stream_with_other_ids_and_checks() {
        let theirs = s(json!([["canvas", 7, 10, 10, null], [7, "check", 1], [7, "createLinearGradient", 0, 0, 1, 1, { "gradId": 4 }],
            [-1, "addColorStop", 4, 0, "red"], [7, "set", "fillStyle", { "grad": 4 }], [7, "fillRect", 0, 0, 10, 10], [7, "check", 2], [7, "final"]]));
        let ours = s(json!([["canvas", 0, 10, 10, null], [0, "createLinearGradient", 0, 0, 1.0, 1, { "gradId": 0 }],
            [-1, "addColorStop", 0, 0.0, "red"], [0, "set", "fillStyle", { "grad": 0 }], [0, "fillRect", -0.0, 0, 10, 10], [0, "final"]]));
        assert!(first_difference(&ours, &theirs).is_none());
    }

    #[test]
    fn names_the_first_difference() {
        let theirs = s(json!([["canvas", 3, 0, 0, null], [3, "translate", 0, 168.2639999999999], [3, "save"]]));
        let ours = s(json!([["canvas", 0, 0, 0, null], [0, "translate", 0, 168.264], [0, "save"]]));
        let d = first_difference(&ours, &theirs).unwrap();
        assert_eq!((d.ours, d.theirs, d.same), (Some(1), Some(1), 1));
        // A shorter stream differs where it ends.
        let d = first_difference(&ours[..1], &theirs).unwrap();
        assert_eq!((d.ours, d.theirs, d.same), (None, Some(1), 1));
        // Canvases are matched by order: a call on the other canvas differs.
        let theirs = s(json!([["canvas", 3, 0, 0, null], ["canvas", 4, 0, 0, null], [3, "save"]]));
        let ours = s(json!([["canvas", 0, 0, 0, null], ["canvas", 1, 0, 0, null], [1, "save"]]));
        assert_eq!(first_difference(&ours, &theirs).unwrap().ours, Some(2));
    }

    #[test]
    fn hit_canvases_and_stray_clears_are_left_out() {
        let theirs = s(json!([["canvas", 9, 0, 0, null], [9, "clearRect", 0, 0, 0, 0],
            ["canvas", 10, 300, 150, 0], [10, "getContext", 300, 150, "{}"], [10, "set", "imageSmoothingEnabled", false], [10, "fill"],
            ["canvas", 11, 300, 150, 1], [11, "getContext", 300, 150, "{}"], [11, "size", "width", 0], [10, "set", "fillStyle", "#d8b77b"], [11, "save"]]));
        let ours = s(json!([["canvas", 0, 300, 150, 0], [0, "getContext", 300, 150, "{}"], [0, "size", "width", 0], [0, "save"]]));
        assert!(first_difference(&ours, &theirs).is_none());
        assert_eq!(not_drawing(&theirs), [9, 10].into_iter().collect());
    }

    #[test]
    fn measured_widths_compare() {
        let theirs = s(json!([[0, "measureText", "BRAILLE", { "width": 101.5 }]]));
        let ours = s(json!([[0, "measureText", "BRAILLE", { "width": 101.50000000000001 }]]));
        assert!(first_difference(&ours, &theirs).is_some());
    }
}
