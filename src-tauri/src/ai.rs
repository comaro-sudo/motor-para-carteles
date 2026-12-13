//! Native ONNX inference service (rust-port-plan.md Phase 3 / rust-ab-stage-b-onnx.md).
//! Runs all four local ONNX models in Rust via `ort` (DirectML GPU on Windows with automatic
//! multi-threaded CPU fallback for `u2netp`; multi-threaded CPU for `ultraface`, `ppocr-det`,
//! and `migan-pipeline-v2`). Models are loaded lazily on first use from Tauri's embedded
//! asset resolver (`models/*.onnx`), with disk fallback in dev/tests — 100% offline.

use ort::{
    environment::Environment,
    session::{builder::GraphOptimizationLevel, Session},
    value::Tensor,
};
use std::{
    path::PathBuf,
    sync::{Arc, Mutex, OnceLock},
};
use tauri::AppHandle;

const U2NET_SIZE: usize = 320;
const FACE_W: usize = 320;
const FACE_H: usize = 240;
const IMAGENET_MEAN: [f32; 3] = [0.485, 0.456, 0.406];
const IMAGENET_STD: [f32; 3] = [0.229, 0.224, 0.225];

#[derive(Default)]
pub struct AiState {
    env: OnceLock<Environment>,
    u2netp: Arc<Mutex<Option<(Session, String)>>>,
    ultraface: Arc<Mutex<Option<Session>>>,
    ppocr: Arc<Mutex<Option<Session>>>,
    migan: Arc<Mutex<Option<Session>>>,
}

impl AiState {
    fn env(&self) -> Result<&Environment, String> {
        if let Some(e) = self.env.get() {
            return Ok(e);
        }
        let built = ort::init()
            .with_name("flyer-engine")
            .build()
            .map_err(|e| format!("ort init failed: {e}"))?;
        let _ = self.env.set(built);
        Ok(self.env.get().unwrap())
    }
}

fn cpu_threads() -> usize {
    std::thread::available_parallelism().map(|n| n.get()).unwrap_or(4)
}

fn build_cpu_session(env: &Environment, bytes: &[u8]) -> Result<Session, String> {
    Session::builder(env)
        .map_err(|e| e.to_string())?
        .with_optimization_level(GraphOptimizationLevel::Level3)
        .map_err(|e| e.to_string())?
        .with_intra_threads(cpu_threads())
        .map_err(|e| e.to_string())?
        .commit_from_memory(bytes)
        .map_err(|e| e.to_string())
}

fn build_u2net_session(env: &Environment, bytes: &[u8]) -> Result<(Session, String), String> {
    #[cfg(windows)]
    {
        if let Ok(builder) = Session::builder(env) {
            if let Ok(builder) = builder.with_optimization_level(GraphOptimizationLevel::Level3) {
                if let Ok(mut builder) = builder.with_execution_providers([ort::ep::DirectML::default().build()]) {
                    if let Ok(session) = builder.commit_from_memory(bytes) {
                        return Ok((session, "ort-directml".to_string()));
                    }
                }
            }
        }
    }
    let session = build_cpu_session(env, bytes)?;
    Ok((session, "ort-cpu".to_string()))
}

fn load_model_bytes(app: &AppHandle, file: &str) -> Result<Vec<u8>, String> {
    if let Some(asset) = app.asset_resolver().get(format!("models/{file}")) {
        return Ok(asset.bytes);
    }
    // Dev / fallback lookup on disk.
    for rel in [format!("public/models/{file}"), format!("../public/models/{file}")] {
        let p = PathBuf::from(&rel);
        if p.is_file() {
            return std::fs::read(&p).map_err(|e| format!("{rel}: {e}"));
        }
    }
    Err(format!("model not found: models/{file}"))
}

// --- Pure inference helpers (unit-testable without Tauri) ----------------------------------

