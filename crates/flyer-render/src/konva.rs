//! The parts of Konva 10.9.1 (`node_modules/konva/lib`) that draw a flyer, ported call for call
//! (flyer-render-plan.md §2). Only what `draw.ts` uses: a stage with one layer, its scene canvases, transforms,
//! opacity, `Rect`, `Image`, `toCanvas`, and freeing the canvases afterwards. Konva's hit canvases (pointer events
//! only) are not made: the call check leaves them out (`calls::not_drawing`).
//!
//! Each function names the Konva code it follows. Arithmetic is done in the same order as the JavaScript, in f64,
//! so every number sent to the canvas has the same bits.

use crate::render::Renderer;
use serde_json::{json, Value};

/// `window.devicePixelRatio` when the traces were recorded (this PC, 150 % scaling): the layer's canvas uses it.
pub const DEVICE_PIXEL_RATIO: f64 = 1.5;

/// Konva's `Transform`: `[a, b, c, d, e, f]`.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Transform(pub [f64; 6]);

impl Default for Transform {
    fn default() -> Self {
        Transform([1.0, 0.0, 0.0, 1.0, 0.0, 0.0])
    }
}

impl Transform {
    pub fn translate(&mut self, x: f64, y: f64) {
        let m = &mut self.0;
        m[4] += m[0] * x + m[2] * y;
        m[5] += m[1] * x + m[3] * y;
    }
    pub fn scale(&mut self, sx: f64, sy: f64) {
        let m = &mut self.0;
        m[0] *= sx;
        m[1] *= sx;
        m[2] *= sy;
        m[3] *= sy;
    }
    /// V8's Math.cos/Math.sin are fdlibm's; `libm` is the same code (musl, from FreeBSD's msun), so the bits match.
    pub fn rotate(&mut self, rad: f64) {
        let (c, s) = (crate::jsmath::cos(rad), crate::jsmath::sin(rad));
        let m = &mut self.0;
        let m11 = m[0] * c + m[2] * s;
        let m12 = m[1] * c + m[3] * s;
        let m21 = m[0] * -s + m[2] * c;
        let m22 = m[1] * -s + m[3] * c;
        m[0] = m11;
        m[1] = m12;
        m[2] = m21;
        m[3] = m22;
    }
    pub fn multiply(&mut self, o: &Transform) {
        let (m, n) = (&mut self.0, &o.0);
        let m11 = m[0] * n[0] + m[2] * n[1];
        let m12 = m[1] * n[0] + m[3] * n[1];
        let m21 = m[0] * n[2] + m[2] * n[3];
        let m22 = m[1] * n[2] + m[3] * n[3];
        let dx = m[0] * n[4] + m[2] * n[5] + m[4];
        let dy = m[1] * n[4] + m[3] * n[5] + m[5];
        *m = [m11, m12, m21, m22, dx, dy];
    }
}

/// `Math.PI / 180` (Konva's `PI_OVER_180`; `Konva.angleDeg` is on).
const PI_OVER_180: f64 = std::f64::consts::PI / 180.0;

/// A node's own transform (`Node._getTransform`): position, rotation in degrees, scale.
pub fn node_transform(x: f64, y: f64, rotation: f64, scale_x: f64, scale_y: f64) -> Transform {
    let mut m = Transform::default();
    if x != 0.0 || y != 0.0 {
        m.translate(x, y);
    }
    let rad = rotation * PI_OVER_180;
    if rad != 0.0 {
        m.rotate(rad);
    }
    if scale_x != 1.0 || scale_y != 1.0 {
        m.scale(scale_x, scale_y);
    }
    m
}

/// A Konva `SceneCanvas`: its canvas element and context. `width`/`height` are the bitmap size.
pub struct SceneCanvas {
    pub id: i64,
    pub pixel_ratio: f64,
    pub width: i64,
    pub height: i64,
    /// The size it was given, in CSS pixels (`_logicalWidth/Height`).
    logical_w: f64,
    logical_h: f64,
    /// `_isolationCanvas`: the buffer surface shapes that need one are drawn into first.
    isolation: Option<Box<SceneCanvas>>,
    /// `_isolationRect`, on a surface: the part of the parent it holds, in the parent's device pixels.
    pub isolation_rect: Option<[f64; 4]>,
}

