//! N1 (docs/plans/platform/native-ui-plan.md): draws a scene with Skia, set up like the browser's 2D canvas, and
//! writes raw RGBA (unpremultiplied, like getImageData) for scripts/bench/n1-skia-identity.mjs to compare.
//!
//!   flyer-skia-probe <scene.json> <out.rgba>
//! scene: { w, h, ops: [...], text: { edging, subpixel, hinting, shaper, baselineSnap, linearMetrics } }

mod msvc_stl;

use serde_json::Value;
use skia_safe::{
    font::Edging, surfaces, AlphaType, Color, ColorType, Font, FontHinting, FontMgr, FontStyle, ImageInfo, Paint, PathBuilder, Point,
};

fn color(v: &Value) -> Color {
    let s = v.as_str().unwrap_or("#000000").trim_start_matches('#');
    let n = u32::from_str_radix(s, 16).unwrap_or(0);
    Color::from_rgb((n >> 16) as u8, (n >> 8) as u8, n as u8)
}

fn f(v: &Value, k: &str) -> f32 {
    v[k].as_f64().unwrap_or(0.0) as f32
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let spec: Value = serde_json::from_str(&std::fs::read_to_string(&args[1]).unwrap()).unwrap();
    let (w, h) = (spec["w"].as_i64().unwrap() as i32, spec["h"].as_i64().unwrap() as i32);
    let t = &spec["text"];
    if std::env::var("PROBE_PROPS").is_ok() {
        let d = skia_safe::SurfaceProps::default();
        eprintln!("default contrast {} gamma {}", d.text_contrast(), d.text_gamma());
    }
    // Chromium passes its own text contrast and gamma through SkSurfaceProps; stock Skia uses its build defaults.
    let mut surface = if t.get("contrast").is_some() {
        let props = skia_safe::SurfaceProps::new_with_text_properties(
            skia_safe::SurfacePropsFlags::empty(),
            skia_safe::PixelGeometry::Unknown,
            f(t, "contrast"),
            f(t, "gamma"),
        );
        surfaces::raster(&ImageInfo::new_n32_premul((w, h), None), None, Some(&props)).expect("surface")
    } else {
        surfaces::raster_n32_premul((w, h)).expect("surface")
    };
    let mgr = FontMgr::new();
    {
        let canvas = surface.canvas();
        for o in spec["ops"].as_array().unwrap() {
            let mut paint = Paint::default();
            paint.set_color(color(&o["color"])).set_anti_alias(true);
            match o["op"].as_str().unwrap() {
                "rect" => {
                    canvas.draw_rect(skia_safe::Rect::from_xywh(f(o, "x"), f(o, "y"), f(o, "w"), f(o, "h")), &paint);
                }
                "star" => {
                    // Same points as the browser side: Math.cos/sin in f64, then f32 like Skia's path.
                    let n = o["n"].as_f64().unwrap();
                    let (cx, cy, r1, r2) = (o["cx"].as_f64().unwrap(), o["cy"].as_f64().unwrap(), o["r1"].as_f64().unwrap(), o["r2"].as_f64().unwrap());
                    let mut pb = PathBuilder::new();
                    for i in 0..(n as i32 * 2) {
                        let a = std::f64::consts::PI * i as f64 / n - std::f64::consts::PI / 2.0;
                        let r = if i % 2 == 1 { r2 } else { r1 };
                        let p = Point::new((cx + a.cos() * r) as f32, (cy + a.sin() * r) as f32);
                        if i == 0 {
                            pb.move_to(p);
                        } else {
                            pb.line_to(p);
                        }
                    }
                    pb.close();
                    canvas.draw_path(&pb.detach(), &paint);
                }
                "text" => {
                    let weight = o["weight"].as_i64().unwrap_or(400) as i32;
                    let style = FontStyle::new(weight.into(), skia_safe::font_style::Width::NORMAL, skia_safe::font_style::Slant::Upright);
                    let tf = mgr.match_family_style(o["family"].as_str().unwrap(), style).expect("font");
                    // Blink's FontCacheKey keeps the size as whole hundredths, cut off (float(size) * 100 as unsigned), and builds
                    // the font at that size: 32.6 (32.5999985 as a float) becomes 32.59.
                    let size = if t["blinkSize"].as_bool().unwrap_or(false) { ((f(o, "size") * 100.0) as u32) as f32 / 100.0 } else { f(o, "size") };
                    let mut font = Font::from_typeface(tf, size);
                    font.set_edging(match t["edging"].as_str().unwrap_or("antialias") {
                        "alias" => Edging::Alias,
                        "subpixel" => Edging::SubpixelAntiAlias,
                        _ => Edging::AntiAlias,
                    });
                    font.set_subpixel(t["subpixel"].as_bool().unwrap_or(true));
                    font.set_hinting(match t["hinting"].as_str().unwrap_or("none") {
                        "slight" => FontHinting::Slight,
                        "normal" => FontHinting::Normal,
                        "full" => FontHinting::Full,
                        _ => FontHinting::None,
                    });
                    font.set_baseline_snap(t["baselineSnap"].as_bool().unwrap_or(true));
                    font.set_linear_metrics(t["linearMetrics"].as_bool().unwrap_or(false));
                    let text = o["text"].as_str().unwrap();
                    let origin = Point::new(f(o, "x"), f(o, "y"));
                    if std::env::var("PROBE_MEASURE").is_ok() {
                        // Shaped end x for every prefix, and Skia's own glyph advances, to compare with measureText.
                        let (_, pos, adv) = shape_positions(text, &font);
                        eprintln!("shaped x {:?} advance {}", pos.iter().map(|p| p.x).collect::<Vec<_>>(), adv);
                        let glyphs = font.str_to_glyphs_vec(text);
                        let mut widths = vec![0.0f32; glyphs.len()];
                        font.get_widths(&glyphs, &mut widths);
                        eprintln!("widths {:?}", widths);
                    }
                    let mode = match &t["shaper"] {
                        Value::Bool(true) => "whole",
                        Value::String(s) => s.as_str(),
                        _ => "none",
                    };
                    // SkShaper takes the line's top-left, not the baseline: lift by the font's ascent.
                    let (_, fm) = font.metrics();
                    let top = Point::new(origin.x, origin.y + fm.ascent);
                    if mode == "whole" {
                        let shaper = skia_safe::Shaper::new(None);
                        if let Some((blob, _)) = shaper.shape_text_blob(text, &font, true, 1e6, top) {
                            canvas.draw_text_blob(&blob, (0, 0), &paint);
                        }
                    } else if mode == "words" {
                        // Like Blink's CachingWordShaper: each word and each space shaped on its own, so kerning
                        // never crosses a space.
                        let mut segs: Vec<&str> = Vec::new();
                        let mut start = 0;
                        for (i, c) in text.char_indices() {
                            if c == ' ' {
                                if i > start {
                                    segs.push(&text[start..i]);
                                }
                                segs.push(&text[i..i + 1]);
                                start = i + 1;
                            }
                        }
                        if start < text.len() {
                            segs.push(&text[start..]);
                        }
                        let mut glyphs = Vec::new();
                        let mut pos = Vec::new();
                        let mut x = 0.0f32;
                        for seg in segs {
                            let (g, p, adv) = shape_positions(seg, &font);
                            glyphs.extend(g);
                            pos.extend(p.into_iter().map(|q| Point::new(q.x + x, q.y)));
                            x += adv;
                        }
                        canvas.draw_glyphs_at(&glyphs[..], &pos[..], origin, &font, &paint);
                    } else {
                        canvas.draw_str(text, origin, &font, &paint);
                    }
                }
                other => panic!("unknown op {other}"),
            }
        }
    }
    // Unpremultiplied RGBA, like getImageData.
    let info = ImageInfo::new((w, h), ColorType::RGBA8888, AlphaType::Unpremul, None);
    let mut px = vec![0u8; (w * h * 4) as usize];
    assert!(surface.read_pixels(&info, &mut px, (w * 4) as usize, (0, 0)));
    std::fs::write(&args[2], px).unwrap();
}

