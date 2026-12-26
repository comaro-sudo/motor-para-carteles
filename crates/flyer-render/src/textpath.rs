//! Konva 10.9.1 `TextPath` (`node_modules/konva/lib/shapes/TextPath.js`) for text on an arc, as `textPathAttrs`
//! (attrs.ts) sets it up: `data` from `arcPath` (model/label.ts: "M 0 base Q mid peak width base"), align left,
//! center or right, letter spacing, no kerning function, no decorations, direction inherit, textBaseline middle.
//! Path length and glyph positions follow `Path.js` and `BezierFunctions.js` operation for operation.

use crate::js;
use crate::jsmath;
use crate::konva::{js_max, js_min, num, Rect, Transform};
use crate::render::Renderer;
use serde_json::Value;

/// Legendre-Gauss abscissae and weights, order 20 (BezierFunctions.js `tValues20`, `cValues20`).
const T_VALUES_20: [f64; 20] = [
    -0.0765265211334973337546404093988382110047,
    0.0765265211334973337546404093988382110047,
    -0.227785851141645078080496195368574624743,
    0.227785851141645078080496195368574624743,
    -0.3737060887154195606725481770249272373957,
    0.3737060887154195606725481770249272373957,
    -0.5108670019508270980043640509552509984254,
    0.5108670019508270980043640509552509984254,
    -0.6360536807265150254528366962262859367433,
    0.6360536807265150254528366962262859367433,
    -0.7463319064601507926143050703556415903107,
    0.7463319064601507926143050703556415903107,
    -0.8391169718222188233945290617015206853296,
    0.8391169718222188233945290617015206853296,
    -0.9122344282513259058677524412032981130491,
    0.9122344282513259058677524412032981130491,
    -0.963971927277913791267666131197277221912,
    0.963971927277913791267666131197277221912,
    -0.9931285991850949247861223884713202782226,
    0.9931285991850949247861223884713202782226,
];
const C_VALUES_20: [f64; 20] = [
    0.1527533871307258506980843319550975934919,
    0.1527533871307258506980843319550975934919,
    0.1491729864726037467878287370019694366926,
    0.1491729864726037467878287370019694366926,
    0.1420961093183820513292983250671649330345,
    0.1420961093183820513292983250671649330345,
    0.1316886384491766268984944997481631349161,
    0.1316886384491766268984944997481631349161,
    0.118194531961518417312377377711382287005,
    0.118194531961518417312377377711382287005,
    0.1019301198172404350367501354803498761666,
    0.1019301198172404350367501354803498761666,
    0.0832767415767047487247581432220462061001,
    0.0832767415767047487247581432220462061001,
    0.0626720483341090635695065351870416063516,
    0.0626720483341090635695065351870416063516,
    0.040601429800386941331039952274932109879,
    0.040601429800386941331039952274932109879,
    0.0176140071391521183118619623518528163621,
    0.0176140071391521183118619623518528163621,
];

/// `BFunc`: the speed along a cubic at `t`.
fn b_func(xs: &[f64; 4], ys: &[f64; 4], t: f64) -> f64 {
    let mt = 1.0 - t;
    let a = mt * mt;
    let b = 2.0 * mt * t;
    let c = t * t;
    let dx = a * (3.0 * (xs[1] - xs[0])) + b * (3.0 * (xs[2] - xs[1])) + c * (3.0 * (xs[3] - xs[2]));
    let dy = a * (3.0 * (ys[1] - ys[0])) + b * (3.0 * (ys[2] - ys[1])) + c * (3.0 * (ys[3] - ys[2]));
    (dx * dx + dy * dy).sqrt()
}

/// `getCubicArcLength(xs, ys, t)`.
fn cubic_arc_length(xs: &[f64; 4], ys: &[f64; 4], t: f64) -> f64 {
    let z = t / 2.0;
    let mut sum = 0.0;
    for i in 0..20 {
        let corrected_t = z * T_VALUES_20[i] + z;
        sum += C_VALUES_20[i] * b_func(xs, ys, corrected_t);
    }
    z * sum
}

