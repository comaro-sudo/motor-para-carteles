//! A browser 2D canvas on Skia, set up like Blink's software canvas (docs/plans/platform/native-ui-plan.md, N1).
//! It runs 2D-canvas calls in the recorded-trace format of scripts/bench/n1-replay.mjs (`[canvas id, call,
//! args…]`) and checks measureText widths and getImageData reads against the browser's when the trace has them.
//! Used by the trace replayer (`flyer-render-replay`) and by the renderer that draws a flyer itself.
//!
//! Settings found in N1 step 1 (bench/results/2026-12-23-arm64-n1-skia.json): font edging subpixel, subpixel
//! positions, slight hinting, baseline snap; surface text contrast 1, gamma 0; words shaped one by one (Blink's
//! word cache, no kerning across spaces); font size cut to hundredths (Blink's FontCacheKey).


use serde_json::{json, Value};
use skia_safe::{
    canvas::SrcRectConstraint, color_filters, font::Edging, gradient_shader, image_filters, surfaces, AlphaType,
    BlendMode, BlurStyle, Color4f, ColorType, CubicResampler, Data, FilterMode, Font, FontHinting, FontMgr, FontStyle,
    GlyphId, Image, ImageInfo, MaskFilter, Matrix, MipmapMode, Paint, PaintStyle, PathBuilder, Point, Rect,
    SamplingOptions, Surface, SurfaceProps, SurfacePropsFlags, PixelGeometry, Typeface,
};
use std::collections::{BTreeMap, HashMap};

fn env_flag(k: &str) -> bool {
    std::env::var(k).is_ok()
}

#[derive(Clone)]
enum Style {
    Color(Color4f),
    Grad(i64),
}

#[derive(Clone)]
struct FontSpec {
    family: String,
    /// The other families in the CSS list, generics mapped to Chromium's Windows defaults; ends with the standard
    /// font (Times New Roman) when the list names no generic, like Blink's font fallback list.
    rest: Vec<String>,
    weight: i32,
    italic: bool,
    size: f32,
}

#[derive(Clone)]
struct State {
    /// Blink keeps the transform in doubles (AffineTransform): a c e / b d f.
    m: [f64; 6],
    fill: Style,
    stroke: Style,
    line_width: f32,
    miter: f32,
    join: String,
    cap: String,
    alpha: f32,
    shadow_x: f32,
    shadow_y: f32,
    shadow_blur: f32,
    shadow_color: Color4f,
    font: FontSpec,
    align: String,
    baseline: String,
    kerning: bool,
    smoothing: bool,
    quality: String,
}

impl Default for State {
    fn default() -> Self {
        State {
            m: [1.0, 0.0, 0.0, 1.0, 0.0, 0.0],
            fill: Style::Color(Color4f::new(0.0, 0.0, 0.0, 1.0)),
            stroke: Style::Color(Color4f::new(0.0, 0.0, 0.0, 1.0)),
            line_width: 1.0,
            miter: 10.0,
            join: "miter".into(),
            cap: "butt".into(),
            alpha: 1.0,
            shadow_x: 0.0,
            shadow_y: 0.0,
            shadow_blur: 0.0,
            shadow_color: Color4f::new(0.0, 0.0, 0.0, 0.0),
            font: FontSpec { family: "Arial".into(), rest: vec![], weight: 400, italic: false, size: 10.0 },
            align: "start".into(),
            baseline: "alphabetic".into(),
            kerning: true,
            smoothing: true,
            quality: "low".into(),
        }
    }
}

struct Cv {
    w: i32,
    h: i32,
    surface: Option<Surface>,
    state: State,
    stack: Vec<State>,
    path: PathBuilder,
}

struct Grad {
    p: [f32; 4],
    stops: Vec<(f32, Color4f)>,
}

/// The browser's canvases, gradients and decoded bitmaps for one render.
pub struct Ctx {
    canvases: HashMap<i64, Cv>,
    grads: HashMap<i64, Grad>,
    bitmaps: HashMap<String, Image>,
    bitmap_dir: String,
    fonts: Fonts,
    blobs: Vec<Vec<u8>>,
    unsupported: BTreeMap<String, u32>,
    measure_mismatch: u32,
    measure_count: u32,
    measure_first: Vec<Value>,
    get_mismatch: u32,
    get_count: u32,
    get_first: Option<usize>,
    missing_glyphs: u32,
    final_px: Option<Vec<u8>>,
    check_fail: u32,
    check_first: Vec<Value>,
}

fn props() -> SurfaceProps {
    SurfaceProps::new_with_text_properties(SurfacePropsFlags::empty(), PixelGeometry::Unknown, 1.0, 0.0)
}

fn make_surface(w: i32, h: i32) -> Option<Surface> {
    if w <= 0 || h <= 0 {
        return None;
    }
    // Chromium's canvas surfaces are sRGB-tagged (N1_LEGACY_CS=1: untagged, Skia's legacy mode).
    let cs = if env_flag("N1_LEGACY_CS") { None } else { Some(skia_safe::ColorSpace::new_srgb()) };
    surfaces::raster(&ImageInfo::new_n32_premul((w, h), cs), None, Some(&props()))
}

fn num(v: &Value) -> f64 {
    v.as_f64().unwrap_or(f64::NAN)
}

/// CSS colors as Konva and the app write them: #rgb, #rrggbb, #rrggbbaa, rgb(), rgba(), a few names.
fn parse_color(s: &str) -> Option<Color4f> {
    let s = s.trim().to_ascii_lowercase();
    let b = |v: u32| v as f32 / 255.0;
    if let Some(h) = s.strip_prefix('#') {
        let n = u32::from_str_radix(h, 16).ok()?;
        return Some(match h.len() {
            3 => Color4f::new(b(((n >> 8) & 15) * 17), b(((n >> 4) & 15) * 17), b((n & 15) * 17), 1.0),
            6 => Color4f::new(b((n >> 16) & 255), b((n >> 8) & 255), b(n & 255), 1.0),
            8 => Color4f::new(b(n >> 24), b((n >> 16) & 255), b((n >> 8) & 255), b(n & 255)),
            _ => return None,
        });
    }
    if let Some(inner) = s.strip_prefix("rgba(").or_else(|| s.strip_prefix("rgb(")) {
        let parts: Vec<f32> = inner.trim_end_matches(')').split(',').map(|p| p.trim().parse::<f32>().unwrap_or(0.0)).collect();
        // Blink rounds rgb() channels to whole numbers and keeps alpha as a float.
        let ch = |v: f32| v.round().clamp(0.0, 255.0) / 255.0;
        let a = if parts.len() > 3 { parts[3].clamp(0.0, 1.0) } else { 1.0 };
        return Some(Color4f::new(ch(parts[0]), ch(parts[1]), ch(parts[2]), a));
    }
    Some(match s.as_str() {
        "black" => Color4f::new(0.0, 0.0, 0.0, 1.0),
        "white" => Color4f::new(1.0, 1.0, 1.0, 1.0),
        "transparent" => Color4f::new(0.0, 0.0, 0.0, 0.0),
        "red" => Color4f::new(1.0, 0.0, 0.0, 1.0),
        _ => return None,
    })
}

