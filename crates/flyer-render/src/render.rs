//! Drawing a flyer from its document (flyer-render-plan.md §2): the ported drawing chain makes its 2D-canvas calls
//! through a `Renderer`, which logs each call in the trace format (for the call-stream check, `calls.rs`) and runs
//! it on the N1 canvas engine (`canvas.rs`), so the pixels come out as the browser's would for the same calls.

use crate::canvas::{Ctx, FontStore};
use crate::inputs::Inputs;
use serde_json::{json, Value};
use std::collections::HashMap;

/// The parts of a 2D context's state the ported code reads back (Konva reads `getTransform()`,
/// `imageSmoothingEnabled`, `imageSmoothingQuality` and `direction` from a parent context).
#[derive(Clone, Debug)]
pub struct CtxState {
    /// The current transform, `[a, b, c, d, e, f]`, as `getTransform()` gives it: Skia's matrix, so float32
    /// values (a 320 px export's scale reads back as 0.29629629850387573, bench/tmp/n1/replay-core-1080 flyer 18).
    pub matrix: [f64; 6],
    pub smoothing: bool,
    pub quality: String,
    pub direction: String,
}

impl Default for CtxState {
    fn default() -> Self {
        CtxState { matrix: [1.0, 0.0, 0.0, 1.0, 0.0, 0.0], smoothing: true, quality: "low".into(), direction: "inherit".into() }
    }
}

/// Records and runs 2D-canvas calls.
pub struct Renderer {
    ctx: Ctx,
    /// Whether `calls` is kept (for checks; the R6 API draws without it).
    log: bool,
    calls: Vec<Value>,
    /// Calls so far, logged or not (the index `Ctx::run` reports with).
    count: usize,
    next_canvas: i64,
    next_grad: i64,
    /// Each canvas's context state and its save() stack.
    states: HashMap<i64, (CtxState, Vec<CtxState>)>,
    /// Canvases made through Konva's `Util.createCanvasElement` in this render, in order (drawDoc frees them).
    pub made: Vec<i64>,
    /// Konva's dummy measuring context (`getDummyContext`), once used.
    pub dummy: Option<i64>,
    /// The app's text-measuring canvas (`src/lib/measure.ts`), made on first use.
    pub measurer: Option<i64>,
}

fn n(v: &Value) -> f64 {
    v.as_f64().unwrap_or(f64::NAN)
}

/// The context's transform operations: each result computed in doubles and stored as float32, like SkMatrix
/// (whose concatenation multiplies and adds in double before rounding to float).
fn track(st: &mut (CtxState, Vec<CtxState>), name: &str, a: &[Value]) {
    track_f64(st, name, a);
    for v in st.0.matrix.iter_mut() {
        *v = *v as f32 as f64;
    }
}

fn track_f64(st: &mut (CtxState, Vec<CtxState>), name: &str, a: &[Value]) {
    let m = &mut st.0.matrix;
    match name {
        "save" => {
            let top = st.0.clone();
            st.1.push(top);
        }
        "restore" => {
            if let Some(top) = st.1.pop() {
                st.0 = top;
            }
        }
        // A new bitmap resets the whole context.
        "size" => *st = Default::default(),
        "scale" => {
            let (sx, sy) = (n(&a[0]), n(&a[1]));
            m[0] *= sx;
            m[1] *= sx;
            m[2] *= sy;
            m[3] *= sy;
        }
        "translate" => {
            let (tx, ty) = (n(&a[0]), n(&a[1]));
            m[4] += tx * m[0] + ty * m[2];
            m[5] += tx * m[1] + ty * m[3];
        }
        // AffineTransform::RotateRadians: the matrix times [cos, sin, −sin, cos, 0, 0].
        "rotate" => {
            let (c, s) = (crate::jsmath::cos(n(&a[0])), crate::jsmath::sin(n(&a[0])));
            *m = [c * m[0] + s * m[2], c * m[1] + s * m[3], -s * m[0] + c * m[2], -s * m[1] + c * m[3], m[4], m[5]];
        }
        "transform" => {
            let o: Vec<f64> = a[..6].iter().map(n).collect();
            *m = [
                o[0] * m[0] + o[1] * m[2],
                o[0] * m[1] + o[1] * m[3],
                o[2] * m[0] + o[3] * m[2],
                o[2] * m[1] + o[3] * m[3],
                o[4] * m[0] + o[5] * m[2] + m[4],
                o[4] * m[1] + o[5] * m[3] + m[5],
            ];
        }
        "setTransform" => {
            let o: Vec<f64> = a[..6].iter().map(n).collect();
            m.copy_from_slice(&o);
        }
        "set" => match a[0].as_str() {
            Some("imageSmoothingEnabled") => st.0.smoothing = a[1].as_bool().unwrap_or(true),
            Some("imageSmoothingQuality") => st.0.quality = a[1].as_str().unwrap_or("low").into(),
            Some("direction") => st.0.direction = a[1].as_str().unwrap_or("inherit").into(),
            _ => {}
        },
        _ => {}
    }
}