/// `getQuadraticArcLength(xs, ys, t)`: the quadratic raised to a cubic.
fn quadratic_arc_length(xs: [f64; 3], ys: [f64; 3], t: f64) -> f64 {
    let k = 2.0 / 3.0;
    cubic_arc_length(
        &[xs[0], xs[0] + k * (xs[1] - xs[0]), xs[2] + k * (xs[1] - xs[2]), xs[2]],
        &[ys[0], ys[0] + k * (ys[1] - ys[0]), ys[2] + k * (ys[1] - ys[2]), ys[2]],
        t,
    )
}

/// `t2length(length, totalLength, func)`: the curve parameter at a length along it.
fn t2length(length: f64, total: f64, func: impl Fn(f64) -> f64) -> f64 {
    let mut error = 1.0;
    let mut t = length / total;
    let mut step = (length - func(t)) / total;
    let mut iterations = 0;
    while error > 0.001 {
        let up = (length - func(t + step)).abs() / total;
        if up < error {
            error = up;
            t += step;
        } else {
            let down = (length - func(t - step)).abs() / total;
            if down < error {
                error = down;
                t -= step;
            } else {
                step /= 2.0;
            }
        }
        iterations += 1;
        if iterations > 500 {
            break;
        }
    }
    t
}

/// `Path.getLineLength`.
fn line_length(x1: f64, y1: f64, x2: f64, y2: f64) -> f64 {
    ((x2 - x1) * (x2 - x1) + (y2 - y1) * (y2 - y1)).sqrt()
}

/// One segment of `parsePathData`'s array: only the M and Q that `arcPath` writes.
struct Segment {
    quad: bool,
    points: Vec<f64>,
    start: (f64, f64),
    path_length: f64,
}

/// `Path.getPointAtLengthOfDataArray(length, dataArray, cursor)` for M and Q segments.
fn point_at_length(mut length: f64, data: &[Segment], cursor: &mut Option<(usize, f64)>) -> Option<(f64, f64)> {
    let (mut i, mut offset) = cursor.unwrap_or((0, 0.0));
    let ii = data.len();
    if ii == 0 {
        return None;
    }
    while i > 0 && length <= offset {
        i -= 1;
        offset -= data[i].path_length;
    }
    length -= offset;
    while i < ii && length > data[i].path_length {
        let seg = data[i].path_length;
        length -= seg;
        offset += seg;
        i += 1;
    }
    if cursor.is_some() && i < ii {
        *cursor = Some((i, offset));
    }
    if i == ii {
        i -= 1;
        length = data[i].path_length;
    }
    let cp = &data[i];
    if length < 0.01 {
        return Some(if !cp.quad { (cp.points[0], cp.points[1]) } else { cp.start });
    }
    if !cp.quad {
        // An M with length left over: Konva's switch has no case for it.
        return None;
    }
    let p = &cp.points;
    let (sx, sy) = cp.start;
    let pct = t2length(length, cp.path_length, |t| quadratic_arc_length([sx, p[0], p[2]], [sy, p[1], p[3]], t));
    // getPointOnQuadraticBezier
    let qb1 = pct * pct;
    let qb2 = 2.0 * pct * (1.0 - pct);
    let qb3 = (1.0 - pct) * (1.0 - pct);
    Some((p[2] * qb1 + p[0] * qb2 + sx * qb3, p[3] * qb1 + p[1] * qb2 + sy * qb3))
}

pub struct Glyph {
    pub text: String,
    pub rotation: f64,
    pub p0: (f64, f64),
    pub p1: (f64, f64),
}

pub struct TextPath {
    pub text: String,
    pub font_size: f64,
    pub font_family: String,
    pub font_style: String,
    pub align: String,
    pub letter_spacing: f64,
    pub fill: String,
    pub stroke: Option<String>,
    pub stroke_width: f64,
    /// `arcPath`'s numbers: the start's y, the control point and the end (parsePathData reads back the same doubles).
    pub path: [f64; 5],
    pub glyphs: Vec<Glyph>,
}

