//! Konva 10.9.1 `Text` (`node_modules/konva/lib/shapes/Text.js`), for what `textAttrs` (attrs.ts) sets: a fixed
//! width, auto height, word wrap, no ellipsis, padding 0, vertical align top, direction inherit, no decorations,
//! no charRenderFunc. Layout (`_setTextData`) measures on Konva's dummy context exactly as the JavaScript does,
//! probe for probe, so the calls match; drawing (`_sceneFunc`) measures letters on the drawing context.

use crate::js;
use crate::konva::{js_max, js_min, num, Rect, Transform};
use crate::render::Renderer;
use serde_json::Value;

pub struct Line {
    pub text: String,
    pub width: f64,
    pub last_in_paragraph: bool,
}

pub struct Text {
    pub text: String,
    pub font_size: f64,
    pub font_family: String,
    /// `fontStyle`: "400", "italic 700"…
    pub font_style: String,
    pub align: String,
    pub line_height: f64,
    pub letter_spacing: f64,
    /// `attrs.width` (always set by textAttrs).
    pub width: f64,
    pub fill: String,
    pub stroke: Option<String>,
    pub stroke_width: f64,
    pub lines: Vec<Line>,
}

/// Konva's `getDummyContext()`: one canvas for the page, made long before the render (0×0 when first used).
/// `_getContextFont` (Text's, which TextPath borrows): style, variant normal, size, the quoted family list.
pub fn context_font(style: &str, size: f64, family: &str) -> String {
    format!("{} normal {}px {}", style, js::number_to_string(size), normalize_font_family(family))
}

pub fn dummy(r: &mut Renderer) -> i64 {
    if let Some(d) = r.dummy {
        return d;
    }
    let d = r.canvas(0, 0);
    r.dummy = Some(d);
    d
}

/// `normalizeFontFamily`: each family trimmed, quoted if it has a space and no quotes.
fn normalize_font_family(f: &str) -> String {
    f.split(',')
        .map(|fam| {
            let fam = js::trim(fam);
            if fam.contains(' ') && !fam.contains('"') && !fam.contains('\'') {
                format!("\"{fam}\"")
            } else {
                fam.to_string()
            }
        })
        .collect::<Vec<_>>()
        .join(", ")
}

impl Text {
    /// `new Konva.Text(config)`: `_setTextData` runs in the constructor.
    pub fn new(r: &mut Renderer, mut t: Text) -> Text {
        // checkDefaultFill: no fill means black.
        if t.fill.is_empty() {
            t.fill = "black".into();
        }
        t.set_text_data(r);
        t
    }

    pub fn has_fill(&self) -> bool {
        !self.fill.is_empty()
    }

    pub fn has_stroke(&self) -> bool {
        self.stroke_width != 0.0 && self.stroke.as_deref().is_some_and(|s| !s.is_empty())
    }

    /// `_getContextFont`.
    fn context_font(&self) -> String {
        context_font(&self.font_style, self.font_size, &self.font_family)
    }

    /// `measureSize(text)` on the dummy context: the width and the font bounding box.
    fn measure_size(&self, r: &mut Renderer, text: &str) -> (f64, f64, f64) {
        let d = dummy(r);
        r.call(d, "save", vec![]);
        r.call(d, "set", vec!["font".into(), self.context_font().into()]);
        let w = r.measure_text(d, text);
        let (ascent, descent) = r.font_bounding_box(d);
        r.call(d, "restore", vec![]);
        (w, ascent, descent)
    }

    /// `_getTextWidth(text, graphemes)`.
    fn text_width(&self, r: &mut Renderer, text: &str, graphemes: Option<usize>) -> f64 {
        let spacing = if self.letter_spacing != 0.0 { self.letter_spacing * graphemes.unwrap_or_else(|| js::graphemes(text).len()) as f64 } else { 0.0 };
        let d = dummy(r);
        r.measure_text(d, text) + spacing
    }