/// Konva's font string: "<style> <variant> <weight> <size>px <family>" (some parts optional).
/// Chromium's default generic families on Windows (standard = serif = Times New Roman).
fn generic(name: &str) -> Option<&'static str> {
    match name.to_ascii_lowercase().as_str() {
        "sans-serif" | "system-ui" => Some("Arial"),
        "serif" => Some("Times New Roman"),
        "monospace" => Some("Consolas"),
        "cursive" => Some("Comic Sans MS"),
        "fantasy" => Some("Impact"),
        _ => None,
    }
}

fn parse_font(s: &str) -> Option<FontSpec> {
    let px = s.find("px ")?;
    let head = &s[..px];
    let names: Vec<String> = s[px + 3..].split(',').map(|f| f.trim().trim_matches('"').trim_matches('\'').to_string()).filter(|f| !f.is_empty()).collect();
    let has_generic = names.iter().any(|n| generic(n).is_some());
    let mut fams: Vec<String> = names.iter().map(|n| generic(n).unwrap_or(n).to_string()).collect();
    if !has_generic {
        fams.push("Times New Roman".into());
    }
    let family = fams.remove(0);
    let mut toks: Vec<&str> = head.split_whitespace().collect();
    let size: f32 = toks.pop()?.parse().ok()?;
    let mut spec = FontSpec { family, rest: fams, weight: 400, italic: false, size };
    for t in toks {
        match t {
            "italic" | "oblique" => spec.italic = true,
            "bold" => spec.weight = 700,
            "normal" | "small-caps" => {}
            n => {
                if let Ok(w) = n.parse() {
                    spec.weight = w
                }
            }
        }
    }
    Some(spec)
}

/// The app's fonts (`fonts.json` and the files beside it) and the typefaces loaded so far. Cheap to clone and
/// shared between renders and threads (flyer-render R6), so each font file is read and parsed once.
#[derive(Clone)]
pub struct FontStore {
    bundled: std::sync::Arc<Vec<(String, i32, bool, String)>>,
    dir: String,
    cache: std::sync::Arc<std::sync::Mutex<HashMap<(String, i32, bool), (Typeface, bool)>>>,
}

impl FontStore {
    pub fn new(fonts_dir: &str) -> FontStore {
        let fonts_json: Value = serde_json::from_str(&std::fs::read_to_string(format!("{fonts_dir}/fonts.json")).unwrap()).unwrap();
        let bundled = fonts_json["faces"]
            .as_array()
            .unwrap()
            .iter()
            .map(|f| (f["family"].as_str().unwrap().to_string(), f["weight"].as_i64().unwrap() as i32, f["italic"].as_bool().unwrap_or(false), f["file"].as_str().unwrap().to_string()))
            .collect();
        FontStore { bundled: std::sync::Arc::new(bundled), dir: fonts_dir.to_string(), cache: Default::default() }
    }
}

/// An image from unpremultiplied RGBA pixels, made as `Ctx::add_bitmap_rgba` makes bitmaps (premultiplied N32, as
/// ImageBitmaps are in the browser). Immutable, so one image can serve many renders.
pub fn bitmap_image(w: i32, h: i32, rgba: &[u8]) -> Option<Image> {
    let ii = ImageInfo::new((w, h), ColorType::RGBA8888, AlphaType::Unpremul, None);
    let mut s = make_surface(w, h)?;
    let _ = s.canvas().write_pixels(&ii, rgba, w as usize * 4, (0, 0));
    Some(s.image_snapshot())
}

struct Fonts {
    mgr: FontMgr,
    store: FontStore,
}

impl Fonts {
    /// The typeface for a spec, and whether Blink would embolden it (bold asked, only a light face there).
    fn get(&mut self, f: &FontSpec) -> Option<(Typeface, bool)> {
        let key = (f.family.to_ascii_lowercase(), f.weight, f.italic);
        if let Some(t) = self.store.cache.lock().unwrap().get(&key) {
            return Some(t.clone());
        }
        let faces: Vec<_> = self.store.bundled.iter().filter(|b| b.0.eq_ignore_ascii_case(&f.family) && b.2 == f.italic).collect();
        let r = if !faces.is_empty() {
            // CSS weight matching, simplified: the closest weight, heavier first when asking for bold.
            let best = faces
                .iter()
                .min_by_key(|b| {
                    let d = (b.1 - f.weight).abs();
                    if f.weight >= 400 && b.1 < f.weight { d * 2 + 1 } else { d * 2 }
                })
                .unwrap();
            let bytes = std::fs::read(format!("{}/{}", self.store.dir, best.3)).expect("font file");
            let tf = self.mgr.new_from_data(Data::new_copy(&bytes), None).expect("typeface");
            (tf, f.weight >= 600 && best.1 < 600)
        } else {
            let style = FontStyle::new(
                f.weight.into(),
                skia_safe::font_style::Width::NORMAL,
                if f.italic { skia_safe::font_style::Slant::Italic } else { skia_safe::font_style::Slant::Upright },
            );
            let mut tf = match self.mgr.match_family_style(&f.family, style) {
                Some(t) => t,
                None => return None,
            };
            // A variable system font (Bahnschrift): WebView2 doesn't use its named instances (Bold, SemiBold...).
            // It draws the default face, with the fake bold for 600 and up, like any family without a bold face.
            // Found in S5 (native-ui-plan.md §7): identical that way, 3,350 pixels off with the Bold instance.
            // Checked for 700 only; lighter weights are assumed to get the default face too.
            let wght = skia_safe::FourByteTag::from_chars('w', 'g', 'h', 't');
            if tf.variation_design_parameters().map_or(false, |a| a.iter().any(|x| x.tag == wght)) && !env_flag("N1_DWRITE_INSTANCES") {
                tf = self
                    .mgr
                    .match_family_style(&f.family, FontStyle::new(skia_safe::font_style::Weight::NORMAL, style.width(), style.slant()))
                    .unwrap_or(tf);
            }
            if std::env::var_os("N1_FONT_DEBUG").is_some() {
                eprintln!("font {} {}: style weight {} position {:?}", f.family, f.weight, *tf.font_style().weight(), tf.variation_design_position());
            }
            let bold = f.weight >= 600 && *tf.font_style().weight() < 600;
            (tf, bold)
        };
        self.store.cache.lock().unwrap().insert(key, r.clone());
        Some(r)
    }
}

/// One font's glyphs in a shaped string (a fallback font gets its own run).
struct Run {
    font: Font,
    glyphs: Vec<GlyphId>,
    pos: Vec<Point>,
}

