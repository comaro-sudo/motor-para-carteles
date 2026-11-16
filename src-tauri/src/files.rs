//! Project + export file I/O.
//!
//! Security model: every directory comes from a native dialog opened here in
//! Rust, and the webview can only pass plain file *names* (validated by
//! `safe_name`), never paths. So the frontend cannot read or write outside
//! the project's folder or the chosen export folder.
//!
//! A project `Show.flyer` keeps its images in a sibling folder `Show.assets/`.

use serde::Serialize;
use std::{
    path::{Path, PathBuf},
    sync::Mutex,
};
use tauri::{ipc::InvokeBody, AppHandle};
use tauri_plugin_dialog::DialogExt;

#[derive(Default)]
pub struct ProjectState {
    /// Where the open project lives (set by open / save).
    current: Mutex<Option<PathBuf>>,
    /// Target of a save in progress (set by `choose_project_path`).
    pending: Mutex<Option<PathBuf>>,
    /// Folder chosen for batch export.
    export_dir: Mutex<Option<PathBuf>>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenedProject {
    pub name: String,
    pub json: String,
}

fn file_name(p: &Path) -> String {
    p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default()
}

/// Plain file name only: no separators, no "..", no leading dot, sane length.
pub fn safe_name(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 150
        && !name.starts_with('.')
        && !name.contains("..")
        && name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_' | ' ' | '(' | ')'))
}

/// `C:\x\Show.flyer` → `C:\x\Show.assets`
pub fn assets_dir(project: &Path) -> PathBuf {
    let stem = project.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_else(|| "project".into());
    project.with_file_name(format!("{stem}.assets"))
}

fn header_name(request: &tauri::ipc::Request<'_>) -> Result<String, String> {
    let name = request
        .headers()
        .get("x-file-name")
        .and_then(|v| v.to_str().ok())
        .ok_or("missing x-file-name header")?
        .to_string();
    if !safe_name(&name) {
        return Err(format!("invalid file name: {name}"));
    }
    Ok(name)
}

fn raw_body<'a>(request: &'a tauri::ipc::Request<'_>) -> Result<&'a Vec<u8>, String> {
    match request.body() {
        InvokeBody::Raw(bytes) => Ok(bytes),
        _ => Err("expected raw bytes".into()),
    }
}

// --- Single PNG export -----------------------------------------------------------

/// Saves PNG bytes (raw request body) via a save dialog. Returns the file name, or None if cancelled.
#[tauri::command]
pub async fn export_png(app: AppHandle, request: tauri::ipc::Request<'_>) -> Result<Option<String>, String> {
    let bytes = raw_body(&request)?;
    let suggested = header_name(&request).unwrap_or_else(|_| "flyer.png".into());
    let Some(path) = app.dialog().file().add_filter("PNG image", &["png"]).set_file_name(&suggested).blocking_save_file() else {
        return Ok(None);
    };
    let path = path.into_path().map_err(|e| e.to_string())?;
    std::fs::write(&path, bytes).map_err(|e| e.to_string())?;
    Ok(Some(file_name(&path)))
}

// --- Batch export ------------------------------------------------------------------------

/// Asks for an export folder. Returns its name, or None if cancelled.
#[tauri::command]
pub async fn pick_export_dir(app: AppHandle, state: tauri::State<'_, ProjectState>) -> Result<Option<String>, String> {
    let Some(dir) = app.dialog().file().set_title("Export flyers to…").blocking_pick_folder() else {
        return Ok(None);
    };
    let dir = dir.into_path().map_err(|e| e.to_string())?;
    let name = file_name(&dir);
    *state.export_dir.lock().unwrap() = Some(dir);
    Ok(Some(name))
}

/// Writes one exported file (raw body, name in x-file-name) into the chosen export folder.
#[tauri::command]
pub async fn write_export(state: tauri::State<'_, ProjectState>, request: tauri::ipc::Request<'_>) -> Result<(), String> {
    let name = header_name(&request)?;
    let dir = state.export_dir.lock().unwrap().clone().ok_or("no export folder chosen")?;
    std::fs::write(dir.join(name), raw_body(&request)?).map_err(|e| e.to_string())
}

// --- Project save (3 steps: choose path → write missing assets → write JSON) -------------

/// Step 1. Picks the save target (dialog unless saving in place). Returns the file name, or None if cancelled.
#[tauri::command]
pub async fn choose_project_path(app: AppHandle, state: tauri::State<'_, ProjectState>, save_as: bool) -> Result<Option<String>, String> {
    let current = state.current.lock().unwrap().clone();
    let path = match current {
        Some(p) if !save_as => p,
        _ => {
            let Some(p) = app.dialog().file().add_filter("Flyer project", &["flyer"]).set_file_name("untitled.flyer").blocking_save_file() else {
                return Ok(None);
            };
            p.into_path().map_err(|e| e.to_string())?
        }
    };
    let name = file_name(&path);
    *state.pending.lock().unwrap() = Some(path);
    Ok(Some(name))
}

/// Step 2a. Asset files already present next to the save target.
#[tauri::command]
pub fn list_project_assets(state: tauri::State<'_, ProjectState>) -> Result<Vec<String>, String> {
    let pending = state.pending.lock().unwrap().clone().ok_or("no save in progress")?;
    let dir = assets_dir(&pending);
    let Ok(entries) = std::fs::read_dir(dir) else { return Ok(vec![]) };
    Ok(entries.flatten().filter(|e| e.path().is_file()).map(|e| e.file_name().to_string_lossy().into_owned()).collect())
}

/// Step 2b. Writes one asset (raw body, name in x-file-name) into the save target's assets folder.
#[tauri::command]
pub async fn write_project_asset(state: tauri::State<'_, ProjectState>, request: tauri::ipc::Request<'_>) -> Result<(), String> {
    let name = header_name(&request)?;
    let pending = state.pending.lock().unwrap().clone().ok_or("no save in progress")?;
    let dir = assets_dir(&pending);
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    std::fs::write(dir.join(name), raw_body(&request)?).map_err(|e| e.to_string())
}

/// Step 3. Writes the JSON, deletes asset files no longer used, and makes the target the current project.
#[tauri::command]
pub async fn write_project(state: tauri::State<'_, ProjectState>, json: String, keep: Vec<String>) -> Result<String, String> {
    let pending = state.pending.lock().unwrap().take().ok_or("no save in progress")?;
    std::fs::write(&pending, json).map_err(|e| e.to_string())?;
    prune_assets(&assets_dir(&pending), &keep);
    let name = file_name(&pending);
    *state.current.lock().unwrap() = Some(pending);
    Ok(name)
}

pub fn prune_assets(dir: &Path, keep: &[String]) {
    let Ok(entries) = std::fs::read_dir(dir) else { return };
    for e in entries.flatten() {
        let n = e.file_name().to_string_lossy().into_owned();
        if e.path().is_file() && !keep.contains(&n) {
            let _ = std::fs::remove_file(e.path());
        }
    }
}

// --- Open -----------------------------------------------------------------------------------

#[tauri::command]
pub async fn open_project(app: AppHandle, state: tauri::State<'_, ProjectState>) -> Result<Option<OpenedProject>, String> {
    let Some(p) = app.dialog().file().add_filter("Flyer project", &["flyer"]).blocking_pick_file() else {
        return Ok(None);
    };
    let path = p.into_path().map_err(|e| e.to_string())?;
    let json = std::fs::read_to_string(&path).map_err(|e| e.to_string())?;
    let name = file_name(&path);
    *state.current.lock().unwrap() = Some(path);
    Ok(Some(OpenedProject { name, json }))
}

/// Reads one asset of the open project.
#[tauri::command]
pub async fn read_project_asset(state: tauri::State<'_, ProjectState>, name: String) -> Result<tauri::ipc::Response, String> {
    if !safe_name(&name) {
        return Err(format!("invalid file name: {name}"));
    }
    let current = state.current.lock().unwrap().clone().ok_or("no project open")?;
    let bytes = std::fs::read(assets_dir(&current).join(&name)).map_err(|e| format!("{name}: {e}"))?;
    Ok(tauri::ipc::Response::new(bytes))
}

#[tauri::command]
pub fn new_project(state: tauri::State<'_, ProjectState>) {
    *state.current.lock().unwrap() = None;
    *state.pending.lock().unwrap() = None;
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn safe_names() {
        assert!(safe_name("abc123.jpg"));
        assert!(safe_name("Night Static - 03 (poster).png"));
        for bad in ["", "../x.jpg", "a/b.jpg", "a\\b.jpg", ".hidden", "c:x", "a..b"] {
            assert!(!safe_name(bad), "{bad} should be rejected");
        }
    }

    #[test]
    fn assets_dir_is_sibling() {
        let p = Path::new(r"C:\shows\Night Static.flyer");
        assert_eq!(assets_dir(p), Path::new(r"C:\shows\Night Static.assets"));
    }

    #[test]
    fn prune_keeps_listed_files() {
        let dir = std::env::temp_dir().join(format!("flyer-prune-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        for n in ["a.jpg", "b.jpg", "c.png"] {
            std::fs::write(dir.join(n), b"x").unwrap();
        }
        prune_assets(&dir, &["a.jpg".into(), "c.png".into()]);
        let mut left: Vec<_> = std::fs::read_dir(&dir).unwrap().flatten().map(|e| e.file_name().to_string_lossy().into_owned()).collect();
        left.sort();
        assert_eq!(left, vec!["a.jpg", "c.png"]);
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
