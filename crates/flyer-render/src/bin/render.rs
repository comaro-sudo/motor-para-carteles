//! Draws a flyer from its document (flyer-render-plan.md, R1) and checks it against the browser's recorded trace.
//!
//!   flyer-render <flyer-XX.doc.json> <fonts dir> <out.rgba> [--against <flyer-XX.json>]
//!       Writes the pixels (unpremultiplied RGBA) and prints a JSON report; with --against, the first call that
//!       differs from the trace.
//!   flyer-render --check [--quick] <fonts dir> <trace dir>...
//!       For every recorded flyer (flyer-XX.doc.json + flyer-XX.json + flyer-XX.web.rgba) in the folders:
//!       - inputs: every asset decodes; every bitmap the trace draws is one of the decoded assets; the trace
//!         replayed with only those bitmaps gives the browser's pixels (so the inputs are all a render needs);
//!       - the render: the first call that differs from the trace, and whether the pixels are the browser's.
//!       One JSON line per flyer, then a summary line. --quick skips the inputs replay (most of the time).
//!   flyer-render --time <runs> <fonts dir> [--width <px>] [--encode jpeg|png] [--out <dir>] <doc dir>...
//!       Time per flyer through the R6 API (flyer-render R5/R6): decoding its assets, the render, the encoding; one
//!       warm-up and <runs> timed runs; medians, one JSON line per flyer.
//!   flyer-render --batch <jobs> <runs> <fonts dir> [same options] <doc dir>...
//!       A whole batch: each asset file decoded once, then every flyer drawn (and encoded) on <jobs> threads;
//!       one warm-up and <runs> timed runs, wall-clock median. Checks every picture against a one-thread pass.
//!   Both first check each flyer's API picture against the logged render; --out saves each encoded picture
//!   (JPEG 0.85 unless --encode png) as flyer-XX.jpg/.png.

use flyer_render::calls::{bitmaps, first_difference, first_put_difference, load_trace};
use flyer_render::canvas::Ctx;
use flyer_render::api::{jpeg, png, Engine, Picture};
use flyer_render::inputs::{Asset, Inputs};
use flyer_render::render::render;
use serde_json::{json, Value};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;

/// The trace replayed with bitmaps from the decoded assets only (no recorded bitmap files): its final pixels.
fn replay_with_assets(calls: &[Value], blobs: Vec<Vec<u8>>, inputs: &Inputs, fonts: &str) -> Option<Vec<u8>> {
    let mut ctx = Ctx::new("", fonts, blobs);
    for a in inputs.assets.values() {
        ctx.add_bitmap_rgba(&a.key, a.w, a.h, &a.rgba);
    }
    for (i, c) in calls.iter().enumerate() {
        ctx.run(c.as_array()?, i);
    }
    ctx.take_final()
}

fn call_name(c: &Value) -> String {
    match c.as_array() {
        Some(a) if a.first().and_then(Value::as_str) == Some("canvas") => "canvas".into(),
        Some(a) => a.get(1).and_then(Value::as_str).unwrap_or("?").into(),
        None => "(end)".into(),
    }
}