/// Shaped with HarfBuzz word by word like Blink's CachingWordShaper. Each character takes the first font that has
/// it: `font`, then `fallbacks` (the CSS list), then DirectWrite's system fallback (`mgr`), like Blink's font
/// fallback list. Returns the runs and the width.
fn shape(text: &str, font: &Font, fallbacks: &[Font], kerning: bool, mgr: &FontMgr, bold: bool) -> (Vec<Run>, f32) {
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
    // The font for one character.
    let mut system: Vec<Font> = Vec::new();
    let mut pick = |c: char| -> Font {
        if font.unichar_to_glyph(c as i32) != 0 || c == ' ' {
            return font.clone();
        }
        if let Some(f) = fallbacks.iter().chain(system.iter()).find(|f| f.unichar_to_glyph(c as i32) != 0) {
            return f.clone();
        }
        let tf = font.typeface();
        let name = tf.family_name();
        // Blink's Windows fallback picks Han characters' font by script (Microsoft YaHei for a non-CJK page; found in
        // S5, native-ui-plan.md §7: DirectWrite alone gives Yu Gothic UI). Everything else: DirectWrite's fallback.
        let han = matches!(c as u32, 0x3400..=0x4dbf | 0x4e00..=0x9fff | 0xf900..=0xfaff | 0x20000..=0x3134f);
        let by_script = if han { mgr.match_family_style("Microsoft YaHei", tf.font_style()).filter(|t| t.unichar_to_glyph(c as i32) != 0) } else { None };
        // DirectWrite's character fallback can hand back a simulated bold face (wider advances); Blink uses the
        // family's real face and its own fake bold, so look the family up again (no simulations, SkUserConfig.h).
        let found = by_script.or_else(|| {
            mgr.match_family_style_character(&name, tf.font_style(), &[], c as i32)
                .map(|t| mgr.match_family_style(&t.family_name(), tf.font_style()).filter(|r| r.unichar_to_glyph(c as i32) != 0).unwrap_or(t))
        });
        if std::env::var_os("N1_FONT_DEBUG").is_some() {
            eprintln!("fallback {:?} -> {:?}", c, found.as_ref().map(|t| t.family_name()));
        }
        match found {
            Some(t) => {
                let mut f = font.clone();
                // Blink's fake bold for a fallback face that isn't bold.
                f.set_embolden(bold && *t.font_style().weight() < 600);
                f.set_typeface(t);
                system.push(f.clone());
                f
            }
            None => font.clone(),
        }
    };
    let mut runs = Vec::new();
    let mut x = 0.0f32;
    // Width like Blink: each word's advances are summed exactly and rounded to float once (patched SkShaper,
    // native-ui-plan.md §6), then the words are added up in float.
    let shaper = skia_safe::Shaper::new(None);
    // fontKerning "none": Blink turns HarfBuzz's kern feature off.
    let kern_off = [skia_safe::shaper::Feature { tag: u32::from_be_bytes(*b"kern"), value: 0, start: 0, end: usize::MAX }];
    let features: &[skia_safe::shaper::Feature] = if kerning { &[] } else { &kern_off };
    for seg in segs {
        // Split the word where the font changes.
        let mut parts: Vec<(Font, &str)> = Vec::new();
        let mut from = 0;
        let mut cur: Option<Font> = None;
        for (i, c) in seg.char_indices() {
            let f = pick(c);
            if let Some(p) = &cur {
                if p.typeface().unique_id() != f.typeface().unique_id() || p.is_embolden() != f.is_embolden() {
                    parts.push((p.clone(), &seg[from..i]));
                    from = i;
                }
            }
            cur = Some(f);
        }
        if let Some(p) = cur {
            parts.push((p, &seg[from..]));
        }
        // The word starts at `x`: SkShaper adds the exact in-word advance to it and rounds once, like Blink.
        let mut c = Collect { start: x, ..Default::default() };
        for (f, part) in parts {
            let mut fi = skia_safe::Shaper::new_trivial_font_run_iterator(&f, part.len());
            let mut bi = skia_safe::Shaper::new_bidi_run_iterator(part, 0).expect("bidi");
            let mut si = skia_safe::Shaper::new_hb_icu_script_run_iterator(part);
            let mut li = skia_safe::Shaper::new_std_language_run_iterator(part).expect("language");
            shaper.shape_with_iterators_and_features(part, &mut fi, &mut bi, &mut si, &mut li, features, 1e6, &mut c);
        }
        runs.extend(c.runs);
        x += c.x;
    }
    (runs, x)
}

#[derive(Default)]
struct Collect {
    runs: Vec<Run>,
    run_g: Vec<GlyphId>,
    run_p: Vec<Point>,
    x: f32,
    start: f32,
}

impl skia_safe::shaper::RunHandler for Collect {
    fn begin_line(&mut self) {}
    fn run_info(&mut self, _: &skia_safe::shaper::run_handler::RunInfo) {}
    fn commit_run_info(&mut self) {}
    fn run_buffer(&mut self, info: &skia_safe::shaper::run_handler::RunInfo) -> skia_safe::shaper::run_handler::Buffer<'_> {
        self.run_g = vec![0; info.glyph_count];
        self.run_p = vec![Point::default(); info.glyph_count];
        skia_safe::shaper::run_handler::Buffer::new(&mut self.run_g, &mut self.run_p, Point::new(self.start + self.x, 0.0))
    }
    fn commit_run_buffer(&mut self, info: &skia_safe::shaper::run_handler::RunInfo) {
        self.runs.push(Run { font: info.font.clone(), glyphs: std::mem::take(&mut self.run_g), pos: std::mem::take(&mut self.run_p) });
        self.x += info.advance.x;
    }
    fn commit_line(&mut self) {}
}

fn mat(m: &[f64; 6]) -> Matrix {
    Matrix::new_all(m[0] as f32, m[2] as f32, m[4] as f32, m[1] as f32, m[3] as f32, m[5] as f32, 0.0, 0.0, 1.0)
}

fn mul(a: &[f64; 6], b: &[f64; 6]) -> [f64; 6] {
    // a · b for affine [a b c d e f] (x' = a x + c y + e).
    [
        a[0] * b[0] + a[2] * b[1],
        a[1] * b[0] + a[3] * b[1],
        a[0] * b[2] + a[2] * b[3],
        a[1] * b[2] + a[3] * b[3],
        a[0] * b[4] + a[2] * b[5] + a[4],
        a[1] * b[4] + a[3] * b[5] + a[5],
    ]
}

fn inv(m: &[f64; 6]) -> Option<[f64; 6]> {
    let det = m[0] * m[3] - m[1] * m[2];
    if det == 0.0 || !det.is_finite() {
        return None;
    }
    let (a, b, c, d, e, f) = (m[3] / det, -m[1] / det, -m[2] / det, m[0] / det, 0.0, 0.0);
    let mut r = [a, b, c, d, e, f];
    r[4] = -(r[0] * m[4] + r[2] * m[5]);
    r[5] = -(r[1] * m[4] + r[3] * m[5]);
    Some(r)
}

/// Blink's middle baseline: half of the ascent minus the descent of `SimpleFontData::NormalizedTypoAscentAndDescent`,
/// the OS/2 typo ascender and descender scaled to the em size (`NormalizeEmHeightMetrics`, LayoutUnits of 1/64 px),
/// or the font's rounded ascent and descent when the font has no usable typo metrics.
fn middle_baseline(font: &Font, size: f32) -> f32 {
    let layout_round = |v: f32| (v * 64.0).round() / 64.0;
    let normalize = |ascent: f32, height: f32| -> Option<(f32, f32)> {
        if height <= 0.0 || ascent < 0.0 || ascent > height {
            return None;
        }
        let a = layout_round(ascent * size / height);
        Some((a, layout_round(size) - a))
    };
    let typeface = font.typeface();
    let typo = typeface.copy_table_data(u32::from_be_bytes(*b"OS/2")).and_then(|d| {
        let b = d.as_bytes();
        (b.len() >= 72).then(|| (i16::from_be_bytes([b[68], b[69]]), i16::from_be_bytes([b[70], b[71]])))
    });
    let hd = typo
        .filter(|(asc, _)| *asc > 0)
        .and_then(|(asc, desc)| normalize(asc as f32, asc as f32 - desc as f32))
        .or_else(|| {
            let (_, m) = font.metrics();
            let (a, d) = ((-m.ascent + 0.5).floor(), (m.descent + 0.5).floor());
            normalize(a, a + d)
        });
    match hd {
        Some((a, d)) => (a - d) / 2.0,
        None => 0.0,
    }
}