impl TextPath {
    /// `new Konva.TextPath(config)`: `_readDataAttribute`, then `_setTextData`.
    pub fn new(r: &mut Renderer, mut t: TextPath) -> TextPath {
        t.set_text_data(r);
        t
    }

    pub fn has_fill(&self) -> bool {
        !self.fill.is_empty()
    }

    pub fn has_stroke(&self) -> bool {
        self.stroke_width != 0.0 && self.stroke.as_deref().is_some_and(|s| !s.is_empty())
    }

    fn context_font(&self) -> String {
        crate::text::context_font(&self.font_style, self.font_size, &self.font_family)
    }

    /// `_getTextSize(text)`: the width on the dummy context, kerning back on.
    fn text_size(&self, r: &mut Renderer, text: &str) -> f64 {
        let d = crate::text::dummy(r);
        r.call(d, "save", vec![]);
        r.call(d, "set", vec!["font".into(), self.context_font().into()]);
        r.call(d, "set", vec!["fontKerning".into(), "auto".into()]);
        let w = r.measure_text(d, text);
        r.call(d, "restore", vec![]);
        w
    }

    /// `parsePathData(data)` for "M 0 base Q cx cy x y".
    fn data(&self) -> Vec<Segment> {
        let [base, cx, cy, x, y] = self.path;
        let m = Segment { quad: false, points: vec![0.0, base], start: (0.0, 0.0), path_length: 0.0 };
        let q_len = quadratic_arc_length([0.0, cx, x], [base, cy, y], 1.0);
        let q = Segment { quad: true, points: vec![cx, cy, x, y], start: (0.0, base), path_length: q_len };
        vec![m, q]
    }

    /// `_setTextData`.
    fn set_text_data(&mut self, r: &mut Renderer) {
        let chars: Vec<String> = js::graphemes(&self.text).into_iter().map(str::to_string).collect();
        let mut widths = vec![];
        let mut width = 0.0;
        for c in &chars {
            let w = self.text_size(r, c);
            widths.push(w);
            width += w + 0.0;
        }
        let full_text_width = self.text_size(r, &self.text.clone());
        let data = self.data();
        let path_length = 0.0 + data[0].path_length + data[1].path_length;
        let letter_spacing = self.letter_spacing;
        let kerning_adjustment = js_max(0.0, width - full_text_width);
        let text_width = js_max(width + (chars.len() as f64 - 1.0) * letter_spacing, 0.0);
        let mut offset = 0.0;
        if self.align == "center" {
            offset = js_max(0.0, path_length / 2.0 - text_width / 2.0);
        }
        if self.align == "right" {
            offset = js_max(0.0, path_length - text_width);
        }
        let mut offset_to_glyph = offset;
        let mut cursor = Some((0usize, 0.0));
        // `_getPointAtLength`: nothing past the path's end.
        let at = |length: f64, cursor: &mut Option<(usize, f64)>| if length > path_length { None } else { point_at_length(length, &data, cursor) };
        for (i, c) in chars.iter().enumerate() {
            offset_to_glyph += 0.0;
            let Some(start) = at(offset_to_glyph, &mut cursor) else { return };
            let glyph_width = widths[i] + if i < chars.len() - 1 { letter_spacing } else { 0.0 };
            let end_length = offset_to_glyph + glyph_width;
            let end_at = if end_length > path_length && end_length - path_length <= kerning_adjustment { path_length } else { end_length };
            let Some(end) = at(end_at, &mut cursor) else { return };
            let _width = line_length(start.0, start.1, end.0, end.1);
            let rotation = jsmath::atan2(end.1 - start.1, end.0 - start.0);
            self.glyphs.push(Glyph { text: c.clone(), rotation, p0: start, p1: end });
            offset_to_glyph += glyph_width;
        }
    }

