//! The three sheets, ported from `scripts/preview/*.py`. Each returns the text the script printed.

use crate::pillow::{hex, Font, Image, Res, Rgb};
use base64::{prelude::BASE64_STANDARD, Engine};
use rayon::prelude::*;
use serde_json::Value;
use std::{collections::{BTreeMap, BTreeSet, HashMap}, fs, path::{Path, PathBuf}};

const YELLOW: Rgb = hex(0xffd400);

fn json(path: &Path) -> Res<Value> {
    Ok(serde_json::from_str(&fs::read_to_string(path).map_err(|e| format!("{}: {e}", path.display()))?)?)
}

/// The first `n` characters, as Python's `s[:n]`.
fn cut(s: &str, n: usize) -> String {
    s.chars().take(n).collect()
}

fn list(v: &Value) -> &[Value] {
    v.as_array().map_or(&[], Vec::as_slice)
}

fn text(v: &Value) -> &str {
    v.as_str().unwrap_or_default()
}

/// `n` items in rows of `per`.
fn rows(n: usize, per: usize) -> i32 {
    n.div_ceil(per) as i32
}

/// A box in fractions of the photo, in pixels.
fn on(b: &Value, im: &Image, ox: f64, oy: f64) -> [f64; 4] {
    let v = |k: &str| b[k].as_f64().unwrap_or(0.0);
    let (x, y) = (ox + v("x") * im.w as f64, oy + v("y") * im.h as f64);
    [x, y, x + v("w") * im.w as f64, y + v("h") * im.h as f64]
}

/// Contact sheets for confirming band member counts (docs/plans/faces/face-detection-plan.md §2.1). Each photo of a
/// saved project's pool gets a number, its name, and the faces found (yellow boxes) with their count. Written next to
/// the project as `member-count-sheet-<n>.png`.
pub fn member_count(project: &Path) -> Res<String> {
    const PER_SHEET: usize = 18;
    const COLS: usize = 6;
    const T: i32 = 360;
    const LABEL: i32 = 54;
    let p = json(project)?;
    let (big, small) = (Font::load("arialbd.ttf", 22)?, Font::load("arialbd.ttf", 15)?);
    let mut out = vec![];
    for (s, chunk) in list(&p["show"]["photoIds"]).chunks(PER_SHEET).enumerate() {
        let photos = chunk
            .par_iter()
            .map(|id| {
                let a = &p["assets"][text(id)];
                let mut im = match a["src"].as_str().filter(|s| s.starts_with("data:")) {
                    Some(src) => Image::open(&BASE64_STANDARD.decode(src.split_once(',').ok_or("bad data URL")?.1)?)?,
                    None => Image::read(&project.with_extension("assets").join(text(&a["file"])))?,
                };
                im.thumbnail(T - 8, T - 8);
                Ok((a, im))
            })
            .collect::<Res<Vec<_>>>()?;
        let mut sheet = Image::new(COLS as i32 * T, rows(chunk.len(), COLS) * (T + LABEL), hex(0x202020));
        for (k, (a, im)) in photos.iter().enumerate() {
            let (cx, cy) = ((k % COLS) as i32 * T, (k / COLS) as i32 * (T + LABEL));
            let (ox, oy) = (cx + (T - im.w) / 2, cy + (T - im.h) / 2);
            sheet.paste(im, ox, oy);
            let faces = list(&a["analysis"]["faces"]);
            for f in faces {
                sheet.rectangle(on(f, im, ox as f64, oy as f64), YELLOW, 2);
            }
            let (x, y) = ((cx + 6) as f64, (cy + T + 2) as f64);
            let marked = if a["analysis"]["facesManual"].as_bool() == Some(true) { "  (you marked)" } else { "" };
            sheet.text(x, y, &(s * PER_SHEET + k + 1).to_string(), hex(0xffffff), &big)?;
            sheet.text(x + 44.0, y + 3.0, &format!("faces found: {}{marked}", faces.len()), YELLOW, &small)?;
            sheet.text(x, y + 28.0, &cut(text(&a["name"]), 44), hex(0xbbbbbb), &small)?;
        }
        let file = project.parent().unwrap_or(Path::new("")).join(format!("member-count-sheet-{}.png", s + 1));
        sheet.save(&file)?;
        out.push(file.display().to_string());
    }
    Ok(out.join("\n"))
}

