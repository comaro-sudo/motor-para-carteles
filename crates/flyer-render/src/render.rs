//! Drawing a flyer from its document (flyer-render-plan.md §2): the ported drawing chain makes its 2D-canvas calls
//! through a `Renderer`, which logs each call in the trace format (for the call-stream check, `calls.rs`) and runs
//! it on the N1 canvas engine (`canvas.rs`), so the pixels come out as the browser's would for the same calls.

use crate::canvas::Ctx;
use crate::inputs::Inputs;
use serde_json::{json, Value};

/// Records and runs 2D-canvas calls.
pub struct Renderer {
    ctx: Ctx,
    calls: Vec<Value>,
    next_canvas: i64,
    next_grad: i64,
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
}

impl Renderer {
    /// A renderer whose bitmaps are the decoded assets, under the recorder's bitmap names.
    pub fn new(fonts_dir: &str, inputs: &Inputs) -> Renderer {
        let mut ctx = Ctx::new("", fonts_dir, vec![]);
        for a in inputs.assets.values() {
            ctx.add_bitmap_rgba(&a.key, a.w, a.h, &a.rgba);
        }
        Renderer { ctx, calls: vec![], next_canvas: 0, next_grad: 0 }
    }

    fn push(&mut self, call: Vec<Value>) {
        let i = self.calls.len();
        self.ctx.run(&call, i);
        self.calls.push(Value::Array(call));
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
        self.calls.push(json!([id, "measureText", text, { "width": w }]));
        w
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
        Rendered { report: self.ctx.report(), calls: self.calls, pixels, unported }
    }
}

/// Draws `inputs.doc` at `inputs.width` px wide.
pub fn render(inputs: &Inputs, fonts_dir: &str) -> Rendered {
    let mut r = Renderer::new(fonts_dir, inputs);
    match crate::scene::draw(&mut r, inputs) {
        Ok(result) => r.finish(result, None),
        Err(u) => r.finish(None, Some(u.0)),
    }
}