pub fn run_u2netp_rgba(session: &mut Session, rgba: &[u8]) -> Result<Vec<f32>, String> {
    let n = U2NET_SIZE * U2NET_SIZE;
    if rgba.len() != n * 4 {
        return Err(format!("expected {} RGBA bytes for u2netp, got {}", n * 4, rgba.len()));
    }
    let mut max_v: u8 = 1;
    for p in rgba.chunks_exact(4) {
        max_v = max_v.max(p[0]).max(p[1]).max(p[2]);
    }
    let max_f = max_v as f32;
    let mut x = vec![0.0f32; 3 * n];
    for (p, px) in rgba.chunks_exact(4).enumerate() {
        for ch in 0..3 {
            x[ch * n + p] = (px[ch] as f32 / max_f - IMAGENET_MEAN[ch]) / IMAGENET_STD[ch];
        }
    }
    let input = Tensor::from_array(([1usize, 3, U2NET_SIZE, U2NET_SIZE], x)).map_err(|e| e.to_string())?;
    let outputs = session.run(ort::inputs![input]).map_err(|e| e.to_string())?;
    let (_shape, data) = outputs[0].try_extract_tensor::<f32>().map_err(|e| e.to_string())?;
    Ok(data.to_vec())
}

pub fn run_ultraface_rgba(session: &mut Session, rgba: &[u8], min_score: f32) -> Result<Vec<[f32; 5]>, String> {
    let n = FACE_W * FACE_H;
    if rgba.len() != n * 4 {
        return Err(format!("expected {} RGBA bytes for ultraface, got {}", n * 4, rgba.len()));
    }
    let mut x = vec![0.0f32; 3 * n];
    for (i, px) in rgba.chunks_exact(4).enumerate() {
        x[i] = (px[0] as f32 - 127.0) / 128.0;
        x[n + i] = (px[1] as f32 - 127.0) / 128.0;
        x[2 * n + i] = (px[2] as f32 - 127.0) / 128.0;
    }
    let input = Tensor::from_array(([1usize, 3, FACE_H, FACE_W], x)).map_err(|e| e.to_string())?;
    let outputs = session.run(ort::inputs![input]).map_err(|e| e.to_string())?;
    let (_s_shape, scores) = outputs["scores"].try_extract_tensor::<f32>().map_err(|e| e.to_string())?;
    let (_b_shape, boxes) = outputs["boxes"].try_extract_tensor::<f32>().map_err(|e| e.to_string())?;
    let mut out = Vec::new();
    for i in 0..(scores.len() / 2) {
        let score = scores[i * 2 + 1];
        if score < min_score {
            continue;
        }
        out.push([boxes[i * 4], boxes[i * 4 + 1], boxes[i * 4 + 2], boxes[i * 4 + 3], score]);
    }
    Ok(out)
}

pub fn run_ppocr_rgba(session: &mut Session, rgba: &[u8], w: usize, h: usize) -> Result<Vec<f32>, String> {
    let n = w * h;
    if rgba.len() != n * 4 {
        return Err(format!("expected {} RGBA bytes for ppocr, got {}", n * 4, rgba.len()));
    }
    let mut x = vec![0.0f32; 3 * n];
    for (i, px) in rgba.chunks_exact(4).enumerate() {
        for ch in 0..3 {
            x[ch * n + i] = (px[ch] as f32 / 255.0 - IMAGENET_MEAN[ch]) / IMAGENET_STD[ch];
        }
    }
    let input = Tensor::from_array(([1usize, 3, h, w], x)).map_err(|e| e.to_string())?;
    let outputs = session.run(ort::inputs![input]).map_err(|e| e.to_string())?;
    let (_shape, data) = outputs[0].try_extract_tensor::<f32>().map_err(|e| e.to_string())?;
    Ok(data.to_vec())
}

