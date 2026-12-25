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
        let (c, s) = (libm::cos(rad), libm::sin(rad));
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
    /// The context's `imageSmoothingEnabled` (true for a new context).
    smoothing: bool,
}

impl SceneCanvas {
    /// `new SceneCanvas({ width, height, pixelRatio })`. The element is made by `Util.createCanvasElement` (300×150,
    /// no calls); the `SceneContext` gets its 2D context (CPU-backed: `softwareCanvas` adds willReadFrequently).
    pub fn new(r: &mut Renderer, width: f64, height: f64, pixel_ratio: f64) -> SceneCanvas {
        let id = r.canvas_made_before(300, 150);
        r.call(id, "getContext", vec![300.into(), 150.into(), "{\"willReadFrequently\":true}".into()]);
        let mut c = SceneCanvas { id, pixel_ratio, width: 0, height: 0, smoothing: true };
        c.set_size(r, width, height);
        c
    }

    /// `Canvas._bitmapSize`.
    fn bitmap_size(&self, size: f64) -> i64 {
        (size * self.pixel_ratio).floor() as i64
    }

    /// `SceneCanvas.setSize` → `Canvas.setSize`: the bitmap reallocated (context state reset), then the scale and
    /// the smoothing it had put back.
    pub fn set_size(&mut self, r: &mut Renderer, width: f64, height: f64) {
        let smoothing = self.smoothing;
        self.width = self.bitmap_size(width);
        self.height = self.bitmap_size(height);
        r.call(self.id, "size", vec!["width".into(), self.width.into()]);
        r.call(self.id, "size", vec!["height".into(), self.height.into()]);
        r.call(self.id, "scale", vec![self.pixel_ratio.into(), self.pixel_ratio.into()]);
        self.set_smoothing(r, smoothing);
    }

    pub fn set_smoothing(&mut self, r: &mut Renderer, on: bool) {
        self.smoothing = on;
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
}

/// `canvas.width = 0; canvas.height = 0` (Konva's `Util.releaseCanvas`, the app's `releaseCanvas`).
pub fn release(r: &mut Renderer, id: i64) {
    r.call(id, "size", vec!["width".into(), 0.into()]);
    r.call(id, "size", vec!["height".into(), 0.into()]);
}

/// A drawable on the layer.
pub enum Shape {
    /// `Konva.Rect` with a fill colour (the artboard background).
    Rect { width: f64, height: f64, fill: String },
    /// `Konva.Image`: the bitmap name and its crop in bitmap pixels (`cropX/Y/Width/Height`), if any.
    Image { image: Option<String>, width: f64, height: f64, crop: Option<[f64; 4]> },
}

pub struct Node {
    pub transform: Transform,
    pub opacity: f64,
    pub visible: bool,
    pub shape: Shape,
}

fn num(v: f64) -> Value {
    json!(v)
}

impl Node {
    /// `Shape.drawScene(canvas)`, not cached, under a layer and stage that are at the origin with opacity 1, so the
    /// absolute transform is the node's own (`at.multiply(own)` from the identity) and the opacity its own.
    pub fn draw_scene(&self, r: &mut Renderer, canvas: &SceneCanvas) {
        if !self.visible {
            return;
        }
        let id = canvas.id;
        r.call(id, "save", vec![]);
        // No buffer canvas: Rect and Image without a stroke never need one (`_useBufferCanvas`).
        let mut at = Transform::default();
        at.multiply(&self.transform);
        let m = at.0;
        r.call(id, "transform", m.iter().map(|&v| num(v)).collect());
        // `_applyOpacity`
        if self.opacity != 1.0 {
            r.call(id, "set", vec!["globalAlpha".into(), num(self.opacity)]);
        }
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
                if let Some(key) = image {
                    let img = json!({ "bitmap": key });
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
        }
        r.call(id, "restore", vec![]);
    }
}

/// `Layer.drawScene(canvas)`: cleared, then every child.
pub fn draw_layer(r: &mut Renderer, canvas: &SceneCanvas, children: &[Node]) {
    canvas.clear(r);
    for n in children {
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
