//! `src/model/` in Rust (Rust UI stage U3, docs/plans/performance/rust-ui-port-plan.md; phases in
//! docs/plans/performance/rust-someday-plan.md §4). Each module is a line-by-line port of its TypeScript file and
//! must give the same output, byte for byte, as JSON (src/lib/modelWasm.test.ts compares the two).
//!
//! Phase 1 (2026-12-23): JavaScript-exact JSON and numbers, colour, palette, word wrap, presets, and reading and
//! writing `.flyer` projects.

pub mod color;
pub mod doc;
pub mod js;
pub mod json;
pub mod palette;
pub mod presets;
pub mod wrap;

// --- C-ABI exports for WebAssembly -----------------------------------------------------------------------------
// Text in: the caller writes UTF-8 into memory from `wasm_alloc`. Text out: the result sits in one buffer read with
// `wasm_result_ptr` / `wasm_result_len` until the next call. Status 0 = done, 1 = declined (run the TypeScript).

use std::cell::RefCell;

thread_local! {
    static RESULT: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
}

fn set_result(s: String) {
    RESULT.with(|r| *r.borrow_mut() = s.into_bytes());
}

#[no_mangle]
pub extern "C" fn wasm_alloc(len: usize) -> *mut u8 {
    let mut buf = Vec::<u8>::with_capacity(len.max(1));
    let ptr = buf.as_mut_ptr();
    std::mem::forget(buf);
    ptr
}

/// # Safety
/// `ptr` must come from `wasm_alloc(len)`.
#[no_mangle]
pub unsafe extern "C" fn wasm_free(ptr: *mut u8, len: usize) {
    if !ptr.is_null() {
        drop(Vec::from_raw_parts(ptr, 0, len.max(1)));
    }
}

#[no_mangle]
pub extern "C" fn wasm_result_ptr() -> *const u8 {
    RESULT.with(|r| r.borrow().as_ptr())
}

#[no_mangle]
pub extern "C" fn wasm_result_len() -> usize {
    RESULT.with(|r| r.borrow().len())
}

unsafe fn text<'a>(ptr: *const u8, len: usize) -> Option<&'a str> {
    std::str::from_utf8(std::slice::from_raw_parts(ptr, len)).ok()
}

/// `parseProject(json)`; the result is the project as JSON.
///
/// # Safety
/// `ptr`/`len` must be a valid buffer.
#[no_mangle]
pub unsafe extern "C" fn wasm_parse_project(ptr: *const u8, len: usize) -> u32 {
    match text(ptr, len).map(doc::parse_project) {
        Some(Ok(v)) => {
            set_result(json::stringify(&v));
            0
        }
        _ => 1,
    }
}

/// `serializeProject(p, ref)`: `p` is `JSON.stringify(project)`, `refs` is `{ [assetId]: ref(asset) }` as JSON.
///
/// # Safety
/// Both buffers must be valid.
#[no_mangle]
pub unsafe extern "C" fn wasm_serialize_project(p_ptr: *const u8, p_len: usize, r_ptr: *const u8, r_len: usize) -> u32 {
    let (Some(p), Some(r)) = (text(p_ptr, p_len), text(r_ptr, r_len)) else { return 1 };
    let (Ok(p), Ok(json::Value::Obj(r))) = (json::parse(p), json::parse(r)) else { return 1 };
    match doc::serialize_project(&p, &r) {
        Ok(s) => {
            set_result(s);
            0
        }
        Err(_) => 1,
    }
}

/// `JSON.stringify(JSON.parse(text))`: for the identity tests of the JSON layer.
///
/// # Safety
/// `ptr`/`len` must be a valid buffer.
#[no_mangle]
pub unsafe extern "C" fn wasm_json_roundtrip(ptr: *const u8, len: usize) -> u32 {
    match text(ptr, len).map(json::parse) {
        Some(Ok(v)) => {
            set_result(json::stringify(&v));
            0
        }
        _ => 1,
    }
}

/// Runs a small model function on a list of inputs, for the identity tests: `which` picks the function, `buf`
/// holds f64 arguments, the results go back into `out` (f64).
/// 1 = luminance/contrast/textOn/shade on colours given as 0xRRGGBB numbers, 2 = Math functions.
///
/// # Safety
/// The buffers must hold `n * arity` and `n * results` numbers.
#[no_mangle]
pub unsafe extern "C" fn wasm_math_check(which: u32, buf: *const f64, n: usize, out: *mut f64) {
    let a = std::slice::from_raw_parts(buf, n * 2);
    let o = std::slice::from_raw_parts_mut(out, n * 7);
    for i in 0..n {
        let (x, y) = (a[i * 2], a[i * 2 + 1]);
        let r = &mut o[i * 7..i * 7 + 7];
        match which {
            1 => {
                let hx = format!("#{:06x}", x as u32);
                let hy = format!("#{:06x}", y as u32);
                r[0] = color::luminance(&hx);
                r[1] = color::contrast(&hx, &hy);
                r[2] = if color::text_on(&hx) == "#111111" { 0.0 } else { 1.0 };
                r[3] = js::parse_int_hex(&color::shade(&hx, 0.3, Some(0.7))[1..]);
                let hsl = color::hex_to_hsl(&hx);
                r[4] = hsl.h;
                r[5] = hsl.s;
                r[6] = hsl.l;
            }
            _ => {
                r[0] = js::sin(x);
                r[1] = js::cos(x);
                r[2] = js::exp(y);
                r[3] = js::log(x.abs());
                r[4] = js::pow(x.abs(), y);
                r[5] = js::cbrt(x);
                r[6] = js::round(x);
            }
        }
    }
}

/// `wasm_alloc` for f64 buffers.
#[no_mangle]
pub extern "C" fn wasm_alloc_f64(len: usize) -> *mut f64 {
    let mut buf = Vec::<f64>::with_capacity(len.max(1));
    let ptr = buf.as_mut_ptr();
    std::mem::forget(buf);
    ptr
}

/// # Safety
/// `ptr` must come from `wasm_alloc_f64(len)`.
#[no_mangle]
pub unsafe extern "C" fn wasm_free_f64(ptr: *mut f64, len: usize) {
    if !ptr.is_null() {
        drop(Vec::from_raw_parts(ptr, 0, len.max(1)));
    }
}