impl SceneCanvas {
    /// `new SceneCanvas({ width, height, pixelRatio })`. The element is made by `Util.createCanvasElement` (300×150,
    /// no calls); the `SceneContext` gets its 2D context (CPU-backed: `softwareCanvas` adds willReadFrequently).
    pub fn new(r: &mut Renderer, width: f64, height: f64, pixel_ratio: f64) -> SceneCanvas {
        let id = r.canvas_made_before(300, 150);
        r.made.push(id);
        r.call(id, "getContext", vec![300.into(), 150.into(), "{\"willReadFrequently\":true}".into()]);
        let mut c = SceneCanvas { id, pixel_ratio, width: 0, height: 0, logical_w: 0.0, logical_h: 0.0, isolation: None, isolation_rect: None };
        c.set_size(r, width, height);
        c
    }

    /// `_logicalWidth`, `_logicalHeight`.
    pub fn logical_size(&self) -> (f64, f64) {
        (self.logical_w, self.logical_h)
    }

    /// `Canvas._bitmapSize`.
    pub fn bitmap_size(&self, size: f64) -> i64 {
        (size * self.pixel_ratio).floor() as i64
    }

    /// `SceneCanvas.setSize` (frees the buffer surface) → `Canvas.setSize`: the bitmap reallocated (context state
    /// reset), then the scale and the smoothing it had put back.
    pub fn set_size(&mut self, r: &mut Renderer, width: f64, height: f64) {
        self.release_isolation(r);
        let smoothing = r.state(self.id).smoothing;
        self.logical_w = width;
        self.logical_h = height;
        self.width = self.bitmap_size(width);
        self.height = self.bitmap_size(height);
        r.call(self.id, "size", vec!["width".into(), self.width.into()]);
        r.call(self.id, "size", vec!["height".into(), self.height.into()]);
        r.call(self.id, "scale", vec![self.pixel_ratio.into(), self.pixel_ratio.into()]);
        self.set_smoothing(r, smoothing);
    }

    pub fn set_smoothing(&mut self, r: &mut Renderer, on: bool) {
        r.call(self.id, "set", vec!["imageSmoothingEnabled".into(), on.into()]);
    }

    /// `Context.clear()`: the whole canvas, in its own units.
    pub fn clear(&self, r: &mut Renderer) {
        r.call(self.id, "clearRect", vec![0.into(), 0.into(), (self.width as f64 / self.pixel_ratio).into(), (self.height as f64 / self.pixel_ratio).into()]);
    }

    /// `Util.releaseCanvas`: width and height to 0 (Konva.releaseCanvasOnDestroy is on).
    pub fn release(&self, r: &mut Renderer) {
        release(r, self.id);
    }

    /// `_releaseIsolationCanvas`.
    pub fn release_isolation(&mut self, r: &mut Renderer) {
        if let Some(mut s) = self.isolation.take() {
            s.release_isolation(r);
            s.release(r);
        }
    }

