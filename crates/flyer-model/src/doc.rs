//! `src/model/doc.ts`: reading and writing `.flyer` projects, the same bytes as the TypeScript.
//!
//! Only schema 4 files and well-formed shapes are handled. Anything else returns `Decline`, and the caller runs
//! the TypeScript instead: older files need random ids (`uid()`) for their migration, and errors must carry the
//! same messages, so both stay in one place.

use crate::json::{self, Obj, Value};
use std::collections::HashSet;

pub const SCHEMA_VERSION: f64 = 4.0;

#[derive(Debug, PartialEq)]
pub struct Decline;

fn s(v: &str) -> Value {
    Value::Str(v.into())
}

/// `emptyShow()`, in its key order.
pub fn empty_show() -> Obj {
    let mut o = Obj::new();
    for k in [
        "eventName", "presenter", "date", "doorsTime", "showTime", "ageLimit", "extras", "venue", "room", "address", "city", "state", "headliner",
        "headlinerOrigin", "releaseNote",
    ] {
        o.set(k, s(""));
    }
    o.set("bandLogoId", Value::Null);
    o.set("supportLabel", s(""));
    o.set("support", Value::Arr(vec![]));
    o.set("tickets", s(""));
    o.set("pricePresale", s(""));
    o.set("priceDoor", s(""));
    o.set("freeWithRsvp", Value::Bool(false));
    o.set("photoIds", Value::Arr(vec![]));
    o.set("logoIds", Value::Arr(vec![]));
    o
}

/// `a ?? b` on a property: missing or null gives b.
fn nullish<'a>(o: &'a Obj, k: &str) -> Option<&'a Value> {
    match o.get(k) {
        None | Some(Value::Null) => None,
        v => v,
    }
}

/// `mimeOfDataUrl(src)`.
fn mime_of_data_url(src: Option<&Value>) -> Result<Value, Decline> {
    match src {
        Some(Value::Str(src)) if src.starts_with("data:") => {
            if !src.is_ascii() {
                return Err(Decline); // UTF-16 slicing of non-ASCII text: leave it to the TypeScript
            }
            // src.slice(5, src.indexOf(';')): -1 means "up to the last character".
            let end = match src.find(';') {
                Some(i) => i as isize,
                None => src.len() as isize - 1,
            };
            let m = if end > 5 { &src[5..end as usize] } else { "" };
            Ok(s(if m.is_empty() { "image/png" } else { m }))
        }
        _ => Ok(s("image/jpeg")),
    }
}

/// `normalizeAsset({ ...a, id })`.
fn normalize_asset(a: &Value, id: &str) -> Result<Value, Decline> {
    let mut o = match a {
        Value::Obj(o) => o.clone(),
        // {...null}, {...5}, {...true} add nothing; strings and arrays would spread their items.
        Value::Null | Value::Num(_) | Value::Bool(_) => Obj::new(),
        _ => return Err(Decline),
    };
    o.set("id", s(id));
    let aspect = match o.get("aspect") {
        Some(Value::Num(n)) if *n > 0.0 => *n,
        _ => 1.0,
    };
    let width = match o.get("width") {
        Some(Value::Num(n)) => *n,
        _ => 1000.0,
    };
    let height = match o.get("height") {
        Some(Value::Num(n)) => *n,
        _ => crate::js::round(width * aspect),
    };
    let mime = match nullish(&o, "mime") {
        Some(v) => v.clone(),
        None => mime_of_data_url(o.get("src"))?,
    };
    let name = nullish(&o, "name").cloned().unwrap_or_else(|| s("Image"));
    o.set("aspect", Value::Num(aspect));
    o.set("width", Value::Num(width));
    o.set("height", Value::Num(height));
    o.set("mime", mime);
    o.set("name", name);
    Ok(Value::Obj(o))
}