thread_local! {
    /// Milliseconds per canvas call name (`FLYER_RENDER_PROFILE=1`), printed to stderr after each render.
    pub static PROFILE: std::cell::RefCell<std::collections::BTreeMap<String, f64>> = Default::default();
}

pub fn profiling() -> bool {
    std::env::var_os("FLYER_RENDER_PROFILE").is_some()
}

/// What a render gives.
pub struct Rendered {
    /// Every call, in the trace format.
    pub calls: Vec<Value>,
    /// The `final` canvas's pixels, unpremultiplied RGBA, and its size.
    pub pixels: Option<(Vec<u8>, i32, i32)>,
    /// The canvas engine's report (unsupported calls or values, missing glyphs).
    pub report: Value,
    /// The first part of the drawing chain not ported yet, where the render stopped.
    pub unported: Option<String>,
    /// The binary arguments of `calls` (putImageData pixels…), by blob index.
    pub blobs: Vec<Vec<u8>>,
}

impl Renderer {
    /// A renderer whose bitmaps are the decoded assets, under their keys; `log`: keep every call.
    pub fn new(fonts: &FontStore, inputs: &Inputs, log: bool) -> Renderer {
        let mut ctx = Ctx::with_fonts("", fonts, vec![]);
        for a in inputs.assets.values() {
            ctx.add_bitmap(&a.key, a.image.clone());
        }
        Renderer { ctx, log, calls: vec![], count: 0, next_canvas: 0, next_grad: 0, states: HashMap::new(), made: vec![], dummy: None, measurer: None }
    }

    fn push(&mut self, call: Vec<Value>) {
        let i = self.count;
        self.count += 1;
        if let (Some(id), Some(name)) = (call[0].as_i64(), call[1].as_str()) {
            if id >= 0 {
                track(self.states.entry(id).or_default(), name, &call[2..]);
            }
        }
        if profiling() {
            let t = std::time::Instant::now();
            self.ctx.run(&call, i);
            let name = call[1].as_str().unwrap_or("?").to_string();
            let ms = t.elapsed().as_secs_f64() * 1000.0;
            if ms > 4.0 {
                eprintln!("slow call {ms:.1} ms: {}", Value::Array(call.clone()).to_string().chars().take(200).collect::<String>());
            }
            PROFILE.with(|p| *p.borrow_mut().entry(name).or_default() += ms);
        } else {
            self.ctx.run(&call, i);
        }
        if self.log {
            self.calls.push(Value::Array(call));
        }
    }

    /// Canvas `id`'s current context state.
    pub fn state(&self, id: i64) -> CtxState {
        self.states.get(&id).map(|s| s.0.clone()).unwrap_or_default()
    }

    /// measureText's font bounding box on canvas `id` (not a logged call: Konva reads it from the same
    /// measureText result whose width is logged).
    pub fn font_bounding_box(&mut self, id: i64) -> (f64, f64) {
        self.ctx.font_bounding_box(id)
    }

    /// A new canvas of `w`×`h` (`document.createElement('canvas')` and setting its size).
    pub fn canvas(&mut self, w: i32, h: i32) -> i64 {
        let id = self.next_canvas;
        self.next_canvas += 1;
        self.push(vec!["canvas".into(), id.into(), w.into(), h.into(), Value::Null]);
        id
    }

    /// A canvas element made earlier (`document.createElement('canvas')`, 300×150 and blank) that gets its
    /// context now: the recorder declares it with the pixels it holds.
    pub fn canvas_made_before(&mut self, w: i32, h: i32) -> i64 {
        let id = self.next_canvas;
        self.next_canvas += 1;
        let blob = self.ctx.add_blob(vec![0; (w * h * 4) as usize]);
        self.push(vec!["canvas".into(), id.into(), w.into(), h.into(), blob.into()]);
        id
    }