    /// `SceneCanvas._prepareIsolationCanvas(rect)`: a cleared surface over `rect` (in the current drawing space),
    /// set up to draw like this canvas. Returns the surface's canvas id and its `_isolationRect`.
    pub fn prepare_isolation(&mut self, r: &mut Renderer, rect: Option<Rect>) -> (i64, [f64; 4]) {
        let parent = r.state(self.id);
        let [a, b, c, d, e, f] = parent.matrix;
        let (vw, vh) = match self.isolation_rect {
            Some(v) => (v[2], v[3]),
            None => (self.width as f64, self.height as f64),
        };
        let (mut x, mut y, mut width, mut height) = (0.0f64, 0.0f64, vw, vh);
        if let Some(rect) = rect {
            let bx = Transform([a, b, c, d, e, f]).transformed_rect(rect);
            x = f64::max(0.0, bx.x.floor() - 1.0);
            y = f64::max(0.0, bx.y.floor() - 1.0);
            width = f64::min(width, (bx.x + bx.width).ceil() + 1.0) - x;
            height = f64::min(height, (bx.y + bx.height).ceil() + 1.0) - y;
        }
        if !(width > 0.0 && height > 0.0) {
            x = 0.0;
            y = 0.0;
            width = 1.0;
            height = 1.0;
        }
        if self.isolation.is_none() {
            self.isolation = Some(Box::new(SceneCanvas::new(r, 0.0, 0.0, self.pixel_ratio)));
        }
        let ratio = self.pixel_ratio;
        let (lw, lh) = (self.logical_w, self.logical_h);
        let surface = self.isolation.as_mut().unwrap();
        if (surface.width as f64) < width || (surface.height as f64) < height {
            let grow = |need: f64, have: f64, max: f64| f64::min(max, ((if have < need { f64::max(need, have * 1.5) } else { have }) / ratio).ceil());
            let (gw, gh) = (grow(width, surface.width as f64, lw), grow(height, surface.height as f64, lh));
            surface.set_size(r, gw, gh);
        }
        let rect = [x, y, width, height];
        surface.isolation_rect = Some(rect);
        let id = surface.id;
        r.call(id, "setTransform", vec![1.into(), 0.into(), 0.into(), 1.into(), 0.into(), 0.into()]);
        r.call(id, "clearRect", vec![0.into(), 0.into(), num(width), num(height)]);
        r.call(id, "setTransform", vec![num(a), num(b), num(c), num(d), num(e - x), num(f - y)]);
        r.call(id, "set", vec!["imageSmoothingEnabled".into(), parent.smoothing.into()]);
        r.call(id, "set", vec!["imageSmoothingQuality".into(), parent.quality.as_str().into()]);
        r.call(id, "set", vec!["direction".into(), parent.direction.as_str().into()]);
        (id, rect)
    }
}

/// `canvas.width = 0; canvas.height = 0` (Konva's `Util.releaseCanvas`, the app's `releaseCanvas`).
pub fn release(r: &mut Renderer, id: i64) {
    r.call(id, "size", vec!["width".into(), 0.into()]);
    r.call(id, "size", vec!["height".into(), 0.into()]);
}

#[derive(Clone, Copy, Debug)]
pub struct Rect {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

impl Transform {
    /// `_getTransformedRect`: the axis-aligned bounds of `r` after this transform.
    pub fn transformed_rect(&self, r: Rect) -> Rect {
        let [a, b, c, d, e, f] = self.0;
        let (x1, y1, x2, y2) = (r.x, r.y, r.x + r.width, r.y + r.height);
        let xs = [a * x1 + c * y1 + e, a * x2 + c * y1 + e, a * x2 + c * y2 + e, a * x1 + c * y2 + e];
        let ys = [b * x1 + d * y1 + f, b * x2 + d * y1 + f, b * x2 + d * y2 + f, b * x1 + d * y2 + f];
        let min = |v: [f64; 4]| js_min(js_min(v[0], v[1]), js_min(v[2], v[3]));
        let max = |v: [f64; 4]| js_max(js_max(v[0], v[1]), js_max(v[2], v[3]));
        let (mx, my) = (min(xs), min(ys));
        Rect { x: mx, y: my, width: max(xs) - mx, height: max(ys) - my }
    }