    /// `_addTextLine`.
    fn add_line(&mut self, r: &mut Renderer, line: String) {
        let line = if self.align == "justify" { js::trim(&line).to_string() } else { line };
        let width = self.text_width(r, &line, None);
        self.lines.push(Line { text: line, width, last_in_paragraph: false });
    }

    /// `_setTextData` with a fixed width, no fixed height, word wrap and no ellipsis.
    fn set_text_data(&mut self, r: &mut Renderer) {
        let max_width = self.width - 0.0 * 2.0;
        let _sample = self.measure_size(r, "M");
        self.lines.clear();
        let d = dummy(r);
        r.call(d, "set", vec!["font".into(), self.context_font().into()]);
        let kerning = if self.letter_spacing != 0.0 || self.align == "justify" { "none" } else { "auto" };
        r.call(d, "set", vec!["fontKerning".into(), kerning.into()]);
        let text = self.text.clone();
        for line in text.split('\n') {
            let line_width = self.text_width(r, line, None);
            if line_width > max_width {
                let g = js::graphemes(line);
                let length = g.len();
                let mut start = 0usize;
                let is_break = |c: &str| c == " " || c == "-";
                let per_line = js_max(1.0, ((length as f64 * max_width) / line_width).ceil()) as usize;
                while start < length {
                    let join = |a: usize, b: usize| g[a..b].concat();
                    let fits = |s: &mut Self, r: &mut Renderer, end: usize| s.text_width(r, &join(start, end), Some(end - start)) <= max_width;
                    let mut low = start;
                    let mut high = (start + per_line).min(length);
                    while fits(self, r, high) {
                        low = high;
                        if high == length {
                            break;
                        }
                        high = (high + (high - start)).min(length);
                    }
                    while high - low > 1 {
                        let mid = (low + high) >> 1;
                        if fits(self, r, mid) {
                            low = mid;
                        } else {
                            high = mid;
                        }
                    }
                    if low == start {
                        break;
                    }
                    if low == length {
                        let t = join(start, length);
                        self.add_line(r, t);
                        break;
                    }
                    if !is_break(g[low]) {
                        let mut wrap = low as isize - 1;
                        while wrap >= start as isize && !is_break(g[wrap as usize]) {
                            wrap -= 1;
                        }
                        if wrap >= start as isize {
                            low = wrap as usize + 1;
                        }
                    }
                    let t = js::trim_end(&join(start, low)).to_string();
                    self.add_line(r, t);
                    start = low;
                    while start < length && js::trim(g[start]).is_empty() {
                        start += 1;
                    }
                }
            } else {
                self.add_line(r, line.to_string());
            }
            if let Some(l) = self.lines.last_mut() {
                l.last_in_paragraph = true;
            }
        }
    }

    /// `getHeight()` (auto).
    fn height(&self) -> f64 {
        self.font_size * self.lines.len() as f64 * self.line_height + 0.0 * 2.0
    }

    /// `_getTextTop()` with vertical align top: the padding.
    fn text_top(&self) -> f64 {
        0.0
    }