pub fn fnv(d: &[u8]) -> u32 {
    let mut h: u32 = 0x811c9dc5;
    for &b in d {
        h = (h ^ b as u32).wrapping_mul(0x01000193);
    }
    h
}

impl Ctx {
    /// `bitmap_dir`: the recorded bitmaps (`bm-<key>.png`), for traces; `fonts_dir`: the bundled fonts and their
    /// `fonts.json`; `blobs`: the trace's binary arguments (putImageData pixels).
    pub fn new(bitmap_dir: &str, fonts_dir: &str, blobs: Vec<Vec<u8>>) -> Ctx {
        Self::with_fonts(bitmap_dir, &FontStore::new(fonts_dir), blobs)
    }

    /// Like `new`, with fonts that other renders share.
    pub fn with_fonts(bitmap_dir: &str, fonts: &FontStore, blobs: Vec<Vec<u8>>) -> Ctx {
        Ctx {
            canvases: HashMap::new(),
            grads: HashMap::new(),
            bitmaps: HashMap::new(),
            bitmap_dir: bitmap_dir.to_string(),
            fonts: Fonts { mgr: FontMgr::new(), store: fonts.clone() },
            blobs,
            unsupported: BTreeMap::new(),
            measure_mismatch: 0,
            measure_count: 0,
            measure_first: vec![],
            get_mismatch: 0,
            get_count: 0,
            get_first: None,
            missing_glyphs: 0,
            final_px: None,
            check_fail: 0,
            check_first: vec![],
        }
    }

    /// A decoded image under a bitmap key (`{"bitmap": key}` arguments), instead of a file in the bitmap folder.
    pub fn add_bitmap(&mut self, key: &str, img: Image) {
        self.bitmaps.insert(key.to_string(), img);
    }

    /// A bitmap from its unpremultiplied RGBA pixels (as getImageData gives them), made the way the replayer makes
    /// the recorded `bm-<key>.png` files into images, so both paths draw the same.
    pub fn add_bitmap_rgba(&mut self, key: &str, w: i32, h: i32, rgba: &[u8]) -> Option<()> {
        self.bitmaps.insert(key.to_string(), bitmap_image(w, h, rgba)?);
        Some(())
    }

    /// The width measureText gives on canvas `id` with its current font (what Konva's text layout asks for).
    pub fn measure(&mut self, id: i64, text: &str) -> f32 {
        let st = self.canvases[&id].state.clone();
        let (font, fallbacks) = self.font_for(&st);
        shape(text, &font, &fallbacks, st.kerning, &self.fonts.mgr, st.font.weight >= 600).1
    }

    /// measureText's `fontBoundingBoxAscent` and `fontBoundingBoxDescent` (alphabetic baseline) on canvas `id`:
    /// Blink's `FontMetrics` of the primary font, its Skia ascent and descent rounded to whole pixels
    /// (`FontMetrics::AscentDescentWithHacks`; the subpixel and Linux adjustments don't apply on Windows at these sizes).
    pub fn font_bounding_box(&mut self, id: i64) -> (f64, f64) {
        let st = self.canvases[&id].state.clone();
        let (font, _) = self.font_for(&st);
        let (_, m) = font.metrics();
        let round = |v: f32| (v + 0.5).floor() as f64;
        (round(-m.ascent), round(m.descent))
    }

    /// Adds a binary argument (a canvas's earlier pixels, putImageData pixels); its index for the call.
    /// `getImageData(x, y, w, h)`'s pixels on canvas `id` (unpremultiplied RGBA; transparent black off the canvas).
    pub fn read_pixels(&mut self, id: i64, x: i32, y: i32, w: i32, h: i32) -> Vec<u8> {
        let mut px = vec![0u8; (w * h * 4).max(0) as usize];
        if let Some(s) = self.canvases.get_mut(&id).and_then(|c| c.surface.as_mut()) {
            let info = ImageInfo::new((w, h), ColorType::RGBA8888, AlphaType::Unpremul, None);
            s.read_pixels(&info, &mut px, (w * 4) as usize, (x, y));
        }
        px
    }

    /// The binary arguments so far (putImageData pixels, canvases' earlier pixels), by blob index.
    pub fn blobs(&self) -> &[Vec<u8>] {
        &self.blobs
    }

    pub fn add_blob(&mut self, b: Vec<u8>) -> usize {
        self.blobs.push(b);
        self.blobs.len() - 1
    }

    /// Canvas `id`'s size, 0×0 if there is no such canvas.
    pub fn size(&self, id: i64) -> (i32, i32) {
        self.canvases.get(&id).map(|c| (c.w, c.h)).unwrap_or((0, 0))
    }

    /// The pixels of the `final` call, unpremultiplied RGBA.
    pub fn take_final(&mut self) -> Option<Vec<u8>> {
        self.final_px.take()
    }

    /// What differed from the browser and what isn't supported.
    pub fn report(&self) -> Value {
        json!({
            "measureText": self.measure_count, "measureMismatch": self.measure_mismatch, "measureFirst": self.measure_first,
            "getImageData": self.get_count, "getMismatch": self.get_mismatch, "getFirstOp": self.get_first,
            "missingGlyphs": self.missing_glyphs, "checkFail": self.check_fail, "checkFirst": self.check_first, "unsupported": self.unsupported,
        })
    }

    fn note(&mut self, k: impl Into<String>) {
        *self.unsupported.entry(k.into()).or_insert(0) += 1;
    }

    fn style_paint(&mut self, st: &State, style: &Style) -> Paint {
        let mut p = Paint::default();
        p.set_anti_alias(true);
        match style {
            Style::Color(c) => {
                let mut c = *c;
                c.a *= st.alpha;
                p.set_color4f(c, None);
            }
            Style::Grad(id) => {
                let g = &self.grads[id];
                // Blink hands gradient stops to Skia as 8-bit colors (rgba alpha 0.3 -> 77/255).
                let q = |v: f32| (v * 255.0).round() / 255.0;
                let colors: Vec<Color4f> = g.stops.iter().map(|s| Color4f::new(q(s.1.r), q(s.1.g), q(s.1.b), q(s.1.a))).collect();
                let pos: Vec<f32> = g.stops.iter().map(|s| s.0).collect();
                let premul = env_flag("N1_GRAD_PREMUL");
                let sh = gradient_shader::linear_with_interpolation(
                    ((g.p[0], g.p[1]), (g.p[2], g.p[3])),
                    (&colors[..], if env_flag("N1_LEGACY_CS") { None } else { Some(skia_safe::ColorSpace::new_srgb()) }),
                    &pos[..],
                    skia_safe::TileMode::Clamp,
                    skia_safe::gradient::Interpolation {
                        in_premul: if premul { skia_safe::gradient::interpolation::InPremul::Yes } else { skia_safe::gradient::interpolation::InPremul::No },
                        ..Default::default()
                    },
                    None,
                );
                p.set_shader(sh);
                p.set_alpha_f(st.alpha);
                // "Legacy behavior: gradients are always dithered" (Blink gradient.cc).
                p.set_dither(!env_flag("N1_NO_DITHER"));
            }
        }
        p
    }