    /// `getSelfRect()`: the glyph anchors' box, padded by half the font size.
    fn self_rect(&self) -> Rect {
        if self.glyphs.is_empty() {
            return Rect { x: 0.0, y: 0.0, width: 0.0, height: 0.0 };
        }
        // Util._getPointsRect
        let (mut min_x, mut min_y, mut max_x, mut max_y) = (f64::INFINITY, f64::INFINITY, f64::NEG_INFINITY, f64::NEG_INFINITY);
        for g in &self.glyphs {
            for (x, y) in [g.p0, g.p1] {
                if !x.is_nan() {
                    min_x = js_min(min_x, x);
                    max_x = js_max(max_x, x);
                }
                if !y.is_nan() {
                    min_y = js_min(min_y, y);
                    max_y = js_max(max_y, y);
                }
            }
        }
        let rect = if !(min_x + min_y).is_finite() { Rect { x: 0.0, y: 0.0, width: 0.0, height: 0.0 } } else { Rect { x: min_x, y: min_y, width: max_x - min_x, height: max_y - min_y } };
        let fs = self.font_size;
        let (x, y) = (rect.x - fs / 2.0, rect.y - fs / 2.0);
        let (right, bottom) = (rect.x + rect.width + fs / 2.0, rect.y + rect.height + fs / 2.0);
        Rect { x, y, width: right - x, height: bottom - y }
    }

    /// `getClientRect({ _forDrawing: true, skipShadow: true })`: `_getSelfRectForDrawing` (padded by the font
    /// size), grown by `_getStrokePadding()` · 2 (miter joins, limit 10), then transformed.
    pub fn client_rect_for_drawing(&self, abs: &Transform) -> Rect {
        let s = self.self_rect();
        let pad = self.font_size;
        let fill = Rect { x: s.x - pad, y: s.y - pad, width: s.width + pad * 2.0, height: s.height + pad * 2.0 };
        let sw = if self.has_stroke() { ((self.stroke_width.abs() / 2.0) * js_max(1.0, 10.0)) * 2.0 } else { 0.0 };
        let rect = Rect { x: fill.x - sw / 2.0, y: fill.y - sw / 2.0, width: fill.width + sw, height: fill.height + sw };
        abs.transformed_rect(rect)
    }

    /// `_sceneFunc(context)`.
    pub fn scene_func(&self, r: &mut Renderer, id: i64) {
        r.call(id, "set", vec!["font".into(), self.context_font().into()]);
        r.call(id, "set", vec!["textBaseline".into(), "middle".into()]);
        r.call(id, "set", vec!["textAlign".into(), "left".into()]);
        r.call(id, "save", vec![]);
        for g in &self.glyphs {
            r.call(id, "save", vec![]);
            r.call(id, "translate", vec![num(g.p0.0), num(g.p0.1)]);
            r.call(id, "rotate", vec![num(g.rotation)]);
            // fillStrokeShape with fillAfterStrokeEnabled: `_stroke` (TextPath's `_strokeFunc`), then `_fill`.
            if self.has_stroke() {
                r.call(id, "set", vec!["lineWidth".into(), num(self.stroke_width)]);
                r.call(id, "set", vec!["strokeStyle".into(), self.stroke.as_deref().unwrap_or("").into()]);
                r.call(id, "strokeText", vec![g.text.as_str().into(), 0.into(), 0.into(), Value::Null]);
            }
            if self.has_fill() {
                r.call(id, "set", vec!["fillStyle".into(), self.fill.as_str().into()]);
                r.call(id, "fillText", vec![g.text.as_str().into(), 0.into(), 0.into()]);
            }
            r.call(id, "restore", vec![]);
        }
        // `context.lineWidth = getDecorationLineWidth(fontSize)`
        r.call(id, "set", vec!["lineWidth".into(), num(self.font_size / 15.0)]);
        r.call(id, "restore", vec![]);
    }
}