    /// `decompose()`'s scale (`getAbsoluteScale`).
    pub fn scale_of(&self) -> (f64, f64) {
        let [a, b, c, d, _, _] = self.0;
        let delta = a * d - b * c;
        if a != 0.0 || b != 0.0 {
            let r = (a * a + b * b).sqrt();
            (r, delta / r)
        } else if c != 0.0 || d != 0.0 {
            let s = (c * c + d * d).sqrt();
            (delta / s, s)
        } else {
            (0.0, 0.0)
        }
    }
}

/// `Math.min`/`Math.max` of two numbers (no NaNs here).
pub fn js_min(a: f64, b: f64) -> f64 {
    if a < b { a } else { b }
}
pub fn js_max(a: f64, b: f64) -> f64 {
    if a > b { a } else { b }
}

/// A shape's shadow attributes (`shadowColor`, `shadowOpacity`, `shadowBlur`, `shadowOffset`).
#[derive(Clone, Debug)]
pub struct Shadow {
    pub color: String,
    pub opacity: f64,
    pub blur: f64,
    pub offset_x: f64,
    pub offset_y: f64,
}

impl Shadow {
    /// `hasShadow` given `shadowEnabled`.
    fn visible(&self) -> bool {
        self.opacity != 0.0 && (!self.color.is_empty() || self.blur != 0.0 || self.offset_x != 0.0 || self.offset_y != 0.0)
    }