    /// `getClientRect({ _forDrawing: true, skipShadow: true })`: `_getSelfRectForDrawing`, grown by the stroke
    /// padding (`_getStrokePadding(2)`: miter joins, limit 2), then transformed.
    pub fn client_rect_for_drawing(&self, abs: &Transform) -> Rect {
        let (rx, ry, rw, rh) = (0.0, 0.0, self.width, self.height());
        let fs = self.font_size;
        let line_height_px = self.line_height * fs;
        let available = self.width - 0.0 * 2.0;
        let block_height = self.lines.len() as f64 * line_height_px;
        let top = self.text_top();
        let (mut left, mut right) = (rx, rx + rw);
        for l in &self.lines {
            let x = 0.0 + if self.align == "right" { available - l.width } else if self.align == "center" { (available - l.width) / 2.0 } else { 0.0 };
            let back = js_min(0.0, self.letter_spacing) * js::utf16_len(&l.text) as f64;
            left = js_min(left, x + back);
            right = js_max(right, x + l.width - back);
        }
        let y = js_min(ry, top + 0.0);
        let fill = Rect { x: left - fs, y: y - fs, width: right - left + fs * 2.0, height: js_max(ry + rh, top + block_height) - y + fs * 2.0 };
        let sw = if self.has_stroke() { ((self.stroke_width.abs() / 2.0) * js_max(1.0, 2.0)) * 2.0 } else { 0.0 };
        let rect = Rect { x: fill.x - sw / 2.0, y: fill.y - sw / 2.0, width: fill.width + sw, height: fill.height + sw };
        abs.transformed_rect(rect)
    }

    /// `fillStrokeShape` with `fillAfterStrokeEnabled`: the stroke (`_stroke`, `_strokeFunc`), then the fill.
    fn fill_stroke(&self, r: &mut Renderer, id: i64, text: &str, x: f64, y: f64) {
        if self.has_stroke() {
            r.call(id, "set", vec!["lineWidth".into(), num(self.stroke_width)]);
            r.call(id, "set", vec!["strokeStyle".into(), self.stroke.as_deref().unwrap_or("").into()]);
            r.call(id, "set", vec!["miterLimit".into(), 2.into()]);
            r.call(id, "strokeText", vec![text.into(), num(x), num(y), Value::Null]);
        }
        r.call(id, "set", vec!["fillStyle".into(), self.fill.as_str().into()]);
        r.call(id, "fillText", vec![text.into(), num(x), num(y)]);
    }

    /// `_sceneFunc(context)`.
    pub fn scene_func(&self, r: &mut Renderer, id: i64) {
        if self.text.is_empty() {
            return;
        }
        let font_size = self.font_size;
        let line_height_px = self.line_height * font_size;
        let total_width = self.width;
        let (_, ascent, descent) = self.measure_size(r, "M");
        let mut translate_y = (ascent - descent) / 2.0 + line_height_px / 2.0;
        // direction "inherit": the context's, which is never rtl here.
        r.call(id, "set", vec!["font".into(), self.context_font().into()]);
        r.call(id, "set", vec!["textBaseline".into(), "alphabetic".into()]);
        r.call(id, "set", vec!["textAlign".into(), "left".into()]);
        r.call(id, "translate", vec![0.into(), num(self.text_top())]);
        let n = self.lines.len();
        for l in &self.lines {
            let mut x = 0.0;
            r.call(id, "save", vec![]);
            if self.align == "right" {
                x += total_width - l.width - 0.0 * 2.0;
            } else if self.align == "center" {
                x += (total_width - l.width - 0.0 * 2.0) / 2.0;
            }
            let y = translate_y + 0.0;
            if self.letter_spacing != 0.0 || self.align == "justify" {
                let spaces = l.text.split(' ').count() - 1;
                for letter in js::graphemes(&l.text) {
                    if letter == " " && !l.last_in_paragraph && self.align == "justify" {
                        x += (total_width - 0.0 * 2.0 - l.width) / spaces as f64;
                    }
                    let w = r.measure_text(id, letter);
                    self.fill_stroke(r, id, letter, x, y);
                    x += w + self.letter_spacing;
                }
            } else {
                self.fill_stroke(r, id, &l.text, x, y);
            }
            r.call(id, "restore", vec![]);
            if n > 1 {
                translate_y += line_height_px;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn font_families_are_quoted_like_konva() {
        assert_eq!(normalize_font_family("Archivo Black"), "\"Archivo Black\"");
        assert_eq!(normalize_font_family("Impact"), "Impact");
        assert_eq!(normalize_font_family("Bebas Neue, sans-serif"), "\"Bebas Neue\", sans-serif");
    }
}
