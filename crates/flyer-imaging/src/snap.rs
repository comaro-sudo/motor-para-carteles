//! Editor snapping (Rust UI stage U2, docs/plans/performance/rust-ui-port-plan.md), translated line by line
//! from `src/model/snap.ts` so the moves and guide lines are the same numbers bit for bit.

/// Box in artboard px.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Rect {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

/// What `snapTargets` reads from the artboard.
#[derive(Clone, Copy, Debug)]
pub struct Board {
    pub width: f64,
    pub height: f64,
    pub bleed: f64,
    pub safe_left: f64,
    pub safe_right: f64,
    pub safe_top: f64,
    pub safe_bottom: f64,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Snapped {
    pub dx: f64,
    pub dy: f64,
    pub guide_x: Option<f64>,
    pub guide_y: Option<f64>,
}

/// `snapTargets`: artboard edges, centre, safe area, then each other box's start, centre and end.
pub fn snap_targets(ab: &Board, others: &[Rect]) -> (Vec<f64>, Vec<f64>) {
    let b = ab.bleed;
    let mut xs = vec![b, ab.width / 2.0, ab.width - b, b + ab.safe_left, ab.width - b - ab.safe_right];
    let mut ys = vec![b, ab.height / 2.0, ab.height - b, b + ab.safe_top, ab.height - b - ab.safe_bottom];
    for r in others {
        xs.extend([r.x, r.x + r.w / 2.0, r.x + r.w]);
        ys.extend([r.y, r.y + r.h / 2.0, r.y + r.h]);
    }
    (xs, ys)
}

/// `best` inside `snap`: first smallest |diff| within the threshold (edges outer loop, targets inner).
fn best(edges: [f64; 3], targets: &[f64], threshold: f64) -> (f64, Option<f64>) {
    let mut d = f64::INFINITY;
    let mut at = None;
    for e in edges {
        for &v in targets {
            let diff = v - e;
            if diff.abs() <= threshold && diff.abs() < d.abs() {
                d = diff;
                at = Some(v);
            }
        }
    }
    match at {
        None => (0.0, None),
        Some(_) => (d, at),
    }
}

/// `snap`: each axis snaps on its own; no snap gives 0 and no guide.
pub fn snap(moving: Rect, xs: &[f64], ys: &[f64], threshold: f64) -> Snapped {
    let (dx, guide_x) = best([moving.x, moving.x + moving.w / 2.0, moving.x + moving.w], xs, threshold);
    let (dy, guide_y) = best([moving.y, moving.y + moving.h / 2.0, moving.y + moving.h], ys, threshold);
    Snapped { dx, dy, guide_x, guide_y }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn board() -> Board {
        Board { width: 1080.0, height: 1440.0, bleed: 0.0, safe_left: 54.0, safe_right: 54.0, safe_top: 54.0, safe_bottom: 54.0 }
    }

    #[test]
    fn snaps_centre_to_artboard_centre() {
        let (xs, ys) = snap_targets(&board(), &[]);
        let s = snap(Rect { x: 437.0, y: 600.0, w: 200.0, h: 100.0 }, &xs, &ys, 6.0);
        assert_eq!(s.dx, 3.0);
        assert_eq!(s.guide_x, Some(540.0));
        assert_eq!(s.dy, 0.0);
        assert_eq!(s.guide_y, None);
    }

    #[test]
    fn first_of_equal_moves_wins() {
        // left edge 2 px past 8, right edge 2 px short of 32: same |diff|, the left edge (checked first) wins.
        let s = snap(Rect { x: 10.0, y: 0.0, w: 20.0, h: 1.0 }, &[8.0, 32.0], &[], 6.0);
        assert_eq!(s.dx, -2.0);
        assert_eq!(s.guide_x, Some(8.0));
    }
}