/// Sheet of what the edge face search finds (docs/plans/faces/edge-faces-plan.md), from `bench/tmp/edge-faces.json`
/// (written by `node tests/e2e/run.mjs edge-faces-report`). Green: faces the user marked. Yellow: the detector's own
/// finds. Red: every new edge find with its score.
pub fn edge_faces(root: &Path, out: &str, pick: Option<&str>, kind: &str) -> Res<String> {
    const SCORE: f64 = 0.75;
    const T: i32 = 460;
    const COLS: usize = 3;
    let all = json(&root.join("bench/tmp/edge-faces.json"))?;
    let pick = pick.map(|s| s.split(',').map(|n| n.trim().parse::<i64>()).collect::<Result<Vec<_>, _>>()).transpose()?;
    let wanted: Vec<&Value> =
        list(&all).iter().filter(|p| pick.as_ref().is_none_or(|l| l.contains(&p["n"].as_i64().unwrap_or(-1)))).collect();
    let photos = wanted
        .par_iter()
        .map(|p| {
            let mut im = Image::read(Path::new(text(&p["file"])))?;
            im.thumbnail(T - 8, T - 8);
            Ok((*p, im))
        })
        .collect::<Res<Vec<_>>>()?;
    let font = Font::load("arialbd.ttf", 17)?;
    let mut sheet = Image::new(COLS as i32 * T, rows(photos.len(), COLS) * (T + 28), hex(0x202020));
    for (i, (p, mut im)) in photos.into_iter().enumerate() {
        for b in list(&p["truth"]) {
            im.rectangle(on(b, &im, 0.0, 0.0), hex(0x19e019), 5);
        }
        for b in list(&p["known"]) {
            im.rectangle(on(b, &im, 0.0, 0.0), YELLOW, 2);
        }
        for f in p["found"][kind].as_array().ok_or_else(|| format!("no '{kind}' finds in edge-faces.json"))? {
            let score = f["score"].as_f64().unwrap_or(0.0);
            if score >= SCORE {
                let b = on(&f["box"], &im, 0.0, 0.0);
                im.rectangle(b, hex(0xff3030), 2);
                im.text(b[0] + 3.0, b[1] + 2.0, &format!("{score:.2}"), hex(0xff3030), &font)?;
            }
        }
        let (x, y) = ((i % COLS) as i32 * T, (i / COLS) as i32 * (T + 28));
        sheet.paste(&im, x + 4, y + 4);
        let label = format!("{} {}", p["n"], cut(text(&p["name"]), 34));
        sheet.text((x + 6) as f64, (y + T + 2) as f64, &label, hex(0xffffff), &font)?;
    }
    sheet.save(&root.join(out))?;
    Ok(out.to_owned())
}

struct Flyer {
    file: PathBuf,
    geo: Vec<(String, [f64; 8])>,
    name: String,
    layout: String,
    no: String,
}

/// Photo name, recipe, and which one of those with the same recipe.
type Key = (String, String, usize);

struct Batch {
    flyers: HashMap<Key, Flyer>,
    /// Photo name and its number of faces, in the project's order.
    faces: Vec<(String, usize)>,
    held: usize,
}

/// A Python dict being filled: a known key keeps its place and gets the new value.
fn put<V>(d: &mut Vec<(String, V)>, k: String, v: V) {
    match d.iter_mut().find(|e| e.0 == k) {
        Some(e) => e.1 = v,
        None => d.push((k, v)),
    }
}

/// Sorted by key at every level, so equal recipes give equal text.
fn sorted(v: &Value) -> Value {
    match v {
        Value::Object(o) => {
            Value::Object(o.iter().collect::<BTreeMap<_, _>>().into_iter().map(|(k, v)| (k.clone(), sorted(v))).collect())
        }
        Value::Array(a) => Value::Array(a.iter().map(sorted).collect()),
        v => v.clone(),
    }
}

fn batch(dir: &Path) -> Res<Batch> {
    let p = json(&dir.join("braille.flyer"))?;
    let number = |f: &str| f.split('-').next().unwrap_or("").to_owned();
    let mut files: Vec<String> = fs::read_dir(dir)?
        .map(|e| Ok(e?.file_name().to_string_lossy().into_owned()))
        .collect::<Res<Vec<_>>>()?
        .into_iter()
        .filter(|f| f.ends_with(".png") && !number(f).is_empty() && number(f).bytes().all(|b| b.is_ascii_digit()))
        .collect();
    files.sort();
    let variants = list(&p["variants"]);
    if files.len() != variants.len() {
        return Err(format!("{}: {} pictures for {} flyers", dir.display(), files.len(), variants.len()).into());
    }
    let mut seen: HashMap<(String, String), usize> = HashMap::new();
    let mut flyers = HashMap::new();
    for (f, v) in files.iter().zip(variants) {
        let r = &v["recipe"];
        let name = text(&p["assets"][text(&r["photoId"])]["name"]).to_owned();
        let recipe = sorted(&Value::Array(vec![r["templateId"].clone(), r["format"].clone(), r["style"].clone()])).to_string();
        let n = seen.entry((name.clone(), recipe.clone())).or_default();
        *n += 1;
        let round = |v: &Value| format!("{:.3}", v.as_f64().unwrap_or(0.0)).parse::<f64>().unwrap_or(0.0);
        let geo = list(&v["elements"])
            .iter()
            .map(|e| {
                let c = &e["crop"];
                let bind = Some(text(&e["bind"])).filter(|b| !b.is_empty()).unwrap_or(text(&e["name"]));
                let at = [&e["x"], &e["y"], &e["w"], &e["fontSize"], &c["x"], &c["y"], &c["w"], &c["h"]].map(round);
                (bind.to_owned(), at)
            })
            .collect();
        let layout = text(&r["templateId"]).to_owned();
        flyers.insert((name.clone(), recipe, *n), Flyer { file: dir.join(f), geo, name, layout, no: number(f) });
    }
    let mut faces = vec![];
    for (_, a) in p["assets"].as_object().into_iter().flatten() {
        put(&mut faces, text(&a["name"]).to_owned(), list(&a["analysis"]["faces"]).len());
    }
    Ok(Batch { flyers, faces, held: list(&p["heldBack"]).len() })
}