fn check_one(doc_file: &Path, fonts: &str, quick: bool) -> Value {
    let stem = doc_file.file_name().unwrap().to_string_lossy().trim_end_matches(".doc.json").to_string();
    let dir = doc_file.parent().unwrap();
    let inputs = match Inputs::load(doc_file) {
        Ok(i) => i,
        Err(e) => return json!({ "flyer": doc_file, "error": e }),
    };
    let trace = match load_trace(&dir.join(format!("{stem}.json"))) {
        Ok(t) => t,
        Err(e) => return json!({ "flyer": doc_file, "error": e }),
    };
    let web = std::fs::read(dir.join(format!("{stem}.web.rgba"))).ok();
    let asset_keys: std::collections::BTreeSet<String> = inputs.assets.values().map(|a| a.key.clone()).collect();
    let unknown: Vec<String> = bitmaps(&trace.calls).into_iter().filter(|k| !asset_keys.contains(k)).collect();
    let undrawn: Vec<&String> = inputs.assets.iter().filter(|(_, a)| !bitmaps(&trace.calls).contains(&a.key)).map(|(id, _)| id).collect();
    let their_blobs = trace.blobs.clone();
    let asset_replay = quick || {
        let replayed = replay_with_assets(&trace.calls, trace.blobs, &inputs, fonts);
        matches!((&replayed, &web), (Some(p), Some(w)) if p == w)
    };
    let r = render(&inputs, fonts);
    let diff = first_difference(&r.calls, &trace.calls);
    let pixels = matches!((&r.pixels, &web), (Some((p, _, _)), Some(w)) if p == w);
    json!({
        "flyer": doc_file,
        "inputsOk": inputs.missing.is_empty() && unknown.is_empty() && asset_replay,
        "assets": inputs.assets.len(), "missing": inputs.missing, "absent": inputs.absent, "unknownBitmaps": unknown, "undrawnAssets": undrawn,
        "assetReplay": asset_replay,
        "calls": r.calls.len(), "traceCalls": trace.calls.len(),
        "callsIdentical": diff.is_none(),
        "firstDifference": diff.as_ref().map(|d| d.to_json()),
        "firstDifferenceCall": diff.as_ref().map(|d| call_name(&d.their_call)),
        "firstPutDifference": first_put_difference(&r.calls, &r.blobs, &trace.calls, &their_blobs),
        "pixelsIdentical": pixels,
        "unported": r.unported,
    })
}

/// The `*.doc.json` files in the folders, sorted per folder.
fn docs_in(dirs: &[String]) -> Vec<PathBuf> {
    let mut docs: Vec<PathBuf> = vec![];
    for d in dirs {
        let mut list: Vec<PathBuf> = std::fs::read_dir(d)
            .expect("doc dir")
            .filter_map(|e| e.ok().map(|e| e.path()))
            .filter(|p| p.to_string_lossy().ends_with(".doc.json"))
            .collect();
        list.sort();
        docs.extend(list);
    }
    docs
}

fn median(mut v: Vec<f64>) -> f64 {
    v.sort_by(|a, b| a.partial_cmp(b).unwrap());
    v[v.len() / 2]
}

/// Options after `--batch <jobs> <runs>` / `--time <runs>`: `<fonts dir> [--width N] [--encode jpeg|png]
/// [--out DIR] <doc dir>...`.
struct TimingArgs {
    fonts: String,
    width: Option<f64>,
    encode: Option<String>,
    out: Option<PathBuf>,
    docs: Vec<PathBuf>,
}

fn timing_args(rest: &[String]) -> TimingArgs {
    let mut t = TimingArgs { fonts: rest[0].clone(), width: None, encode: None, out: None, docs: vec![] };
    let mut dirs = vec![];
    let mut i = 1;
    while i < rest.len() {
        match rest[i].as_str() {
            "--width" => {
                t.width = Some(rest[i + 1].parse().expect("width"));
                i += 1;
            }
            "--encode" => {
                t.encode = Some(rest[i + 1].clone());
                i += 1;
            }
            "--out" => {
                t.out = Some(PathBuf::from(&rest[i + 1]));
                i += 1;
            }
            d => dirs.push(d.to_string()),
        }
        i += 1;
    }
    t.docs = docs_in(&dirs);
    t
}

/// A document and the asset files it names, read from disk (not timed).
struct Job {
    doc: Value,
    width: f64,
    files: Vec<(String, Vec<u8>)>,
}

fn job(d: &Path, width: Option<f64>) -> Job {
    let info: Value = serde_json::from_str(&std::fs::read_to_string(d).expect("doc")).expect("doc json");
    let dir = d.parent().unwrap().join("assets");
    let files = info["assets"].as_object().map(|o| o.keys().filter_map(|id| std::fs::read(dir.join(id)).ok().map(|b| (id.clone(), b))).collect()).unwrap_or_default();
    Job { doc: info["doc"].clone(), width: width.unwrap_or(info["width"].as_f64().unwrap_or(1080.0)), files }
}

/// Encodes a picture as asked (`--encode`); the bytes, or the raw pixels when not encoding.
fn encoded(p: &Picture, how: Option<&str>) -> Vec<u8> {
    match how {
        Some("jpeg") => jpeg(p, 0.85).expect("jpeg"),
        Some("png") => png(p).expect("png"),
        None => vec![],
        Some(x) => panic!("--encode {x}: jpeg or png"),
    }
}

