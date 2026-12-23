//! `src/model/presets.ts`, line by line.

use crate::js;
use crate::json::{Obj, Value};

pub struct Preset {
    pub id: &'static str,
    pub label: &'static str,
    pub group: &'static str,
    pub trim_w: f64,
    pub trim_h: f64,
    pub bleed: f64,
    /// top, right, bottom, left
    pub safe: [f64; 4],
}

const DPI: f64 = 300.0;
fn mm(v: f64) -> f64 {
    js::round((v / 25.4) * DPI)
}
fn inch(v: f64) -> f64 {
    js::round(v * DPI)
}

pub fn presets() -> Vec<Preset> {
    let all = |v: f64| [v, v, v, v];
    vec![
        Preset { id: "ig-3x4", label: "Instagram 3:4 — 1080×1440", group: "Social", trim_w: 1080.0, trim_h: 1440.0, bleed: 0.0, safe: all(54.0) },
        Preset { id: "portrait-9x16", label: "9:16 — 1080×1920", group: "Social", trim_w: 1080.0, trim_h: 1920.0, bleed: 0.0, safe: [240.0, 130.0, 440.0, 54.0] },
        Preset { id: "ig-portrait", label: "Instagram 4:5 — 1080×1350", group: "Social", trim_w: 1080.0, trim_h: 1350.0, bleed: 0.0, safe: all(54.0) },
        Preset { id: "story", label: "Story / TikTok 9:16 — 1080×1920", group: "Social", trim_w: 1080.0, trim_h: 1920.0, bleed: 0.0, safe: [250.0, 54.0, 250.0, 54.0] },
        Preset { id: "square", label: "Square 1:1 — 1080×1080", group: "Social", trim_w: 1080.0, trim_h: 1080.0, bleed: 0.0, safe: all(54.0) },
        Preset { id: "fb-event", label: "Facebook Event 1.91:1 — 1920×1005", group: "Social", trim_w: 1920.0, trim_h: 1005.0, bleed: 0.0, safe: all(60.0) },
        Preset { id: "a5", label: "A5 Handbill — 148×210 mm + 3 mm bleed", group: "Print", trim_w: mm(148.0), trim_h: mm(210.0), bleed: mm(3.0), safe: all(mm(5.0)) },
        Preset { id: "half-letter", label: "Half-Letter — 5.5×8.5″ + 0.125″ bleed", group: "Print", trim_w: inch(5.5), trim_h: inch(8.5), bleed: inch(0.125), safe: all(inch(0.1875)) },
        Preset { id: "tabloid", label: "Poster 11×17″ + 0.125″ bleed", group: "Print", trim_w: inch(11.0), trim_h: inch(17.0), bleed: inch(0.125), safe: all(inch(0.25)) },
    ]
}

pub const DEFAULT_PRESET_ID: &str = "ig-3x4";

pub fn get_preset(id: &str) -> Preset {
    let mut all = presets();
    let i = all.iter().position(|p| p.id == id).or_else(|| all.iter().position(|p| p.id == DEFAULT_PRESET_ID)).unwrap();
    all.swap_remove(i)
}

/// `artboardFromPreset` as the object the TypeScript builds (same key order).
pub fn artboard_from_preset(id: &str, background: &str) -> Value {
    let p = get_preset(id);
    let mut safe = Obj::new();
    for (k, v) in ["top", "right", "bottom", "left"].iter().zip(p.safe) {
        safe.set(*k, Value::Num(v));
    }
    let mut o = Obj::new();
    o.set("presetId", Value::Str(p.id.into()));
    o.set("width", Value::Num(p.trim_w + 2.0 * p.bleed));
    o.set("height", Value::Num(p.trim_h + 2.0 * p.bleed));
    o.set("bleed", Value::Num(p.bleed));
    o.set("safe", Value::Obj(safe));
    o.set("background", Value::Str(background.into()));
    Value::Obj(o)
}