    /// The image sampling for a draw; `shrinks`: the image is drawn smaller than it is on both axes (device pixels).
    fn sampling(st: &State, shrinks: bool) -> SamplingOptions {
        if !st.smoothing {
            return SamplingOptions::new(FilterMode::Nearest, MipmapMode::None);
        }
        if let Ok(v) = std::env::var("N1_SAMPLING") {
            return match v.as_str() {
                "nearest" => SamplingOptions::new(FilterMode::Nearest, MipmapMode::None),
                "linear" => SamplingOptions::new(FilterMode::Linear, MipmapMode::None),
                "linear-mipnearest" => SamplingOptions::new(FilterMode::Linear, MipmapMode::Nearest),
                "linear-miplinear" => SamplingOptions::new(FilterMode::Linear, MipmapMode::Linear),
                "mitchell" => SamplingOptions::from(CubicResampler::mitchell()),
                _ => SamplingOptions::from(CubicResampler::catmull_rom()),
            };
        }
        match st.quality.as_str() {
            "medium" => SamplingOptions::new(FilterMode::Linear, MipmapMode::Nearest),
            // Chromium's high quality: mipmaps when shrinking (a soft-fill copy, 1440 → 160 px, matched only with
            // linear filtering between linear mip levels), the cubic filter otherwise.
            "high" if shrinks => SamplingOptions::new(FilterMode::Linear, MipmapMode::Linear),
            "high" => SamplingOptions::from(CubicResampler::mitchell()),
            _ => SamplingOptions::new(FilterMode::Linear, MipmapMode::None),
        }
    }

    fn has_shadow(st: &State) -> bool {
        st.shadow_color.a > 0.0 && (st.shadow_blur > 0.0 || st.shadow_x != 0.0 || st.shadow_y != 0.0)
    }

    /// Draws with Blink's shadow first (cc DrawLooper: shadow ignores the transform, blur sigma = blur / 2).
    /// `image` is the drawn image's destination rect (local space), for images that aren't opaque.
    fn draw_with_shadow(&mut self, id: i64, image: Option<Rect>, draw: &mut dyn FnMut(&skia_safe::Canvas, &Paint), paint: &Paint) {
        let cv = self.canvases.get_mut(&id).unwrap();
        let st = cv.state.clone();
        let Some(surface) = cv.surface.as_mut() else { return };
        let canvas = surface.canvas();
        if env_flag("N1_DOUBLE_MATRIX") {
            canvas.set_matrix(&mat(&st.m).into());
        }
        let cur = canvas.local_to_device();
        let image_like = image.is_some();
        if Self::has_shadow(&st) {
            let sigma = st.shadow_blur * 0.5;
            let mode = std::env::var("N1_SHADOW_MODE").unwrap_or_default();
            if image_like && (mode.is_empty() || mode == "alpha-in") {
                // Blink's ShadowAndForegroundImageFilter on a layer: the image goes in with the global alpha already
                // applied, then one DropShadow filter draws shadow and image together. Same as the filter on the
                // draw's own paint when the alpha is 1; with alpha < 1 only this order matches WebView2 (found
                // 2026-12-25 on a comunicado's slide number: opacity 0.7 + text shadow, 181 bytes off by 1 the other way).
                let mut lp = Paint::default();
                lp.set_image_filter(image_filters::drop_shadow((st.shadow_x, st.shadow_y), (sigma, sigma), st.shadow_color, None, None, None));
                // The layer only needs the image's own rect: outside it the layer is transparent, and the filter
                // still draws the shadow past it. Without bounds Skia blurs a layer the size of the whole canvas
                // (about 100 ms per shadowed logo on a 1080 poster; same pixels, checked on all 166 + 36 flyers).
                let bounds = image.unwrap();
                let mut rec = skia_safe::canvas::SaveLayerRec::default().paint(&lp);
                if !env_flag("N1_LAYER_UNBOUNDED") {
                    rec = rec.bounds(&bounds);
                }
                canvas.save_layer(&rec);
                draw(canvas, paint);
                canvas.restore();
                return;
            }
            if image_like && mode == "filter-paint" {
                // The earlier way: the DropShadow filter on the draw's own paint (Skia applies the alpha after it).
                let mut sp = paint.clone();
                sp.set_image_filter(image_filters::drop_shadow((st.shadow_x, st.shadow_y), (sigma, sigma), st.shadow_color, None, None, None));
                draw(canvas, &sp);
                return;
            }
            if image_like && mode == "paint" {
                // The DropShadow filter set on the draw's own paint (Skia makes the layer), under the CTM.
                let mut sp = paint.clone();
                sp.set_image_filter(image_filters::drop_shadow_only((st.shadow_x, st.shadow_y), (sigma, sigma), st.shadow_color, None, None, None));
                draw(canvas, &sp);
            } else if image_like && mode != "looper" {
                // Non-opaque images: a DropShadow image filter, in device space.
                let mut lp = Paint::default();
                let mut c = st.shadow_color;
                c.a *= 1.0;
                lp.set_image_filter(image_filters::drop_shadow_only((st.shadow_x, st.shadow_y), (sigma, sigma), c, None, None, None));
                canvas.save();
                canvas.reset_matrix();
                canvas.save_layer(&skia_safe::canvas::SaveLayerRec::default().paint(&lp));
                canvas.set_matrix(&cur);
                draw(canvas, paint);
                canvas.restore();
                canvas.restore();
            } else {
                let mut sp = paint.clone();
                if sigma > 0.0 {
                    sp.set_mask_filter(MaskFilter::blur(BlurStyle::Normal, sigma, false));
                }
                sp.set_color_filter(color_filters::blend(st.shadow_color.to_color(), BlendMode::SrcIn));
                canvas.save();
                let shifted = skia_safe::M44::concat(&skia_safe::M44::translate(st.shadow_x, st.shadow_y, 0.0), &cur);
                canvas.set_matrix(&shifted);
                draw(canvas, &sp);
                canvas.restore();
            }
        }
        draw(canvas, paint);
    }

    fn image_of(&mut self, src: &Value) -> Option<Image> {
        if let Some(c) = src.get("canvas").and_then(|v| v.as_i64()) {
            let cv = self.canvases.get_mut(&c)?;
            return cv.surface.as_mut().map(|s| s.image_snapshot());
        }
        if let Some(k) = src.get("bitmap").and_then(|v| v.as_str()) {
            if !self.bitmaps.contains_key(k) {
                let file = std::fs::File::open(format!("{}/bm-{}.png", self.bitmap_dir, k)).ok()?;
                let mut dec = png::Decoder::new(std::io::BufReader::new(file));
                dec.set_transformations(png::Transformations::EXPAND);
                let mut r = dec.read_info().ok()?;
                let mut buf = vec![0; r.output_buffer_size()];
                let info = r.next_frame(&mut buf).ok()?;
                assert_eq!(info.color_type, png::ColorType::Rgba, "bitmap PNG must be RGBA");
                buf.truncate(info.buffer_size());
                self.add_bitmap_rgba(k, info.width as i32, info.height as i32, &buf)?;
            }
            return self.bitmaps.get(k).cloned();
        }
        None
    }