/// Records the shaper's glyphs and positions (relative to the run start), so we can see and adjust them.
#[derive(Default)]
struct Collect {
    glyphs: Vec<skia_safe::GlyphId>,
    positions: Vec<Point>,
    run_g: Vec<skia_safe::GlyphId>,
    run_p: Vec<Point>,
    x: f32,
}

impl skia_safe::shaper::RunHandler for Collect {
    fn begin_line(&mut self) {}
    fn run_info(&mut self, _: &skia_safe::shaper::run_handler::RunInfo) {}
    fn commit_run_info(&mut self) {}
    fn run_buffer(&mut self, info: &skia_safe::shaper::run_handler::RunInfo) -> skia_safe::shaper::run_handler::Buffer<'_> {
        self.run_g = vec![0; info.glyph_count];
        self.run_p = vec![Point::default(); info.glyph_count];
        skia_safe::shaper::run_handler::Buffer::new(&mut self.run_g, &mut self.run_p, Point::new(self.x, 0.0))
    }
    fn commit_run_buffer(&mut self, info: &skia_safe::shaper::run_handler::RunInfo) {
        self.glyphs.extend_from_slice(&self.run_g);
        self.positions.extend_from_slice(&self.run_p);
        self.x += info.advance.x;
    }
    fn commit_line(&mut self) {}
}

pub fn shape_positions(text: &str, font: &Font) -> (Vec<skia_safe::GlyphId>, Vec<Point>, f32) {
    let mut c = Collect::default();
    skia_safe::Shaper::new(None).shape(text, font, true, 1e6, &mut c);
    (c.glyphs, c.positions, c.x)
}