/// `--time` (one flyer at a time: decode, draw, encode; medians) and `--batch` (all flyers on several threads,
/// each asset file decoded once; wall-clock), both through the R6 API. Before timing, every flyer's API picture is
/// checked against the logged render (`render::render`, the one `--check` compares with WebView2).
fn timing(args: &[String]) {
    let batch = args[1] == "--batch";
    let (jobs, runs, rest) = if batch { (args[2].parse::<usize>().expect("jobs"), args[3].parse::<usize>().expect("runs"), &args[4..]) } else { (1, args[2].parse::<usize>().expect("runs"), &args[3..]) };
    let t = timing_args(rest);
    let engine = Engine::new(&t.fonts);
    let work: Vec<Job> = t.docs.iter().map(|d| job(d, t.width)).collect();
    for (d, j) in t.docs.iter().zip(&work) {
        let mut inputs = Inputs::load(d).unwrap_or_else(|e| panic!("{e}"));
        inputs.width = j.width;
        let logged = render(&inputs, &t.fonts).pixels.map(|p| p.0);
        let assets: BTreeMap<String, Arc<Asset>> = j.files.iter().filter_map(|(id, b)| Engine::decode(id, b).map(|a| (id.clone(), a))).collect();
        let api = engine.render(&j.doc, j.width, &assets).unwrap_or_else(|e| panic!("{}: {e}", d.display()));
        assert!(logged.as_ref() == Some(&api.rgba), "{}: the API draws other pixels than the logged render", d.display());
        if let Some(dir) = &t.out {
            std::fs::create_dir_all(dir).expect("out dir");
            let name = d.file_name().unwrap().to_string_lossy().replace(".doc.json", if t.encode.as_deref() == Some("png") { ".png" } else { ".jpg" });
            std::fs::write(dir.join(name), encoded(&api, t.encode.as_deref().or(Some("jpeg")))).expect("write");
        }
    }
    let how = t.encode.as_deref();
    if !batch {
        for (d, j) in t.docs.iter().zip(&work) {
            let (mut decode_ms, mut draw_ms, mut encode_ms) = (vec![], vec![], vec![]);
            for k in 0..=runs {
                let t0 = std::time::Instant::now();
                let assets: BTreeMap<String, Arc<Asset>> = j.files.iter().filter_map(|(id, b)| Engine::decode(id, b).map(|a| (id.clone(), a))).collect();
                let t1 = std::time::Instant::now();
                let p = engine.render(&j.doc, j.width, &assets).expect("render");
                let t2 = std::time::Instant::now();
                let _ = encoded(&p, how);
                let t3 = std::time::Instant::now();
                if k > 0 {
                    decode_ms.push((t1 - t0).as_secs_f64() * 1000.0);
                    draw_ms.push((t2 - t1).as_secs_f64() * 1000.0);
                    encode_ms.push((t3 - t2).as_secs_f64() * 1000.0);
                }
            }
            let (a, b, c) = (median(decode_ms), median(draw_ms), median(encode_ms));
            println!("{}", json!({ "flyer": d, "decodeMs": a, "drawMs": b, "encodeMs": c, "totalMs": a + b + c }));
        }
        return;
    }
    // One pass: the asset files decoded once (several threads), then the flyers drawn (and encoded) on `threads`.
    let pass = |threads: usize| -> Vec<u32> {
        let mut files: BTreeMap<&str, &[u8]> = BTreeMap::new();
        for j in &work {
            for (id, b) in &j.files {
                files.insert(id, b);
            }
        }
        let files: Vec<(&str, &[u8])> = files.into_iter().collect();
        let decoded = std::sync::Mutex::new(BTreeMap::new());
        let next = std::sync::atomic::AtomicUsize::new(0);
        std::thread::scope(|sc| {
            for _ in 0..threads {
                sc.spawn(|| loop {
                    let i = next.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
                    let Some((id, b)) = files.get(i) else { break };
                    if let Some(a) = Engine::decode(id, b) {
                        decoded.lock().unwrap().insert(id.to_string(), a);
                    }
                });
            }
        });
        let decoded = decoded.into_inner().unwrap();
        let next = std::sync::atomic::AtomicUsize::new(0);
        let out = std::sync::Mutex::new(vec![0u32; work.len()]);
        std::thread::scope(|sc| {
            for _ in 0..threads {
                sc.spawn(|| loop {
                    let i = next.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
                    let Some(j) = work.get(i) else { break };
                    let assets: BTreeMap<String, Arc<Asset>> = j.files.iter().filter_map(|(id, _)| decoded.get(id).map(|a| (id.clone(), a.clone()))).collect();
                    let p = engine.render(&j.doc, j.width, &assets).expect("render");
                    let e = encoded(&p, how);
                    let h = flyer_render::inputs::fnv32(&p.rgba) ^ flyer_render::inputs::fnv32(&e);
                    out.lock().unwrap()[i] = h;
                });
            }
        });
        out.into_inner().unwrap()
    };
    let reference = pass(1);
    let mut wall = vec![];
    for k in 0..=runs {
        let t0 = std::time::Instant::now();
        let got = pass(jobs);
        let ms = t0.elapsed().as_secs_f64() * 1000.0;
        assert!(got == reference, "{jobs} threads gave other pictures than one thread");
        if k > 0 {
            wall.push(ms);
        }
    }
    println!("{}", json!({ "flyers": work.len(), "jobs": jobs, "runs": runs, "encode": how, "wallMs": median(wall.clone()), "allMs": wall }));
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    if matches!(args.get(1).map(String::as_str), Some("--batch") | Some("--time")) {
        timing(&args);
        return;
    }
    if args.get(1).map(String::as_str) == Some("--check") {
        let quick = args.get(2).map(String::as_str) == Some("--quick");
        let rest = &args[if quick { 3 } else { 2 }..];
        let fonts = &rest[0];
        let mut docs: Vec<PathBuf> = vec![];
        for d in &rest[1..] {
            let mut list: Vec<PathBuf> = std::fs::read_dir(d)
                .expect("trace dir")
                .filter_map(|e| e.ok().map(|e| e.path()))
                .filter(|p| p.to_string_lossy().ends_with(".doc.json"))
                .collect();
            list.sort();
            docs.extend(list);
        }
        let (mut inputs_ok, mut calls_same, mut px_same) = (0, 0, 0);
        let mut first: BTreeMap<String, u32> = BTreeMap::new();
        let mut unported: BTreeMap<String, u32> = BTreeMap::new();
        let t0 = std::time::Instant::now();
        for d in &docs {
            let line = check_one(d, fonts, quick);
            if let Some(u) = line["unported"].as_str() {
                *unported.entry(u.to_string()).or_default() += 1;
            }
            inputs_ok += line["inputsOk"].as_bool().unwrap_or(false) as u32;
            calls_same += line["callsIdentical"].as_bool().unwrap_or(false) as u32;
            px_same += line["pixelsIdentical"].as_bool().unwrap_or(false) as u32;
            if let Some(n) = line["firstDifferenceCall"].as_str() {
                *first.entry(n.to_string()).or_default() += 1;
            }
            println!("{line}");
        }
        println!(
            "{}",
            json!({ "summary": true, "flyers": docs.len(), "inputsOk": inputs_ok, "callsIdentical": calls_same, "pixelsIdentical": px_same,
                "firstDifferenceCalls": first, "unported": unported, "quick": quick, "ms": t0.elapsed().as_millis() as u64 })
        );
        return;
    }
    let (doc, fonts, out) = (Path::new(&args[1]), &args[2], &args[3]);
    let inputs = Inputs::load(doc).unwrap_or_else(|e| panic!("{e}"));
    let r = render(&inputs, fonts);
    let mut report = json!({ "calls": r.calls.len(), "missing": inputs.missing, "unported": r.unported, "engine": r.report });
    match &r.pixels {
        Some((p, w, h)) => {
            std::fs::write(out, p).expect("write pixels");
            report["size"] = json!([w, h]);
        }
        None => report["size"] = Value::Null,
    }
    if args.get(4).map(String::as_str) == Some("--against") {
        let trace = load_trace(Path::new(&args[5])).unwrap_or_else(|e| panic!("{e}"));
        let d = first_difference(&r.calls, &trace.calls);
        report["callsIdentical"] = json!(d.is_none());
        report["firstDifference"] = d.map(|d| d.to_json()).unwrap_or(Value::Null);
        report["firstPutDifference"] = first_put_difference(&r.calls, &r.blobs, &trace.calls, &trace.blobs).unwrap_or(Value::Null);
    }
    println!("{report}");
}