    /// A call on canvas `id`'s context: `name(args…)`, or `set`/`size` with the property and value.
    pub fn call(&mut self, id: i64, name: &str, args: Vec<Value>) {
        let mut c = vec![id.into(), name.into()];
        c.extend(args);
        self.push(c);
    }

    /// measureText's width (the call is logged with the width, as the recorder does).
    pub fn measure_text(&mut self, id: i64, text: &str) -> f64 {
        let w = self.ctx.measure(id, text) as f64;
        self.count += 1;
        if self.log {
            self.calls.push(json!([id, "measureText", text, { "width": w }]));
        }
        w
    }

    /// `getImageData(x, y, w, h)`: the pixels, logged with their FNV hash as the recorder does.
    pub fn get_image_data(&mut self, id: i64, x: i32, y: i32, w: i32, h: i32) -> Vec<u8> {
        let px = self.ctx.read_pixels(id, x, y, w, h);
        let hash = crate::canvas::fnv(&px);
        self.push(vec![id.into(), "getImageData".into(), x.into(), y.into(), w.into(), h.into(), json!({ "hash": hash })]);
        px
    }

    /// `putImageData(imageData, dx, dy)`.
    pub fn put_image_data(&mut self, id: i64, px: Vec<u8>, w: i32, h: i32, dx: i32, dy: i32) {
        let blob = self.ctx.add_blob(px);
        self.push(vec![id.into(), "putImageData".into(), json!({ "imagedata": blob, "w": w, "h": h }), dx.into(), dy.into()]);
    }

    /// `createLinearGradient(x0, y0, x1, y1)`: the gradient's id, for `{"grad": id}` values and `add_color_stop`.
    pub fn linear_gradient(&mut self, id: i64, x0: f64, y0: f64, x1: f64, y1: f64) -> i64 {
        let g = self.next_grad;
        self.next_grad += 1;
        self.push(vec![id.into(), "createLinearGradient".into(), x0.into(), y0.into(), x1.into(), y1.into(), json!({ "gradId": g })]);
        g
    }

    pub fn add_color_stop(&mut self, grad: i64, offset: f64, color: &str) {
        self.push(vec![(-1).into(), "addColorStop".into(), grad.into(), offset.into(), color.into()]);
    }

    /// Ends the render with canvas `id` as the result (`toDataURL` in the app, which then frees it).
    pub fn finish(mut self, id: Option<i64>, unported: Option<String>) -> Rendered {
        let mut pixels = None;
        if let Some(id) = id {
            self.push(vec![id.into(), "final".into()]);
            let (w, h) = self.ctx.size(id);
            pixels = self.ctx.take_final().map(|p| (p, w, h));
            crate::scene::after_final(&mut self, id);
        }
        let blobs = self.ctx.blobs().to_vec();
        Rendered { report: self.ctx.report(), calls: self.calls, pixels, unported, blobs }
    }
}

/// Draws `inputs.doc` at `inputs.width` px wide, keeping every call (for checks).
pub fn render(inputs: &Inputs, fonts_dir: &str) -> Rendered {
    render_with(inputs, &FontStore::new(fonts_dir), true)
}

/// Draws `inputs.doc` with shared fonts; `log`: keep every call in `Rendered::calls` (empty otherwise).
pub fn render_with(inputs: &Inputs, fonts: &FontStore, log: bool) -> Rendered {
    let t = std::time::Instant::now();
    let mut r = Renderer::new(fonts, inputs, log);
    if profiling() {
        PROFILE.with(|p| p.borrow_mut().insert("(new renderer)".into(), t.elapsed().as_secs_f64() * 1000.0));
    }
    let out = match crate::scene::draw(&mut r, inputs) {
        Ok(result) => r.finish(result, None),
        Err(u) => r.finish(None, Some(u.0)),
    };
    if profiling() {
        PROFILE.with(|p| {
            let mut p = p.borrow_mut();
            let mut v: Vec<(String, f64)> = p.iter().map(|(k, v)| (k.clone(), *v)).collect();
            v.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap());
            let calls: f64 = v.iter().map(|x| x.1).sum();
            eprintln!("render {:.1} ms, canvas calls {:.1} ms: {}", t.elapsed().as_secs_f64() * 1000.0, calls, v.iter().take(8).map(|(k, v)| format!("{k} {v:.1}")).collect::<Vec<_>>().join(", "));
            p.clear();
        });
    }
    out
}