/// A string as Python prints it inside a dict (names hold no control characters).
fn repr(s: &str) -> String {
    let q = if s.contains('\'') && !s.contains('"') { '"' } else { '\'' };
    let body = s.replace('\\', "\\\\");
    format!("{q}{}{q}", if q == '\'' { body.replace('\'', "\\'") } else { body })
}

fn dict<V>(d: &[(String, V)], show: impl Fn(&V) -> String) -> String {
    format!("{{{}}}", d.iter().map(|(k, v)| format!("{}: {}", repr(k), show(v))).collect::<Vec<_>>().join(", "))
}

/// Before/after sheets of two BRAILLE batches (e.g. `FLYER_OUT=faces-before` and `faces-after`). Pairs flyers by photo
/// name and recipe style (ids and seeds differ between runs) and shows only what changed: moved photo or text, new
/// flyers, flyers that are gone. Writes `<prefix>-<n>.png`.
pub fn batch_compare(before: &Path, after: &Path, prefix: &str) -> Res<String> {
    const T: (i32, i32) = (240, 320);
    const PER_ROW: usize = 3;
    const PER_SHEET: usize = 12;
    let (b, a) = (batch(before)?, batch(after)?);
    let keys: BTreeSet<&Key> = b.flyers.keys().chain(a.flyers.keys()).collect();
    let pairs: Vec<_> = keys
        .into_iter()
        .map(|k| (b.flyers.get(k), a.flyers.get(k)))
        .filter(|p| !matches!(p, (Some(x), Some(y)) if x.geo == y.geo))
        .collect();
    let count = |f: fn(bool, bool) -> bool| pairs.iter().filter(|(x, y)| f(x.is_some(), y.is_some())).count();
    let mut out = format!(
        "flyers {} -> {}, held back {} -> {}; changed {}, new {}, gone {}\n",
        b.flyers.len(), a.flyers.len(), b.held, a.held, count(|x, y| x && y), count(|x, _| !x), count(|_, y| !y)
    );
    let mut faces = vec![];
    for (n, c) in &a.faces {
        let was = b.faces.iter().find(|f| f.0 == *n).map(|f| f.1);
        if was != Some(*c) {
            put(&mut faces, cut(n, 26), format!("{} -> {c}", was.map_or("None".into(), |w| w.to_string())));
        }
    }
    out += &format!("faces per photo: {}\n", dict(&faces, |v| repr(v)));
    let mut by: Vec<(String, [usize; 3])> = vec![];
    for &(x, y) in &pairs {
        let name = cut(&y.or(x).unwrap().name, 26);
        let kind = if x.is_some() && y.is_some() { 0 } else if y.is_some() { 1 } else { 2 };
        let i = by.iter().position(|e| e.0 == name).unwrap_or_else(|| {
            by.push((name, [0; 3]));
            by.len() - 1
        });
        by[i].1[kind] += 1;
    }
    out += &format!("per photo [changed, new, gone]: {}", dict(&by, |v| format!("{v:?}")));
    let sheets = pairs
        .par_chunks(PER_SHEET)
        .enumerate()
        .map(|(s, part)| {
            let font = Font::load("arialbd.ttf", 14)?;
            let (cw, ch) = (2 * T.0 + 14, T.1 + 24);
            let mut sheet = Image::new(PER_ROW as i32 * cw, rows(part.len(), PER_ROW) * ch, hex(0x1c1c1c));
            for (i, &(x, y)) in part.iter().enumerate() {
                let (ox, oy) = ((i % PER_ROW) as i32 * cw, (i / PER_ROW) as i32 * ch);
                for (j, v, none) in [(0, x, "(no flyer)"), (1, y, "(gone)")] {
                    if let Some(v) = v {
                        let mut im = Image::read(&v.file)?;
                        im.thumbnail(T.0 - 4, T.1);
                        sheet.paste(&im, ox + j * T.0, oy);
                    } else {
                        sheet.text((ox + j * T.0 + 70) as f64, (oy + 150) as f64, none, hex(0x999999), &font)?;
                    }
                }
                let v = y.or(x).unwrap();
                let no = |f: Option<&Flyer>| f.map_or("-".to_owned(), |f| f.no.clone());
                let label = format!("{} > {} {} {}", no(x), no(y), v.layout, cut(&v.name, 26));
                sheet.text((ox + 2) as f64, (oy + T.1 + 3) as f64, &label, YELLOW, &font)?;
            }
            let file = format!("{prefix}-{}.png", s + 1);
            sheet.save(Path::new(&file))?;
            Ok(file)
        })
        .collect::<Res<Vec<_>>>()?;
    for f in sheets {
        out += "\n";
        out += &f;
    }
    Ok(out)
}
