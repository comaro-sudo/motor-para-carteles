//! Replays a 2D-canvas call trace recorded in WebView2 by scripts/bench/n1-replay.mjs with the Skia canvas of
//! `flyer_render::canvas`, and writes the final canvas as RGBA (unpremultiplied, like getImageData). Prints a JSON
//! report: measureText widths and getImageData reads that differ from the browser's, and calls or values the
//! canvas doesn't support.
//!
//!   flyer-render-replay <trace.json> <bitmap dir> <bundled fonts dir> <out.rgba>
//!   flyer-render-replay --batch <list file> <bundled fonts dir> <passes>

use flyer_render::canvas::Ctx;
use serde_json::{json, Value};

/// Replays one trace: the final pixels and the report.
fn replay(trace_file: &str, bitmap_dir: &str, fonts_dir: &str) -> (Vec<u8>, Value) {
    let trace: Value = serde_json::from_str(&std::fs::read_to_string(trace_file).unwrap()).unwrap();
    let blobs = trace["blobs"].as_array().unwrap().iter().map(|b| base64_decode(b.as_str().unwrap())).collect();
    let mut ctx = Ctx::new(bitmap_dir, fonts_dir, blobs);
    for (i, op) in trace["ops"].as_array().unwrap().iter().enumerate() {
        ctx.run(op.as_array().unwrap(), i);
    }
    let px = ctx.take_final().expect("no final op in the trace");
    (px, ctx.report())
}

/// FNV-1a, 64-bit, of the final pixels (the batch mode's per-flyer hash).
fn fnv64(d: &[u8]) -> u64 {
    let mut h = 0xcbf29ce484222325u64;
    for &b in d {
        h = (h ^ b as u64).wrapping_mul(0x100000001b3);
    }
    h
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    // flyer-render-replay --batch <list file> <fonts dir> <passes>: stability test S8 (native-ui-plan.md §7). Replays
    // every trace in the list (one "trace<TAB>bitmap dir" per line) `passes` times in this one process, printing a
    // JSON line per flyer and pass, so a long-running renderer's pixels, memory and handles can be watched.
    if args.get(1).map(String::as_str) == Some("--batch") {
        let list = std::fs::read_to_string(&args[2]).unwrap();
        let passes: usize = args[4].parse().unwrap();
        let items: Vec<(&str, &str)> = list.lines().filter(|l| !l.trim().is_empty()).map(|l| l.split_once('\t').unwrap()).collect();
        for pass in 0..passes {
            let t0 = std::time::Instant::now();
            for (trace, dir) in &items {
                let (px, _) = replay(trace, dir, &args[3]);
                println!("{}", json!({ "pass": pass, "trace": trace, "hash": format!("{:016x}", fnv64(&px)) }));
            }
            println!("{}", json!({ "pass": pass, "done": true, "ms": t0.elapsed().as_millis() as u64 }));
        }
        return;
    }
    let (px, report) = replay(&args[1], &args[2], &args[3]);
    std::fs::write(&args[4], px).unwrap();
    println!("{report}");
}

fn base64_decode(s: &str) -> Vec<u8> {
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