pub fn run_migan_rgba(session: &mut Session, rgba: &[u8], mask: &[u8], w: usize, h: usize) -> Result<Vec<u8>, String> {
    let n = w * h;
    if rgba.len() != n * 4 || mask.len() != n {
        return Err(format!("migan size mismatch: rgba={}, mask={}, n={}", rgba.len(), mask.len(), n));
    }
    let mut img = vec![0u8; 3 * n];
    for (i, px) in rgba.chunks_exact(4).enumerate() {
        img[i] = px[0];
        img[n + i] = px[1];
        img[2 * n + i] = px[2];
    }
    let img_t = Tensor::from_array(([1usize, 3, h, w], img)).map_err(|e| e.to_string())?;
    let mask_t = Tensor::from_array(([1usize, 1, h, w], mask.to_vec())).map_err(|e| e.to_string())?;
    let outputs = session.run(ort::inputs!["image" => img_t, "mask" => mask_t]).map_err(|e| e.to_string())?;
    let (_shape, r) = outputs[0].try_extract_tensor::<u8>().map_err(|e| e.to_string())?;
    let mut res = vec![255u8; 4 * n];
    for i in 0..n {
        res[i * 4] = r[i];
        res[i * 4 + 1] = r[n + i];
        res[i * 4 + 2] = r[2 * n + i];
    }
    Ok(res)
}

fn f32_slice_to_le_bytes(data: &[f32]) -> Vec<u8> {
    let mut bytes = Vec::with_capacity(data.len() * 4);
    for &v in data {
        bytes.extend_from_slice(&v.to_le_bytes());
    }
    bytes
}

// --- Tauri IPC commands --------------------------------------------------------------------

/// Which execution provider `u2netp` is using ("ort-directml" or "ort-cpu"), or None before first run.
#[tauri::command]
pub fn ai_subject_backend(state: tauri::State<'_, AiState>) -> Option<String> {
    state.u2netp.lock().unwrap().as_ref().map(|(_, ep)| ep.clone())
}

/// Runs `u2netp.onnx` on raw 320×320 RGBA bytes; returns raw 320×320 float32 LE bytes.
#[tauri::command]
pub async fn ai_subject_mask(
    app: AppHandle,
    state: tauri::State<'_, AiState>,
    request: tauri::ipc::Request<'_>,
) -> Result<tauri::ipc::Response, String> {
    let rgba = crate::files::raw_body(&request)?.to_vec();
    let env = state.env()?.clone();
    let slot = Arc::clone(&state.u2netp);
    let out = tauri::async_runtime::spawn_blocking(move || -> Result<Vec<u8>, String> {
        let mut guard = slot.lock().unwrap();
        if guard.is_none() {
            let bytes = load_model_bytes(&app, "u2netp.onnx")?;
            *guard = Some(build_u2net_session(&env, &bytes)?);
        }
        let (session, _) = guard.as_mut().unwrap();
        let raw = run_u2netp_rgba(session, &rgba)?;
        Ok(f32_slice_to_le_bytes(&raw))
    })
    .await
    .map_err(|e| e.to_string())??;
    Ok(tauri::ipc::Response::new(out))
}