    /// `getShadowRGBA`: the colour with the shadow opacity folded in.
    fn rgba(&self) -> Option<String> {
        let (r, g, b, a) = color_to_rgba(&self.color)?;
        let o = if self.opacity != 0.0 { self.opacity } else { 1.0 };
        Some(format!("rgba({r},{g},{b},{})", crate::js::number_to_string(a * o)))
    }
}

/// `Util.colorToRGBA` for the colours the flyers use: `#rgb` and `#rrggbb`.
fn color_to_rgba(s: &str) -> Option<(u8, u8, u8, f64)> {
    let h = s.trim().strip_prefix('#')?;
    let v = |i: usize, n: usize| u8::from_str_radix(&h[i..i + n], 16).ok();
    match h.len() {
        6 => Some((v(0, 2)?, v(2, 2)?, v(4, 2)?, 1.0)),
        3 => Some((v(0, 1)? * 17, v(1, 1)? * 17, v(2, 1)? * 17, 1.0)),
        _ => None,
    }
}

/// A drawable on the layer.
pub enum Shape {
    /// `Konva.Rect` with a fill colour (the artboard background).
    Rect { width: f64, height: f64, fill: String },
    /// `Konva.Image`: what it draws and its crop in source pixels (`cropX/Y/Width/Height`), if any.
    Image { image: Option<ImageSource>, width: f64, height: f64, crop: Option<[f64; 4]> },
    /// `Konva.Text`, laid out.
    Text(crate::text::Text),
    /// `Konva.TextPath`, laid out.
    TextPath(crate::textpath::TextPath),
    /// `Konva.Shape` whose sceneFunc builds a path (`beginPath`, the calls, then `fillStrokeShape`), filled only.
    Path { ops: Vec<(&'static str, Vec<f64>)>, fill: Option<String> },
}

/// A `Konva.Image`'s `image`: a decoded asset (by bitmap name) or a canvas made for it (mirrored crop).
pub enum ImageSource {
    Bitmap(String),
    Canvas(i64),
}

pub struct Node {
    /// The node's own transform (its absolute one too: the layer and stage are at the origin).
    pub transform: Transform,
    pub opacity: f64,
    pub visible: bool,
    pub shadow: Option<Shadow>,
    pub shape: Shape,
    /// `node.cache(…)`: its canvases and filters, if cached.
    pub cache: Option<crate::photo::Cache>,
}

pub fn num(v: f64) -> Value {
    json!(v)
}

impl Node {
    /// `getAbsoluteTransform()`: the layer's and stage's (identity) times the node's own.
    fn absolute(&self) -> Transform {
        let mut at = Transform::default();
        at.multiply(&self.transform);
        at
    }

    fn has_shadow(&self) -> bool {
        self.shadow.as_ref().is_some_and(|s| s.visible())
    }

    /// `_useBufferCanvas`: only text with a fill and a stroke, see-through or shadowed, needs one here (Rect and Image
    /// have no stroke; Text's own extra cases, decorations and Safari's shadow bug, don't apply).
    fn use_buffer(&self, opacity: f64) -> bool {
        match &self.shape {
            Shape::Text(t) => t.has_fill() && t.has_stroke() && (opacity != 1.0 || self.has_shadow()),
            Shape::TextPath(t) => t.has_fill() && t.has_stroke() && (opacity != 1.0 || self.has_shadow()),
            _ => false,
        }
    }

    /// `Context._applyShadow(shape)` on a canvas of pixel ratio `ratio`.
    fn apply_shadow(&self, r: &mut Renderer, id: i64, ratio: f64) {
        let s = self.shadow.as_ref().unwrap();
        let color = s.rgba().unwrap_or_else(|| "black".into());
        let (sx, sy) = self.absolute().scale_of();
        let (scale_x, scale_y) = (sx * ratio, sy * ratio);
        r.call(id, "set", vec!["shadowColor".into(), color.into()]);
        r.call(id, "set", vec!["shadowBlur".into(), num(s.blur * js_min(scale_x.abs(), scale_y.abs()))]);
        r.call(id, "set", vec!["shadowOffsetX".into(), num(s.offset_x * scale_x)]);
        r.call(id, "set", vec!["shadowOffsetY".into(), num(s.offset_y * scale_y)]);
    }

    /// `Shape.drawScene(canvas)`, not cached, under a layer and stage at the origin with opacity 1, so the absolute
    /// opacity is the node's own.
    pub fn draw_scene(&mut self, r: &mut Renderer, canvas: &mut SceneCanvas) {
        if !self.visible {
            return;
        }
        let id = canvas.id;
        if self.cache.is_some() {
            // Drawn from the cache: the transform, then `_drawCachedSceneCanvas`.
            let m = self.absolute().0;
            r.call(id, "save", vec![]);
            r.call(id, "transform", m.iter().map(|&v| num(v)).collect());
            r.call(id, "save", vec![]);
            if self.opacity != 1.0 {
                r.call(id, "set", vec!["globalAlpha".into(), num(self.opacity)]);
            }
            let cache = self.cache.as_mut().unwrap();
            r.call(id, "translate", vec![num(cache.x), num(cache.y)]);
            let ratio = cache.scene.pixel_ratio;
            let (cid, w, h) = cache.scene_canvas(r);
            r.call(id, "drawImage", vec![json!({ "canvas": cid }), 0.into(), 0.into(), num(w / ratio), num(h / ratio)]);
            r.call(id, "restore", vec![]);
            r.call(id, "restore", vec![]);
            return;
        }
        r.call(id, "save", vec![]);
        let m = self.absolute().0;
        if canvas.width != 0 && canvas.height != 0 && self.use_buffer(self.opacity) {
            // Text is a bounded shape: the buffer covers its painted bounds, without the shadow.
            let rect = match &self.shape {
                Shape::Text(t) => t.client_rect_for_drawing(&self.absolute()),
                Shape::TextPath(t) => t.client_rect_for_drawing(&self.absolute()),
                _ => unreachable!(),
            };
            let (bc, [x, y, w, h]) = canvas.prepare_isolation(r, Some(rect));
            r.call(bc, "save", vec![]);
            r.call(bc, "transform", m.iter().map(|&v| num(v)).collect());
            self.scene_func(r, bc);
            r.call(bc, "restore", vec![]);
            if self.has_shadow() {
                self.apply_shadow(r, id, canvas.pixel_ratio);
            }
            if self.opacity != 1.0 {
                r.call(id, "set", vec!["globalAlpha".into(), num(self.opacity)]);
            }
            // `_drawDeviceBuffer`
            r.call(id, "setTransform", vec![1.into(), 0.into(), 0.into(), 1.into(), 0.into(), 0.into()]);
            r.call(id, "set", vec!["imageSmoothingEnabled".into(), false.into()]);
            r.call(id, "drawImage", vec![json!({ "canvas": bc }), 0.into(), 0.into(), num(w), num(h), num(x), num(y), num(w), num(h)]);
        } else {
            r.call(id, "transform", m.iter().map(|&v| num(v)).collect());
            // `_applyOpacity`
            if self.opacity != 1.0 {
                r.call(id, "set", vec!["globalAlpha".into(), num(self.opacity)]);
            }
            if self.has_shadow() {
                self.apply_shadow(r, id, canvas.pixel_ratio);
            }
            self.scene_func(r, id);
        }
        r.call(id, "restore", vec![]);
    }

    /// `node.cache(…)` drawn: `drawScene(cachedSceneCanvas, this)` (caching itself: no transform, opacity or
    /// shadow of its own) under `translate(-x, -y)`.
    pub fn draw_into_cache(&mut self, r: &mut Renderer) {
        let mut cache = self.cache.take().expect("a cache");
        let sid = cache.scene.id;
        r.call(sid, "save", vec![]);
        r.call(sid, "translate", vec![num(-cache.x), num(-cache.y)]);
        r.call(sid, "save", vec![]);
        self.scene_func(r, sid);
        r.call(sid, "restore", vec![]);
        r.call(sid, "restore", vec![]);
        cache.scene.release_isolation(r);
        self.cache = Some(cache);
    }

    fn scene_func(&self, r: &mut Renderer, id: i64) {
        match &self.shape {
            // `Rect._sceneFunc`, then `fillStrokeShape`: fill only.
            Shape::Rect { width, height, fill } => {
                r.call(id, "beginPath", vec![]);
                r.call(id, "rect", vec![0.into(), 0.into(), num(*width), num(*height)]);
                r.call(id, "closePath", vec![]);
                r.call(id, "set", vec!["fillStyle".into(), fill.as_str().into()]);
                r.call(id, "fill", vec![]);
            }
            // `Image._sceneFunc`: no fill, stroke or corner radius, so only the image.
            Shape::Image { image, width, height, crop } => {
                if let Some(src) = image {
                    let img = match src {
                        ImageSource::Bitmap(key) => json!({ "bitmap": key }),
                        ImageSource::Canvas(c) => json!({ "canvas": c }),
                    };
                    match crop {
                        Some([cx, cy, cw, ch]) if *cw != 0.0 && *ch != 0.0 => r.call(
                            id,
                            "drawImage",
                            vec![img, num(*cx), num(*cy), num(*cw), num(*ch), 0.into(), 0.into(), num(*width), num(*height)],
                        ),
                        _ => r.call(id, "drawImage", vec![img, 0.into(), 0.into(), num(*width), num(*height)]),
                    }
                }
            }
            Shape::Text(t) => t.scene_func(r, id),
            Shape::TextPath(t) => t.scene_func(r, id),
            Shape::Path { ops, fill } => {
                r.call(id, "beginPath", vec![]);
                for (name, args) in ops {
                    r.call(id, name, args.iter().map(|&v| num(v)).collect());
                }
                if let Some(fill) = fill {
                    r.call(id, "set", vec!["fillStyle".into(), fill.as_str().into()]);
                    r.call(id, "fill", vec![]);
                }
            }
        }
    }
}

/// `Layer.drawScene(canvas)`: cleared, then every child (`_trimIsolationCanvas` frees nothing in one frame).
pub fn draw_layer(r: &mut Renderer, canvas: &mut SceneCanvas, children: &mut [Node]) {
    canvas.clear(r);
    for n in children.iter_mut() {
        n.draw_scene(r, canvas);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The browser's numbers, from the core set's traces (bench/tmp/n1/replay-core-1080, flyers 03 and 04).
    #[test]
    fn transforms_match_the_browser() {
        let m = node_transform(216.0, 216.0, 7.5, 1.0, 1.0).0;
        assert_eq!(m, [0.9914448613738104, 0.13052619222005157, -0.13052619222005157, 0.9914448613738104, 216.0, 216.0]);
        let mut at = Transform::default();
        at.multiply(&node_transform(0.33 * 1080.0, 0.41 * 1440.0, -12.0, 1.0, 1.0));
        assert_eq!(at.0, [0.9781476007338057, -0.20791169081775934, 0.20791169081775934, 0.9781476007338057, 356.40000000000003, 590.4]);
    }
}
