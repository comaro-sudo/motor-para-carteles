//! Timings to compare with the TypeScript ones (imaging.perf.test.ts): median of 7 runs (3 for patch fill).
//! `cargo run --release --example bench` in crates/flyer-imaging.
use flyer_imaging::*;
use std::time::Instant;

fn time(name: &str, runs: usize, mut f: impl FnMut()) {
    f();
    let mut t: Vec<f64> = (0..runs)
        .map(|_| {
            let t0 = Instant::now();
            f();
            t0.elapsed().as_secs_f64() * 1000.0
        })
        .collect();
    t.sort_by(|a, b| a.partial_cmp(b).unwrap());
    println!("BENCH {name}: {:.1} ms", t[runs / 2]);
}

fn main() {
    let full = Crop { x: 0.0, y: 0.0, w: 1.0, h: 1.0 };
    let mask = test_mask();
    time("baseline: make the test image only (1080 × 1440)", 7, || drop(test_photo(1080, 1440)));
    time("grain 1080 × 1440", 7, || grain(&mut test_photo(1080, 1440), 1.4, 0.09, 7));
    time("paper + folds 1080 × 1440", 7, || {
        let mut img = test_photo(1080, 1440);
        paper(&mut img, 7);
        folds(&mut img, 7);
    });
    time("cut-out alpha with refine 1080 × 1440", 7, || cutout_alpha(&mut test_photo(1080, 1440), &mask, full, true, 0.3, 0.7));
    time("cut-out alpha with refine 270 × 360", 7, || cutout_alpha(&mut test_photo(270, 360), &mask, full, true, 0.3, 0.7));
    time("patch fill, a 160 × 72 px tag (1600 × 1200)", 3, || patch_fill(&mut test_photo(1600, 1200), &[Crop { x: 0.45, y: 0.45, w: 0.1, h: 0.06 }]).unwrap());
}