/// `parseProject(json)` for schema 4 files.
pub fn parse_project(text: &str) -> Result<Value, Decline> {
    let raw = json::parse(text).map_err(|_| Decline)?;
    let Value::Obj(raw) = raw else { return Err(Decline) };
    match raw.get("schemaVersion") {
        Some(Value::Num(v)) if *v == SCHEMA_VERSION => {}
        _ => return Err(Decline), // not a project, newer, or an older version to migrate
    }
    let Some(Value::Obj(show_in)) = raw.get("show") else { return Err(Decline) };
    if !matches!(raw.get("variants"), Some(Value::Arr(_))) {
        return Err(Decline);
    }
    let mut assets = Obj::new();
    match raw.get("assets") {
        None | Some(Value::Null) => {}
        Some(Value::Obj(a)) => {
            for (id, v) in a.iter() {
                assets.set(id.clone(), normalize_asset(v, id)?);
            }
        }
        _ => return Err(Decline),
    }
    let mut show = empty_show();
    show.spread(show_in);
    let mut out = raw.clone();
    out.set("show", Value::Obj(show));
    out.set("assets", Value::Obj(assets));
    Ok(Value::Obj(out))
}

/// An id as `usedAssetIds` sees it: strings count; missing/null/undefined never match; anything else is declined
/// (a number would be looked up as a string key, which this port doesn't copy).
fn id_of(v: Option<&Value>) -> Result<Option<&str>, Decline> {
    match v {
        None | Some(Value::Null) => Ok(None),
        Some(Value::Str(s)) => Ok(Some(s)),
        Some(Value::Bool(false)) => Ok(None),
        _ => Err(Decline),
    }
}

/// `usedAssetIds(show, docs, assets)`. `elements` holds each doc's elements array.
pub fn used_asset_ids(show: &Obj, elements: &[&Value], assets: Option<&Obj>) -> Result<HashSet<String>, Decline> {
    let mut used: HashSet<String> = HashSet::new();
    let list = |k: &str| -> Result<Vec<String>, Decline> {
        match show.get(k) {
            Some(Value::Arr(a)) => a.iter().map(|v| id_of(Some(v)).map(|x| x.map(str::to_string))).filter_map(|r| r.transpose()).collect(),
            _ => Err(Decline),
        }
    };
    let photo_ids = list("photoIds")?;
    used.extend(photo_ids.iter().cloned());
    used.extend(list("logoIds")?);
    if let Some(Value::Str(id)) = show.get("bandLogoId") {
        if !id.is_empty() {
            used.insert(id.clone());
        }
    } else if show.get("bandLogoId").is_some_and(|v| v.truthy()) {
        return Err(Decline);
    }
    match show.get("support") {
        Some(Value::Arr(acts)) => {
            for a in acts {
                let Value::Obj(a) = a else { return Err(Decline) };
                if let Some(id) = id_of(a.get("logoId"))? {
                    if !id.is_empty() {
                        used.insert(id.to_string());
                    }
                }
            }
        }
        _ => return Err(Decline),
    }
    for els in elements {
        let Value::Arr(els) = els else { return Err(Decline) };
        for el in els {
            let Value::Obj(el) = el else { return Err(Decline) };
            if el.get("type").and_then(Value::as_str) != Some("image") {
                continue;
            }
            if let Some(id) = id_of(el.get("assetId"))? {
                used.insert(id.to_string());
            }
            match el.get("cutout") {
                None | Some(Value::Null) => {}
                Some(Value::Obj(c)) => {
                    if let Some(id) = id_of(c.get("maskId"))? {
                        used.insert(id.to_string());
                    }
                }
                Some(v) if !v.truthy() => {}
                _ => return Err(Decline),
            }
        }
    }
    if let Some(assets) = assets {
        let asset = |id: &str| assets.get(id).and_then(Value::as_obj);
        for id in &photo_ids {
            if let Some(a) = asset(id) {
                if let Some(c) = id_of(a.get("cutoutId"))? {
                    if !c.is_empty() && assets.get(c).is_some_and(Value::truthy) {
                        used.insert(c.to_string());
                    }
                }
            }
        }
        let snapshot: Vec<String> = used.iter().cloned().collect();
        for id in snapshot {
            let mut a = asset(&id);
            while let Some(o) = a {
                let Some(d) = id_of(o.get("derivedFrom"))? else { break };
                if d.is_empty() || used.contains(d) {
                    break;
                }
                used.insert(d.to_string());
                a = asset(d);
            }
        }
    }
    Ok(used)
}

