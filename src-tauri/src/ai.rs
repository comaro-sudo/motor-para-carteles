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
const YUNET_SIZE: usize = 640;
const SFACE_SIZE: usize = 112;
const POSE_SIZE: usize = 640;
const POSE_PAD: f32 = 114.0;
const INSTR_SIZE: usize = 640;
const IMAGENET_MEAN: [f32; 3] = [0.485, 0.456, 0.406];
const IMAGENET_STD: [f32; 3] = [0.229, 0.224, 0.225];

#[derive(Default)]
pub struct AiState {
    env: OnceLock<Environment>,
    u2netp: Arc<Mutex<Option<(Session, String)>>>,
    ultraface: Arc<Mutex<Option<Session>>>,
    ppocr: Arc<Mutex<Option<Session>>>,
    migan: Arc<Mutex<Option<Session>>>,
    yunet: Arc<Mutex<Option<Session>>>,
    sface: Arc<Mutex<Option<Session>>>,
    rtmo: Arc<Mutex<Option<Session>>>,
    dfine: Arc<Mutex<Option<Session>>>,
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

/// Drops the u2netp session (DirectML holds about 0.7 GB for it); the next mask loads it again.
#[tauri::command]
pub async fn ai_release_subject(state: tauri::State<'_, AiState>) -> Result<(), String> {
    let slot = Arc::clone(&state.u2netp);
    tauri::async_runtime::spawn_blocking(move || *slot.lock().unwrap() = None).await.map_err(|e| e.to_string())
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

// --- Face fingerprints: YuNet points + SFace (rust-ab-round-2-plan.md R1) ---------------------
// The web path (src/lib/faceIds.ts) prepares the pixels on a canvas; only the two model runs move here.

/// RGBA → BGR planes 0–255 (`cv.dnn.blobFromImage`, as `bgrPlanes` in faceIds.ts).
fn bgr_planes(rgba: &[u8], n: usize) -> Vec<f32> {
    let mut x = vec![0.0f32; 3 * n];
    for (i, px) in rgba.chunks_exact(4).enumerate() {
        x[i] = px[2] as f32;
        x[n + i] = px[1] as f32;
        x[2 * n + i] = px[0] as f32;
    }
    x
}

/// YuNet on 640×640 RGBA → `[score, x0, y0, … x4, y4]` (640 px) for every cell scoring over 0.5, unsorted.
/// Same maths as `allLandmarks` in faceIds.ts (f64, then f32 for transport).
pub fn run_yunet_rgba(session: &mut Session, rgba: &[u8]) -> Result<Vec<[f32; 11]>, String> {
    const N: usize = YUNET_SIZE;
    if rgba.len() != N * N * 4 {
        return Err(format!("expected {} RGBA bytes for yunet, got {}", N * N * 4, rgba.len()));
    }
    let input = Tensor::from_array(([1usize, 3, N, N], bgr_planes(rgba, N * N))).map_err(|e| e.to_string())?;
    let outputs = session.run(ort::inputs![input]).map_err(|e| e.to_string())?;
    let mut out = Vec::new();
    for st in [8usize, 16, 32] {
        let cols = N / st;
        let (_, cls) = outputs[format!("cls_{st}").as_str()].try_extract_tensor::<f32>().map_err(|e| e.to_string())?;
        let (_, obj) = outputs[format!("obj_{st}").as_str()].try_extract_tensor::<f32>().map_err(|e| e.to_string())?;
        let (_, kp) = outputs[format!("kps_{st}").as_str()].try_extract_tensor::<f32>().map_err(|e| e.to_string())?;
        for i in 0..cls.len() {
            let score = ((cls[i] as f64).clamp(0.0, 1.0) * (obj[i] as f64).clamp(0.0, 1.0)).sqrt();
            if score <= 0.5 {
                continue;
            }
            let (r, c) = ((i / cols) as f64, (i % cols) as f64);
            let mut row = [score as f32; 11];
            for n in 0..5 {
                row[1 + 2 * n] = ((kp[i * 10 + 2 * n] as f64 + c) * st as f64) as f32;
                row[2 + 2 * n] = ((kp[i * 10 + 2 * n + 1] as f64 + r) * st as f64) as f32;
            }
            out.push(row);
        }
    }
    Ok(out)
}

/// SFace on an aligned 112×112 RGBA face → 128 numbers.
pub fn run_sface_rgba(session: &mut Session, rgba: &[u8]) -> Result<Vec<f32>, String> {
    const S: usize = SFACE_SIZE;
    if rgba.len() != S * S * 4 {
        return Err(format!("expected {} RGBA bytes for sface, got {}", S * S * 4, rgba.len()));
    }
    let input = Tensor::from_array(([1usize, 3, S, S], bgr_planes(rgba, S * S))).map_err(|e| e.to_string())?;
    let outputs = session.run(ort::inputs![input]).map_err(|e| e.to_string())?;
    let (_, data) = outputs[0].try_extract_tensor::<f32>().map_err(|e| e.to_string())?;
    Ok(data.to_vec())
}

/// RTMO's input from a 640×640 RGBA picture with the photo in its top-left `nw × nh`: BGR planes,
/// grey 114 outside the photo. Same numbers as `poseTensor` in model/heads.ts.
pub fn pose_tensor(rgba: &[u8], nw: usize, nh: usize) -> Vec<f32> {
    const N: usize = POSE_SIZE * POSE_SIZE;
    let mut x = vec![POSE_PAD; 3 * N];
    for y in 0..nh.min(POSE_SIZE) {
        for xx in 0..nw.min(POSE_SIZE) {
            let i = y * POSE_SIZE + xx;
            x[i] = rgba[i * 4 + 2] as f32;
            x[N + i] = rgba[i * 4 + 1] as f32;
            x[2 * N + i] = rgba[i * 4] as f32;
        }
    }
    x
}

/// RTMO-s (8-bit) pose model on a 640×640 RGBA picture → `[n, dets (n×5), keypoints (n×17×3)]`, input px.
/// The head boxes are made from these in TypeScript (`headsFromPose`), as on the web path.
pub fn run_rtmo_rgba(session: &mut Session, rgba: &[u8], nw: usize, nh: usize) -> Result<Vec<f32>, String> {
    if rgba.len() != POSE_SIZE * POSE_SIZE * 4 {
        return Err(format!("expected {} RGBA bytes for rtmo, got {}", POSE_SIZE * POSE_SIZE * 4, rgba.len()));
    }
    let input = Tensor::from_array(([1usize, 3, POSE_SIZE, POSE_SIZE], pose_tensor(rgba, nw, nh))).map_err(|e| e.to_string())?;
    let outputs = session.run(ort::inputs![input]).map_err(|e| e.to_string())?;
    let (shape, dets) = outputs["dets"].try_extract_tensor::<f32>().map_err(|e| e.to_string())?;
    let n = if shape.len() >= 2 { shape[1] as usize } else { 0 };
    let (_, kps) = outputs["keypoints"].try_extract_tensor::<f32>().map_err(|e| e.to_string())?;
    let mut out = Vec::with_capacity(1 + dets.len() + kps.len());
    out.push(n as f32);
    out.extend_from_slice(&dets[..(n * 5).min(dets.len())]);
    out.extend_from_slice(&kps[..(n * 51).min(kps.len())]);
    Ok(out)
}

fn header_usize(request: &tauri::ipc::Request<'_>, name: &str) -> Result<usize, String> {
    request
        .headers()
        .get(name)
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.parse().ok())
        .ok_or_else(|| format!("missing header {name}"))
}

/// Runs RTMO-s natively on a 640×640 RGBA picture (`x-nw`, `x-nh`: the photo's size in it);
/// returns `run_rtmo_rgba`'s numbers as float32 LE bytes.
#[tauri::command]
pub async fn ai_rtmo(app: AppHandle, state: tauri::State<'_, AiState>, request: tauri::ipc::Request<'_>) -> Result<tauri::ipc::Response, String> {
    let rgba = crate::files::raw_body(&request)?.to_vec();
    let nw = header_usize(&request, "x-nw")?;
    let nh = header_usize(&request, "x-nh")?;
    let env = state.env()?.clone();
    let slot = Arc::clone(&state.rtmo);
    let out = tauri::async_runtime::spawn_blocking(move || -> Result<Vec<f32>, String> {
        let mut guard = slot.lock().unwrap();
        if guard.is_none() {
            let bytes = load_model_bytes(&app, "rtmo-s-int8.onnx")?;
            *guard = Some(build_cpu_session(&env, &bytes)?);
        }
        run_rtmo_rgba(guard.as_mut().unwrap(), &rgba, nw, nh)
    })
    .await
    .map_err(|e| e.to_string())??;
    Ok(tauri::ipc::Response::new(f32_slice_to_le_bytes(&out)))
}

/// Lets go of the pose and instrument models after a batch of photos (memory-plan.md M5; about 80 + 90 MB).
#[tauri::command]
pub async fn ai_release_pose(state: tauri::State<'_, AiState>) -> Result<(), String> {
    let slots = [Arc::clone(&state.rtmo), Arc::clone(&state.dfine)];
    tauri::async_runtime::spawn_blocking(move || {
        for s in slots {
            *s.lock().unwrap() = None;
        }
    })
    .await
    .map_err(|e| e.to_string())
}

/// The instrument model's input from the 640×640 stretched RGBA picture: RGB planes, 0–1.
/// Same numbers as `instrumentTensor` in model/instruments.ts.
pub fn instrument_tensor(rgba: &[u8]) -> Vec<f32> {
    const N: usize = INSTR_SIZE * INSTR_SIZE;
    let mut x = vec![0f32; 3 * N];
    for i in 0..N {
        x[i] = rgba[i * 4] as f32 / 255.0;
        x[N + i] = rgba[i * 4 + 1] as f32 / 255.0;
        x[2 * N + i] = rgba[i * 4 + 2] as f32 / 255.0;
    }
    x
}

/// D-FINE small Objects365 (8-bit) on a 640×640 RGBA picture → `[q, c, logits (q×c), boxes (q×4)]`.
/// The instruments are picked from these in TypeScript (`instrumentsFromDetector`), as on the web path.
pub fn run_dfine_rgba(session: &mut Session, rgba: &[u8]) -> Result<Vec<f32>, String> {
    if rgba.len() != INSTR_SIZE * INSTR_SIZE * 4 {
        return Err(format!("expected {} RGBA bytes for dfine, got {}", INSTR_SIZE * INSTR_SIZE * 4, rgba.len()));
    }
    let input = Tensor::from_array(([1usize, 3, INSTR_SIZE, INSTR_SIZE], instrument_tensor(rgba))).map_err(|e| e.to_string())?;
    let outputs = session.run(ort::inputs!["pixel_values" => input]).map_err(|e| e.to_string())?;
    let (shape, logits) = outputs["logits"].try_extract_tensor::<f32>().map_err(|e| e.to_string())?;
    let (q, c) = if shape.len() >= 3 { (shape[1] as usize, shape[2] as usize) } else { (0, 0) };
    let (_, boxes) = outputs["pred_boxes"].try_extract_tensor::<f32>().map_err(|e| e.to_string())?;
    let mut out = Vec::with_capacity(2 + logits.len() + boxes.len());
    out.push(q as f32);
    out.push(c as f32);
    out.extend_from_slice(&logits[..(q * c).min(logits.len())]);
    out.extend_from_slice(&boxes[..(q * 4).min(boxes.len())]);
    Ok(out)
}

/// Runs the instrument model natively on the 640×640 stretched RGBA picture; returns `run_dfine_rgba`'s
/// numbers as float32 LE bytes.
#[tauri::command]
pub async fn ai_dfine(app: AppHandle, state: tauri::State<'_, AiState>, request: tauri::ipc::Request<'_>) -> Result<tauri::ipc::Response, String> {
    let rgba = crate::files::raw_body(&request)?.to_vec();
    let env = state.env()?.clone();
    let slot = Arc::clone(&state.dfine);
    let out = tauri::async_runtime::spawn_blocking(move || -> Result<Vec<f32>, String> {
        let mut guard = slot.lock().unwrap();
        if guard.is_none() {
            let bytes = load_model_bytes(&app, "dfine-s-obj365-int8.onnx")?;
            *guard = Some(build_cpu_session(&env, &bytes)?);
        }
        run_dfine_rgba(guard.as_mut().unwrap(), &rgba)
    })
    .await
    .map_err(|e| e.to_string())??;
    Ok(tauri::ipc::Response::new(f32_slice_to_le_bytes(&out)))
}

/// Runs YuNet natively on 640×640 RGBA; returns `[score, 5 points]` rows (see `run_yunet_rgba`).
#[tauri::command]
pub async fn ai_yunet(app: AppHandle, state: tauri::State<'_, AiState>, request: tauri::ipc::Request<'_>) -> Result<Vec<[f32; 11]>, String> {
    let rgba = crate::files::raw_body(&request)?.to_vec();
    let env = state.env()?.clone();
    let slot = Arc::clone(&state.yunet);
    tauri::async_runtime::spawn_blocking(move || {
        let mut guard = slot.lock().unwrap();
        if guard.is_none() {
            let bytes = load_model_bytes(&app, "face_detection_yunet_2023mar.onnx")?;
            *guard = Some(build_cpu_session(&env, &bytes)?);
        }
        run_yunet_rgba(guard.as_mut().unwrap(), &rgba)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Runs SFace (int8) natively on a 112×112 RGBA face; returns 128 float32 (LE bytes).
#[tauri::command]
pub async fn ai_sface(app: AppHandle, state: tauri::State<'_, AiState>, request: tauri::ipc::Request<'_>) -> Result<tauri::ipc::Response, String> {
    let rgba = crate::files::raw_body(&request)?.to_vec();
    let env = state.env()?.clone();
    let slot = Arc::clone(&state.sface);
    let out = tauri::async_runtime::spawn_blocking(move || -> Result<Vec<f32>, String> {
        let mut guard = slot.lock().unwrap();
        if guard.is_none() {
            let bytes = load_model_bytes(&app, "face_recognition_sface_2021dec_int8.onnx")?;
            *guard = Some(build_cpu_session(&env, &bytes)?);
        }
        run_sface_rgba(guard.as_mut().unwrap(), &rgba)
    })
    .await
    .map_err(|e| e.to_string())??;
    Ok(tauri::ipc::Response::new(f32_slice_to_le_bytes(&out)))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Diagnosis for R1 (web vs native YuNet must match): `YUNET_DIAG=<dir with in640.rgba>`, optional
    /// `YUNET_THREADS` (default 1) and `YUNET_OPT` (0 disable, 1 basic, 2 extended, 3 all; default 3).
    /// Writes the raw cls/obj/kps outputs (strides 8, 16, 32) to `<dir>/native-<threads>-<opt>.bin`.
    #[test]
    #[ignore]
    fn yunet_raw_outputs_for_diagnosis() {
        let Ok(dir) = std::env::var("YUNET_DIAG") else { return };
        let threads: usize = std::env::var("YUNET_THREADS").ok().and_then(|v| v.parse().ok()).unwrap_or(1);
        let opt: u8 = std::env::var("YUNET_OPT").ok().and_then(|v| v.parse().ok()).unwrap_or(3);
        let level = match opt {
            0 => GraphOptimizationLevel::Disable,
            1 => GraphOptimizationLevel::Level1,
            2 => GraphOptimizationLevel::Level2,
            _ => GraphOptimizationLevel::Level3,
        };
        let env = ort::init().with_name("yunet-diag").build().unwrap();
        let bytes = std::fs::read(find_model("face_detection_yunet_2023mar.onnx").unwrap()).unwrap();
        let mut sess = Session::builder(&env).unwrap().with_optimization_level(level).unwrap().with_intra_threads(threads).unwrap().commit_from_memory(&bytes).unwrap();
        let rgba = std::fs::read(format!("{dir}/in640.rgba")).unwrap();
        let input = Tensor::from_array(([1usize, 3, YUNET_SIZE, YUNET_SIZE], bgr_planes(&rgba, YUNET_SIZE * YUNET_SIZE))).unwrap();
        let outputs = sess.run(ort::inputs![input]).unwrap();
        let mut all: Vec<f32> = Vec::new();
        for st in [8, 16, 32] {
            for k in ["cls", "obj", "kps"] {
                let (_, d) = outputs[format!("{k}_{st}").as_str()].try_extract_tensor::<f32>().unwrap();
                all.extend_from_slice(d);
            }
        }
        std::fs::write(format!("{dir}/native-{threads}-{opt}.bin"), f32_slice_to_le_bytes(&all)).unwrap();
    }

    #[test]
    fn pose_tensor_pads_and_swaps_channels() {
        let mut rgba = vec![0u8; POSE_SIZE * POSE_SIZE * 4];
        rgba[0..4].copy_from_slice(&[10, 20, 30, 255]);
        let x = pose_tensor(&rgba, 1, 1);
        let n = POSE_SIZE * POSE_SIZE;
        assert_eq!((x[0], x[n], x[2 * n]), (30.0, 20.0, 10.0));
        assert_eq!((x[1], x[n + 1], x[2 * n + 1]), (POSE_PAD, POSE_PAD, POSE_PAD));
    }

    #[test]
    fn rtmo_runs_natively() {
        let Some(p) = find_model("rtmo-s-int8.onnx") else { return };
        let env = ort::init().with_name("flyer-ai-test-pose").build().unwrap();
        let mut sess = build_cpu_session(&env, &std::fs::read(p).unwrap()).unwrap();
        let out = run_rtmo_rgba(&mut sess, &vec![128u8; POSE_SIZE * POSE_SIZE * 4], 640, 480).unwrap();
        let n = out[0] as usize;
        assert_eq!(out.len(), 1 + n * 5 + n * 51);
        assert!(out.iter().all(|v| v.is_finite()));
    }

    #[test]
    fn instrument_tensor_scales_rgb() {
        let mut rgba = vec![0u8; INSTR_SIZE * INSTR_SIZE * 4];
        rgba[0..4].copy_from_slice(&[255, 51, 0, 255]);
        let x = instrument_tensor(&rgba);
        let n = INSTR_SIZE * INSTR_SIZE;
        assert_eq!((x[0], x[n], x[2 * n]), (1.0, 0.2, 0.0));
    }

    #[test]
    fn dfine_runs_natively() {
        let Some(p) = find_model("dfine-s-obj365-int8.onnx") else { return };
        let env = ort::init().with_name("flyer-ai-test-dfine").build().unwrap();
        let mut sess = build_cpu_session(&env, &std::fs::read(p).unwrap()).unwrap();
        let out = run_dfine_rgba(&mut sess, &vec![128u8; INSTR_SIZE * INSTR_SIZE * 4]).unwrap();
        let (q, c) = (out[0] as usize, out[1] as usize);
        assert_eq!((q, c), (300, 366));
        assert_eq!(out.len(), 2 + q * c + q * 4);
        assert!(out.iter().all(|v| v.is_finite()));
    }

    #[test]
    fn yunet_and_sface_run_natively() {
        let env = ort::init().with_name("flyer-ai-test-faces").build().unwrap();
        if let Some(p) = find_model("face_detection_yunet_2023mar.onnx") {
            let mut sess = build_cpu_session(&env, &std::fs::read(p).unwrap()).unwrap();
            let dets = run_yunet_rgba(&mut sess, &vec![128u8; YUNET_SIZE * YUNET_SIZE * 4]).unwrap();
            assert!(dets.is_empty(), "flat grey image has no faces");
        }
        if let Some(p) = find_model("face_recognition_sface_2021dec_int8.onnx") {
            let mut sess = build_cpu_session(&env, &std::fs::read(p).unwrap()).unwrap();
            let v = run_sface_rgba(&mut sess, &vec![100u8; SFACE_SIZE * SFACE_SIZE * 4]).unwrap();
            assert_eq!(v.len(), 128);
            assert!(v.iter().all(|x| x.is_finite()));
        }
    }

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