    /// The font, then the fallback list's fonts (see `FontSpec::rest`).
    fn font_for(&mut self, st: &State) -> (Font, Vec<Font>) {
        let size = if env_flag("N1_EXACT_SIZE") { st.font.size } else { ((st.font.size * 100.0) as u32) as f32 / 100.0 };
        let make = |tf: Typeface, embolden: bool| {
            let mut font = Font::from_typeface(tf, size);
            font.set_edging(Edging::SubpixelAntiAlias);
            font.set_subpixel(true);
            font.set_hinting(FontHinting::Slight);
            font.set_baseline_snap(true);
            font.set_embolden(embolden);
            font
        };
        let mut list: Vec<Font> = std::iter::once(st.font.family.clone())
            .chain(st.font.rest.iter().cloned())
            .filter_map(|family| self.fonts.get(&FontSpec { family, rest: vec![], ..st.font.clone() }).map(|(tf, b)| make(tf, b)))
            .collect();
        if list.is_empty() {
            self.note(format!("font {} missing", st.font.family));
            list.push(make(self.fonts.mgr.legacy_make_typeface(None, FontStyle::normal()).expect("default typeface"), false));
        }
        let first = list.remove(0);
        (first, list)
    }

    /// Runs one call: `[canvas id, name, args…]`, or `["canvas", id, …]` for a new canvas. `index` names it in reports.
    pub fn run(&mut self, op: &[Value], index: usize) {
        if op[0].as_str() == Some("canvas") {
            let id = op[1].as_i64().unwrap();
            let (w, h) = (op[2].as_i64().unwrap() as i32, op[3].as_i64().unwrap() as i32);
            let mut surface = None;
            if let Some(b) = op.get(4).and_then(|v| v.as_u64()) {
                // Made before the recording: starts with the pixels it had (state unknown, defaults).
                surface = make_surface(w, h);
                if let Some(s) = surface.as_mut() {
                    let info = ImageInfo::new((w, h), ColorType::RGBA8888, AlphaType::Unpremul, None);
                    let _ = s.canvas().write_pixels(&info, &self.blobs[b as usize], (w * 4) as usize, (0, 0));
                }
            } else if w > 0 && h > 0 {
                // A canvas whose context exists already draws straight away; one without gets a surface at getContext.
                surface = make_surface(w, h);
            }
            self.canvases.insert(id, Cv { w, h, surface, state: State::default(), stack: vec![], path: PathBuilder::new() });
            return;
        }
        let id = op[0].as_i64().unwrap();
        let name = op[1].as_str().unwrap();
        let a = &op[2..];
        if name == "addColorStop" {
            let g = self.grads.get_mut(&a[0].as_i64().unwrap()).unwrap();
            let c = parse_color(a[2].as_str().unwrap_or("")).unwrap_or(Color4f::new(0.0, 0.0, 0.0, 0.0));
            g.stops.push((num(&a[1]) as f32, c));
            // Blink sorts stops (stable) by offset before drawing.
            g.stops.sort_by(|x, y| x.0.partial_cmp(&y.0).unwrap());
            return;
        }
        match name {
            "getContext" => {
                let cv = self.canvases.get_mut(&id).unwrap();
                if cv.surface.is_none() {
                    cv.surface = make_surface(cv.w, cv.h);
                }
            }
            "size" => {
                let cv = self.canvases.get_mut(&id).unwrap();
                let v = num(&a[1]) as i32;
                if a[0].as_str() == Some("width") { cv.w = v } else { cv.h = v }
                // Setting either size clears the canvas and resets the context state.
                cv.surface = make_surface(cv.w, cv.h);
                cv.state = State::default();
                cv.stack.clear();
                cv.path = PathBuilder::new();
            }
            "set" => self.set(id, a[0].as_str().unwrap(), &a[1]),
            "save" => {
                let cv = self.canvases.get_mut(&id).unwrap();
                cv.stack.push(cv.state.clone());
                if let Some(s) = cv.surface.as_mut() {
                    s.canvas().save();
                }
            }
            "restore" => {
                let cv = self.canvases.get_mut(&id).unwrap();
                if let Some(st) = cv.stack.pop() {
                    cv.state = st;
                    if let Some(s) = cv.surface.as_mut() {
                        s.canvas().restore();
                    }
                }
            }
            "transform" | "setTransform" | "translate" | "scale" | "resetTransform" | "rotate" => {
                let v: Vec<f64> = a.iter().map(num).collect();
                let cv = self.canvases.get_mut(&id).unwrap();
                let old = cv.state.m;
                let new = match name {
                    "transform" => mul(&old, &[v[0], v[1], v[2], v[3], v[4], v[5]]),
                    "setTransform" => [v[0], v[1], v[2], v[3], v[4], v[5]],
                    "translate" => mul(&old, &[1.0, 0.0, 0.0, 1.0, v[0], v[1]]),
                    "scale" => mul(&old, &[v[0], 0.0, 0.0, v[1], 0.0, 0.0]),
                    "rotate" => {
                        let (s, c) = v[0].sin_cos();
                        mul(&old, &[c, s, -s, c, 0.0, 0.0])
                    }
                    _ => [1.0, 0.0, 0.0, 1.0, 0.0, 0.0],
                };
                // The path stays where it was on the canvas: map it by old · new⁻¹.
                if !cv.path.is_empty() {
                    if let Some(ni) = inv(&new) {
                        let delta = mul(&ni, &old);
                        cv.path.transform(&mat(&delta));
                    }
                }
                cv.state.m = new;
                if let Some(sf) = cv.surface.as_mut() {
                    let c = sf.canvas();
                    let f = |x: f64| x as f32;
                    match name {
                        "transform" => {
                            c.concat(&Matrix::new_all(f(v[0]), f(v[2]), f(v[4]), f(v[1]), f(v[3]), f(v[5]), 0.0, 0.0, 1.0));
                        }
                        "setTransform" => {
                            c.set_matrix(&Matrix::new_all(f(v[0]), f(v[2]), f(v[4]), f(v[1]), f(v[3]), f(v[5]), 0.0, 0.0, 1.0).into());
                        }
                        "translate" => {
                            c.translate((f(v[0]), f(v[1])));
                        }
                        "scale" => {
                            c.scale((f(v[0]), f(v[1])));
                        }
                        "rotate" => {
                            c.rotate(f(v[0].to_degrees()), None);
                        }
                        _ => {
                            c.reset_matrix();
                        }
                    }
                }
            }
            "beginPath" => self.canvases.get_mut(&id).unwrap().path = PathBuilder::new(),
            "closePath" => {
                self.canvases.get_mut(&id).unwrap().path.close();
            }
            "moveTo" => {
                self.canvases.get_mut(&id).unwrap().path.move_to((num(&a[0]) as f32, num(&a[1]) as f32));
            }
            "lineTo" => {
                self.canvases.get_mut(&id).unwrap().path.line_to((num(&a[0]) as f32, num(&a[1]) as f32));
            }
            "rect" => {
                let r = Rect::from_xywh(num(&a[0]) as f32, num(&a[1]) as f32, num(&a[2]) as f32, num(&a[3]) as f32);
                self.canvases.get_mut(&id).unwrap().path.add_rect(r, None, None);
            }
            // Blink's CanvasPath::arcTo: no current point → moveTo(p1); p1 at the current point, p1 = p2 or no
            // radius → lineTo(p1); otherwise SkPath::arcTo (Path::AddArcTo). Blink's current point is the path's
            // last point (Path::CurrentPoint).
            "arcTo" => {
                let (p1, p2) = (Point::new(num(&a[0]) as f32, num(&a[1]) as f32), Point::new(num(&a[2]) as f32, num(&a[3]) as f32));
                let radius = num(&a[4]) as f32;
                let path = &mut self.canvases.get_mut(&id).unwrap().path;
                match path.get_last_pt() {
                    None => {
                        path.move_to(p1);
                    }
                    Some(cur) if cur == p1 || p1 == p2 || radius == 0.0 => {
                        path.line_to(p1);
                    }
                    Some(_) => {
                        path.arc_to_tangent(p1, p2, radius);
                    }
                }
            }
            "fill" | "stroke" | "clip" => {
                let cv = self.canvases.get_mut(&id).unwrap();
                let path = cv.path.snapshot();
                let st = cv.state.clone();
                if name == "clip" {
                    if let Some(s) = cv.surface.as_mut() {
                        if env_flag("N1_DOUBLE_MATRIX") {
                            s.canvas().set_matrix(&mat(&st.m).into());
                        }
                        s.canvas().clip_path(&path, skia_safe::ClipOp::Intersect, true);
                    }
                    return;
                }
                let mut paint = if name == "fill" { self.style_paint(&st, &st.fill) } else { self.style_paint(&st, &st.stroke) };
                if name == "stroke" {
                    self.stroke_paint(&mut paint, &st);
                }
                self.draw_with_shadow(id, None, &mut |c, p| { c.draw_path(&path, p); }, &paint);
            }
            "fillRect" | "strokeRect" => {
                let r = Rect::from_xywh(num(&a[0]) as f32, num(&a[1]) as f32, num(&a[2]) as f32, num(&a[3]) as f32);
                let st = self.canvases[&id].state.clone();
                let mut paint = if name == "fillRect" { self.style_paint(&st, &st.fill) } else { self.style_paint(&st, &st.stroke) };
                if name == "strokeRect" {
                    self.stroke_paint(&mut paint, &st);
                }
                self.draw_with_shadow(id, None, &mut |c, p| { c.draw_rect(r, p); }, &paint);
            }
            "clearRect" => {
                let r = Rect::from_xywh(num(&a[0]) as f32, num(&a[1]) as f32, num(&a[2]) as f32, num(&a[3]) as f32);
                let cv = self.canvases.get_mut(&id).unwrap();
                let m = mat(&cv.state.m);
                if let Some(s) = cv.surface.as_mut() {
                    let mut p = Paint::default();
                    p.set_blend_mode(BlendMode::Clear);
                    if env_flag("N1_DOUBLE_MATRIX") {
                        s.canvas().set_matrix(&m.into());
                    }
                    s.canvas().draw_rect(r, &p);
                }
            }
            "fillText" | "strokeText" => {
                let text = a[0].as_str().unwrap_or("").to_string();
                let (x, y) = (num(&a[1]) as f32, num(&a[2]) as f32);
                if a.len() > 3 && !a[3].is_null() {
                    self.note(format!("{name} maxWidth"));
                }
                let st = self.canvases[&id].state.clone();
                let (font, fallbacks) = self.font_for(&st);
                // Blink draws at y + GetFontBaseline (TextMetrics::GetFontBaseline).
                let y = match st.baseline.as_str() {
                    "alphabetic" => y,
                    "middle" => (y as f64 + middle_baseline(&font, font.size()) as f64) as f32,
                    other => {
                        self.note(format!("textBaseline {other}"));
                        y
                    }
                };
                let (runs, width) = shape(&text, &font, &fallbacks, st.kerning, &self.fonts.mgr, st.font.weight >= 600);
                self.missing_glyphs += runs.iter().flat_map(|r| r.glyphs.iter()).filter(|g| **g == 0).count() as u32;
                let dx = match st.align.as_str() {
                    "center" => -width / 2.0,
                    "right" | "end" => -width,
                    _ => 0.0,
                };
                let mut paint = if name == "fillText" { self.style_paint(&st, &st.fill) } else { self.style_paint(&st, &st.stroke) };
                if name == "strokeText" {
                    self.stroke_paint(&mut paint, &st);
                }
                let origin = Point::new(x + dx, y);
                self.draw_with_shadow(id, None, &mut |c, p| {
                    for r in &runs {
                        c.draw_glyphs_at(&r.glyphs[..], &r.pos[..], origin, &r.font, p);
                    }
                }, &paint);
            }
            "measureText" => {
                let text = a[0].as_str().unwrap_or("").to_string();
                let st = self.canvases[&id].state.clone();
                let (font, fallbacks) = self.font_for(&st);
                let (_, width) = shape(&text, &font, &fallbacks, st.kerning, &self.fonts.mgr, st.font.weight >= 600);
                let web = a.last().and_then(|v| v.get("width")).map(num).unwrap_or(f64::NAN);
                self.measure_count += 1;
                // N1_MEASURE_ALL=1: list every measureText (for width probes), not just the first 8 mismatches.
                if std::env::var_os("N1_MEASURE_ALL").is_some() {
                    self.measure_first.push(json!({ "text": text, "web": web, "skia": width, "same": (width as f64) == web }));
                }
                if (width as f64) != web {
                    self.measure_mismatch += 1;
                    if self.measure_first.len() < 8 && std::env::var_os("N1_MEASURE_ALL").is_none() {
                        self.measure_first.push(json!({ "text": text, "font": format!("{} {} {}", st.font.weight, st.font.size, st.font.family), "web": web, "skia": width }));
                    }
                }
            }
            "drawImage" => {
                let Some(img) = self.image_of(&a[0]) else {
                    self.note("drawImage source missing");
                    return;
                };
                let v: Vec<f32> = a[1..].iter().map(|x| num(x) as f32).collect();
                let (iw, ih) = (img.width() as f32, img.height() as f32);
                let (src, dst) = match v.len() {
                    2 => (Rect::from_wh(iw, ih), Rect::from_xywh(v[0], v[1], iw, ih)),
                    4 => (Rect::from_wh(iw, ih), Rect::from_xywh(v[0], v[1], v[2], v[3])),
                    _ => (Rect::from_xywh(v[0], v[1], v[2], v[3]), Rect::from_xywh(v[4], v[5], v[6], v[7])),
                };
                let st = self.canvases[&id].state.clone();
                let mut paint = Paint::default();
                // Blink's ShouldDrawImageAntialiased: AA only with rotation/skew, or a destination under one
                // device pixel wide or high.
                let m = &st.m;
                let aa = m[1] != 0.0 || m[2] != 0.0 || (dst.width() as f64 * m[0].abs()) < 1.0 || (dst.height() as f64 * m[3].abs()) < 1.0;
                let aa = match std::env::var("N1_IMAGE_AA").as_deref() { Ok("on") => true, Ok("off") => false, _ => aa };
                paint.set_anti_alias(aa);
                paint.set_alpha_f(st.alpha);
                let (dsx, dsy) = ((m[0] * m[0] + m[1] * m[1]).sqrt(), (m[2] * m[2] + m[3] * m[3]).sqrt());
                let shrinks = (dst.width() as f64 * dsx) < src.width() as f64 && (dst.height() as f64 * dsy) < src.height() as f64;
                let sampling = Self::sampling(&st, shrinks);
                let opaque = img.is_opaque();
                // Blink draws canvas images with the fast src-rect constraint (a strict one is off by 1 level on upscaled crops).
                let strict = env_flag("N1_STRICT_CONSTRAINT");
                self.draw_with_shadow(
                    id,
                    (!opaque).then_some(dst),
                    &mut |c, p| {
                        c.draw_image_rect_with_sampling_options(
                            &img,
                            Some((&src, if strict { SrcRectConstraint::Strict } else { SrcRectConstraint::Fast })),
                            dst,
                            sampling,
                            p,
                        );
                    },
                    &paint,
                );
            }
            "check" => {
                let cv = self.canvases.get_mut(&id).unwrap();
                let (w, h) = (cv.w, cv.h);
                let mut px = vec![0u8; (w * h * 4).max(0) as usize];
                if let Some(s) = cv.surface.as_mut() {
                    let info = ImageInfo::new((w, h), ColorType::RGBA8888, AlphaType::Unpremul, None);
                    s.read_pixels(&info, &mut px, (w * 4) as usize, (0, 0));
                }
                if fnv(&px) != num(&a[0]) as u32 {
                    self.check_fail += 1;
                    if self.check_first.len() < 6 {
                        self.check_first.push(json!({ "op": index - 1, "canvas": id }));
                    }
                }
            }
            "final" => {
                let cv = self.canvases.get_mut(&id).unwrap();
                let (w, h) = (cv.w, cv.h);
                let mut px = vec![0u8; (w * h * 4).max(0) as usize];
                if let Some(s) = cv.surface.as_mut() {
                    let info = ImageInfo::new((w, h), ColorType::RGBA8888, AlphaType::Unpremul, None);
                    s.read_pixels(&info, &mut px, (w * 4) as usize, (0, 0));
                }
                self.final_px = Some(px);
            }
            "getImageData" => {
                let (x, y, w, h) = (num(&a[0]) as i32, num(&a[1]) as i32, num(&a[2]) as i32, num(&a[3]) as i32);
                let web = a.last().and_then(|v| v.get("hash")).and_then(|v| v.as_u64()).unwrap_or(0) as u32;
                let cv = self.canvases.get_mut(&id).unwrap();
                let mut px = vec![0u8; (w * h * 4).max(0) as usize];
                if let Some(s) = cv.surface.as_mut() {
                    let info = ImageInfo::new((w, h), ColorType::RGBA8888, AlphaType::Unpremul, None);
                    s.read_pixels(&info, &mut px, (w * 4) as usize, (x, y));
                }
                self.get_count += 1;
                if fnv(&px) != web {
                    self.get_mismatch += 1;
                    self.get_first.get_or_insert(index);
                }
            }
            "putImageData" => {
                let b = &a[0];
                let blob = self.blobs[b["imagedata"].as_u64().unwrap() as usize].clone();
                let (w, h) = (b["w"].as_i64().unwrap() as i32, b["h"].as_i64().unwrap() as i32);
                if a.len() > 3 {
                    self.note("putImageData dirty rect");
                }
                let (dx, dy) = (num(&a[1]) as i32, num(&a[2]) as i32);
                let cv = self.canvases.get_mut(&id).unwrap();
                if let Some(s) = cv.surface.as_mut() {
                    let info = ImageInfo::new((w, h), ColorType::RGBA8888, AlphaType::Unpremul, None);
                    let _ = s.canvas().write_pixels(&info, &blob, (w * 4) as usize, (dx, dy));
                }
            }
            "createLinearGradient" => {
                let gid = a.last().and_then(|v| v.get("gradId")).and_then(|v| v.as_i64()).unwrap();
                self.grads.insert(gid, Grad { p: [num(&a[0]) as f32, num(&a[1]) as f32, num(&a[2]) as f32, num(&a[3]) as f32], stops: vec![] });
            }
            other => self.note(format!("call {other}")),
        }
    }

