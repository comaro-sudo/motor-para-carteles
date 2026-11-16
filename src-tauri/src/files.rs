//! Project + export file I/O. Every path comes from a native dialog opened
//! here in Rust, so the webview cannot write to arbitrary locations.

use serde::Serialize;
use std::{path::PathBuf, sync::Mutex};
use tauri::{ipc::InvokeBody, AppHandle};
use tauri_plugin_dialog::DialogExt;

#[derive(Default)]
pub struct ProjectState(pub Mutex<Option<PathBuf>>);

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenedProject {
    pub name: String,
    pub json: String,
}

fn file_name(p: &std::path::Path) -> String {
    p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default()
}

/// Saves PNG bytes (raw request body). Returns the file name, or None if cancelled.
#[tauri::command]
pub async fn export_png(
    app: AppHandle,
    request: tauri::ipc::Request<'_>,
) -> Result<Option<String>, String> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("expected raw PNG bytes".into());
    };
    let suggested = request
        .headers()
        .get("x-file-name")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("flyer.png")
        .to_string();
    let Some(path) = app
        .dialog()
        .file()
        .add_filter("PNG image", &["png"])
        .set_file_name(&suggested)
        .blocking_save_file()
    else {
        return Ok(None);
    };
    let path = path.into_path().map_err(|e| e.to_string())?;
    std::fs::write(&path, bytes).map_err(|e| e.to_string())?;
    Ok(Some(file_name(&path)))
}

/// Saves the project JSON. Reuses the current path unless `save_as` or none yet.
#[tauri::command]
pub async fn save_project(
    app: AppHandle,
    state: tauri::State<'_, ProjectState>,
    json: String,
    save_as: bool,
) -> Result<Option<String>, String> {
    let current = state.0.lock().unwrap().clone();
    let path = match current {
        Some(p) if !save_as => p,
        _ => {
            let Some(p) = app
                .dialog()
                .file()
                .add_filter("Flyer project", &["flyer"])
                .set_file_name("untitled.flyer")
                .blocking_save_file()
            else {
                return Ok(None);
            };
            p.into_path().map_err(|e| e.to_string())?
        }
    };
    std::fs::write(&path, json).map_err(|e| e.to_string())?;
    let name = file_name(&path);
    *state.0.lock().unwrap() = Some(path);
    Ok(Some(name))
}

#[tauri::command]
pub async fn open_project(
    app: AppHandle,
    state: tauri::State<'_, ProjectState>,
) -> Result<Option<OpenedProject>, String> {
    let Some(p) = app
        .dialog()
        .file()
        .add_filter("Flyer project", &["flyer"])
        .blocking_pick_file()
    else {
        return Ok(None);
    };
    let path = p.into_path().map_err(|e| e.to_string())?;
    let json = std::fs::read_to_string(&path).map_err(|e| e.to_string())?;
    let name = file_name(&path);
    *state.0.lock().unwrap() = Some(path);
    Ok(Some(OpenedProject { name, json }))
}

#[tauri::command]
pub fn new_project(state: tauri::State<'_, ProjectState>) {
    *state.0.lock().unwrap() = None;
}