/// Runs `ultraface-RFB-320.onnx` on raw 320×240 RGBA bytes + `x-min-score` header.
/// Returns `[x1, y1, x2, y2, score]` detections above `min_score`.
#[tauri::command]
pub async fn ai_ultraface(
    app: AppHandle,
    state: tauri::State<'_, AiState>,
    request: tauri::ipc::Request<'_>,
) -> Result<Vec<[f32; 5]>, String> {
    let rgba = crate::files::raw_body(&request)?.to_vec();
    let min_score: f32 = request
        .headers()
        .get("x-min-score")
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.parse().ok())
        .unwrap_or(0.75);
    let env = state.env()?.clone();
    let slot = Arc::clone(&state.ultraface);
    tauri::async_runtime::spawn_blocking(move || -> Result<Vec<[f32; 5]>, String> {
        let mut guard = slot.lock().unwrap();
        if guard.is_none() {
            let bytes = load_model_bytes(&app, "ultraface-RFB-320.onnx")?;
            *guard = Some(build_cpu_session(&env, &bytes)?);
        }
        run_ultraface_rgba(guard.as_mut().unwrap(), &rgba, min_score)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Runs `ppocr-det.onnx` on raw `w × h` RGBA bytes + `x-width`, `x-height` headers.
/// Returns raw float32 LE probability map bytes.
#[tauri::command]
pub async fn ai_ppocr_det(
    app: AppHandle,
    state: tauri::State<'_, AiState>,
    request: tauri::ipc::Request<'_>,
) -> Result<tauri::ipc::Response, String> {
    let rgba = crate::files::raw_body(&request)?.to_vec();
    let header_usize = |k: &str| {
        request
            .headers()
            .get(k)
            .and_then(|v| v.to_str().ok())
            .and_then(|s| s.parse::<usize>().ok())
            .ok_or_else(|| format!("missing {k}"))
    };
    let w = header_usize("x-width")?;
    let h = header_usize("x-height")?;
    let env = state.env()?.clone();
    let slot = Arc::clone(&state.ppocr);
    let out = tauri::async_runtime::spawn_blocking(move || -> Result<Vec<u8>, String> {
        let mut guard = slot.lock().unwrap();
        if guard.is_none() {
            let bytes = load_model_bytes(&app, "ppocr-det.onnx")?;
            *guard = Some(build_cpu_session(&env, &bytes)?);
        }
        let probs = run_ppocr_rgba(guard.as_mut().unwrap(), &rgba, w, h)?;
        Ok(f32_slice_to_le_bytes(&probs))
    })
    .await
    .map_err(|e| e.to_string())??;
    Ok(tauri::ipc::Response::new(out))
}

/// Runs `migan-pipeline-v2.onnx` on concatenated `rgba (4*n) + mask (n)` bytes + `x-width`, `x-height`.
/// Returns raw filled `rgba (4*n)` bytes.
#[tauri::command]
pub async fn ai_migan_inpaint(
    app: AppHandle,
    state: tauri::State<'_, AiState>,
    request: tauri::ipc::Request<'_>,
) -> Result<tauri::ipc::Response, String> {
    let body = crate::files::raw_body(&request)?.to_vec();
    let header_usize = |k: &str| {
        request
            .headers()
            .get(k)
            .and_then(|v| v.to_str().ok())
            .and_then(|s| s.parse::<usize>().ok())
            .ok_or_else(|| format!("missing {k}"))
    };
    let w = header_usize("x-width")?;
    let h = header_usize("x-height")?;
    let n = w * h;
    if body.len() != n * 5 {
        return Err(format!("expected {} bytes (rgba+mask), got {}", n * 5, body.len()));
    }
    let env = state.env()?.clone();
    let slot = Arc::clone(&state.migan);
    let out = tauri::async_runtime::spawn_blocking(move || -> Result<Vec<u8>, String> {
        let mut guard = slot.lock().unwrap();
        if guard.is_none() {
            let bytes = load_model_bytes(&app, "migan-pipeline-v2.onnx")?;
            *guard = Some(build_cpu_session(&env, &bytes)?);
        }
        let (rgba, mask) = body.split_at(n * 4);
        run_migan_rgba(guard.as_mut().unwrap(), rgba, mask, w, h)
    })
    .await
    .map_err(|e| e.to_string())??;
    Ok(tauri::ipc::Response::new(out))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn find_model(name: &str) -> Option<PathBuf> {
        for rel in [format!("../public/models/{name}"), format!("public/models/{name}")] {
            let p = PathBuf::from(rel);
            if p.is_file() {
                return Some(p);
            }
        }
        None
    }

    #[test]
    fn u2netp_and_ultraface_run_natively() {
        let env = ort::init().with_name("flyer-ai-test").build().unwrap();
        if let Some(p) = find_model("u2netp.onnx") {
            let bytes = std::fs::read(p).unwrap();
            let (mut sess, ep) = build_u2net_session(&env, &bytes).unwrap();
            assert!(ep == "ort-directml" || ep == "ort-cpu");
            let rgba = vec![128u8; U2NET_SIZE * U2NET_SIZE * 4];
            let out = run_u2netp_rgba(&mut sess, &rgba).unwrap();
            assert_eq!(out.len(), U2NET_SIZE * U2NET_SIZE);
            assert!(out.iter().all(|v| v.is_finite()));
        }
        if let Some(p) = find_model("ultraface-RFB-320.onnx") {
            let bytes = std::fs::read(p).unwrap();
            let mut sess = build_cpu_session(&env, &bytes).unwrap();
            let rgba = vec![128u8; FACE_W * FACE_H * 4];
            let dets = run_ultraface_rgba(&mut sess, &rgba, 0.75).unwrap();
            assert!(dets.is_empty(), "flat grey image has no faces");
        }
    }
}