    fn stroke_paint(&self, p: &mut Paint, st: &State) {
        p.set_style(PaintStyle::Stroke);
        p.set_stroke_width(st.line_width);
        p.set_stroke_miter(st.miter);
        p.set_stroke_join(match st.join.as_str() {
            "round" => skia_safe::paint::Join::Round,
            "bevel" => skia_safe::paint::Join::Bevel,
            _ => skia_safe::paint::Join::Miter,
        });
        p.set_stroke_cap(match st.cap.as_str() {
            "round" => skia_safe::paint::Cap::Round,
            "square" => skia_safe::paint::Cap::Square,
            _ => skia_safe::paint::Cap::Butt,
        });
    }

    fn set(&mut self, id: i64, name: &str, v: &Value) {
        let note: Option<String>;
        {
            let cv = self.canvases.get_mut(&id).unwrap();
            let st = &mut cv.state;
            let s = v.as_str().unwrap_or("");
            let n = num(v) as f32;
            note = match name {
                "fillStyle" | "strokeStyle" => {
                    let style = if let Some(g) = v.get("grad").and_then(|g| g.as_i64()) {
                        Some(Style::Grad(g))
                    } else {
                        parse_color(s).map(Style::Color)
                    };
                    match style {
                        Some(sty) => {
                            if name == "fillStyle" { st.fill = sty } else { st.stroke = sty }
                            None
                        }
                        None => Some(format!("{name} {s}")),
                    }
                }
                "lineWidth" => {
                    if n > 0.0 && n.is_finite() {
                        st.line_width = n
                    }
                    None
                }
                "miterLimit" => {
                    if n > 0.0 && n.is_finite() {
                        st.miter = n
                    }
                    None
                }
                "lineJoin" => {
                    st.join = s.into();
                    None
                }
                "lineCap" => {
                    st.cap = s.into();
                    None
                }
                "globalAlpha" => {
                    if (0.0..=1.0).contains(&n) {
                        st.alpha = n
                    }
                    None
                }
                "shadowColor" => match parse_color(s) {
                    Some(c) => {
                        let q = |v: f32| if env_flag("N1_SHADOW_FLOAT") { v } else { (v * 255.0).round() / 255.0 };
                        // Like gradient stops, the shadow colour reaches Skia as 8-bit.
                        st.shadow_color = Color4f::new(q(c.r), q(c.g), q(c.b), q(c.a));
                        None
                    }
                    None => Some(format!("shadowColor {s}")),
                },
                "shadowBlur" => {
                    if n >= 0.0 && n.is_finite() {
                        st.shadow_blur = n
                    }
                    None
                }
                "shadowOffsetX" => {
                    st.shadow_x = n;
                    None
                }
                "shadowOffsetY" => {
                    st.shadow_y = n;
                    None
                }
                "font" => match parse_font(s) {
                    Some(f) => {
                        st.font = f;
                        None
                    }
                    None => Some(format!("font {s}")),
                },
                "textAlign" => {
                    st.align = s.into();
                    None
                }
                "textBaseline" => {
                    st.baseline = s.into();
                    None
                }
                "fontKerning" => {
                    st.kerning = s != "none";
                    None
                }
                "imageSmoothingEnabled" => {
                    st.smoothing = v.as_bool().unwrap_or(true);
                    None
                }
                "imageSmoothingQuality" => {
                    st.quality = s.into();
                    None
                }
                "direction" if s == "inherit" || s == "ltr" => None,
                "globalCompositeOperation" if s == "source-over" => None,
                "filter" if s == "none" => None,
                other => Some(format!("set {other}={}", if s.is_empty() { v.to_string() } else { s.to_string() })),
            };
        }
        if let Some(k) = note {
            self.note(k);
        }
    }
}

