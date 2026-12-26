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

use flyer_render::calls::{bitmaps, first_difference, first_put_difference, load_trace};
use flyer_render::canvas::Ctx;
use flyer_render::inputs::Inputs;
use flyer_render::render::render;
use serde_json::{json, Value};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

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

fn main() {
    let args: Vec<String> = std::env::args().collect();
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