/// `serializeProject(p, ref)`. `p` is the project as `JSON.stringify` gives it; `refs` maps an asset id to what
/// `ref(a)` returns (`{ file }` or `{ src }`; a missing src is left out, like `undefined`).
pub fn serialize_project(p: &Value, refs: &Obj) -> Result<String, Decline> {
    let Value::Obj(p) = p else { return Err(Decline) };
    let Some(Value::Obj(show)) = p.get("show") else { return Err(Decline) };
    let Some(Value::Obj(assets_in)) = p.get("assets") else { return Err(Decline) };
    let Some(Value::Arr(variants)) = p.get("variants") else { return Err(Decline) };
    let mut docs = Vec::new();
    for v in variants {
        let Some(Value::Obj(d)) = v.as_obj().and_then(|v| v.get("doc")) else { return Err(Decline) };
        docs.push(d);
    }
    let elements: Vec<&Value> = docs.iter().map(|d| d.get("elements").ok_or(Decline)).collect::<Result<_, _>>()?;
    let used = used_asset_ids(show, &elements, Some(assets_in))?;
    let mut assets = Obj::new();
    for (id, a) in assets_in.iter() {
        if !used.contains(id) {
            continue;
        }
        let Value::Obj(a) = a else { return Err(Decline) };
        let mut meta = a.clone();
        meta.remove("file");
        meta.remove("src");
        match refs.get(id) {
            Some(Value::Obj(r)) => meta.spread(r),
            _ => return Err(Decline),
        }
        assets.set(id.clone(), Value::Obj(meta));
    }
    let mut file = Obj::new();
    file.set("schemaVersion", Value::Num(SCHEMA_VERSION));
    // Missing keys are `undefined` in the TypeScript, and JSON.stringify leaves those out.
    let put = |o: &mut Obj, k: &str, v: Option<&Value>| {
        if let Some(v) = v {
            o.set(k, v.clone());
        }
    };
    put(&mut file, "presetId", p.get("presetId"));
    file.set("show", Value::Obj(show.clone()));
    file.set("assets", Value::Obj(assets));
    let mut out_variants = Vec::new();
    for (v, d) in variants.iter().zip(&docs) {
        let v = v.as_obj().unwrap();
        let mut o = Obj::new();
        for k in ["id", "recipe", "starred", "rejected", "edited"] {
            put(&mut o, k, v.get(k));
        }
        put(&mut o, "artboard", d.get("artboard"));
        put(&mut o, "elements", d.get("elements"));
        out_variants.push(Value::Obj(o));
    }
    file.set("variants", Value::Arr(out_variants));
    match p.get("heldBack") {
        None | Some(Value::Null) => {}
        Some(Value::Arr(h)) if h.is_empty() => {}
        Some(h @ Value::Arr(_)) => file.set("heldBack", h.clone()),
        _ => return Err(Decline),
    }
    Ok(json::stringify(&Value::Obj(file)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fills_old_asset_fields() {
        let out = parse_project(r#"{"schemaVersion":4,"presetId":"ig-3x4","show":{"headliner":"X"},"variants":[],"assets":{"a1":{"src":"data:image/png;base64,AA","width":10}}}"#).unwrap();
        let s = json::stringify(&out);
        assert!(s.contains(r#""a1":{"src":"data:image/png;base64,AA","width":10,"id":"a1","aspect":1,"height":10,"mime":"image/png","name":"Image"}"#), "{s}");
        assert!(s.starts_with(r#"{"schemaVersion":4,"presetId":"ig-3x4","show":{"eventName":"","#));
    }

    #[test]
    fn declines_old_and_broken_files() {
        assert_eq!(parse_project(r#"{"schemaVersion":3,"artboard":{},"elements":[]}"#), Err(Decline));
        assert_eq!(parse_project(r#"{"schemaVersion":5}"#), Err(Decline));
        assert_eq!(parse_project("nope"), Err(Decline));
    }
}
