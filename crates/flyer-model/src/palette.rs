//! `src/model/palette.ts`, line by line.

pub const PALETTE_TIE: f64 = 0.08;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct HueBucket {
    pub k: f64,
    pub n: f64,
    pub r: f64,
    pub g: f64,
    pub b: f64,
}

fn tied(a: f64, b: f64) -> bool {
    crate::js::min(a, b) >= crate::js::max(a, b) * (1.0 - PALETTE_TIE)
}

/// Array.prototype.sort is stable, so is `sort_by`; the comparators give the same order.
fn cmp(x: f64) -> std::cmp::Ordering {
    if x < 0.0 {
        std::cmp::Ordering::Less
    } else if x > 0.0 {
        std::cmp::Ordering::Greater
    } else {
        std::cmp::Ordering::Equal
    }
}

pub fn rank_buckets(buckets: &[HueBucket], min_count: f64, max: usize) -> Vec<HueBucket> {
    let mut sorted: Vec<HueBucket> = buckets.iter().copied().filter(|b| b.n >= min_count).collect();
    // b.n - a.n || a.k - b.k  (0 and NaN are falsy)
    sorted.sort_by(|a, b| {
        let d = b.n - a.n;
        cmp(if d != 0.0 && !d.is_nan() { d } else { a.k - b.k })
    });
    let mut out = Vec::new();
    let mut i = 0;
    while i < sorted.len() {
        let mut j = i + 1;
        while j < sorted.len() && tied(sorted[i].n, sorted[j].n) {
            j += 1;
        }
        let mut run = sorted[i..j].to_vec();
        run.sort_by(|a, b| cmp(a.k - b.k));
        out.extend(run);
        i = j;
    }
    out.truncate(max);
    out
}

pub fn top_colours_tied(palette_len: Option<usize>, counts: Option<&[f64]>) -> bool {
    matches!(counts, Some(c) if c.len() >= 2 && palette_len.unwrap_or(0) >= 2 && tied(c[0], c[1]))
}

pub fn palette_for(palette: &[String], main_color: Option<u8>) -> Vec<String> {
    if main_color == Some(2) && palette.len() >= 2 {
        let mut p = vec![palette[1].clone(), palette[0].clone()];
        p.extend_from_slice(&palette[2..]);
        p
    } else {
        palette.to_vec()
    }
}
