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
    /// Image files of a folder picked to relink missing photos (read by index, never by path).
    relink_files: Mutex<Vec<PathBuf>>,
    /// Text files (event info) of the folder picked for a new project.
    folder_texts: Mutex<Vec<PathBuf>>,
    /// The folder the project was started from (P3). Kept next to the project in
    /// `<name>.assets/.source-folder`, read and written only here: the path never reaches the webview.
    source: Mutex<Option<PathBuf>>,
    /// `.flyer` queued by an OS open-file event (macOS `RunEvent::Opened`).
    queued_open: Mutex<Option<PathBuf>>,
}

impl ProjectState {
    pub(crate) fn relink_path(&self, index: usize) -> Option<PathBuf> {
        self.relink_files.lock().unwrap().get(index).cloned()
    }

    pub(crate) fn export_dir_path(&self) -> Option<PathBuf> {
        self.export_dir
            .lock()
            .unwrap()
            .clone()
            .or_else(|| std::env::var("FLYER_E2E_SAVE_DIR").ok().map(PathBuf::from))
    }

    #[cfg(target_os = "macos")]
    pub(crate) fn queue_open(&self, path: PathBuf) -> bool {
        if startup_file(std::iter::once(path)).map(|p| *self.queued_open.lock().unwrap() = Some(p)).is_some() {
            return true;
        }
        false
    }
}

/// Sidecar file in the assets folder that remembers the source folder (never sent to the webview).
pub const SOURCE_FILE: &str = ".source-folder";

/// The remembered source folder of a project, if the sidecar exists and the folder still does.
pub fn read_source(project: &Path) -> Option<PathBuf> {
    let text = std::fs::read_to_string(assets_dir(project).join(SOURCE_FILE)).ok()?;
    let dir = PathBuf::from(text.trim());
    dir.is_dir().then_some(dir)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderContents {
    pub folder: String,
    pub images: Vec<FolderImage>,
    pub texts: Vec<FolderImage>,
}

/// Text files (.txt/.md) directly inside `dir`, sorted by name.
pub fn list_texts(dir: &Path) -> Vec<PathBuf> {
    let Ok(entries) = std::fs::read_dir(dir) else { return vec![] };
    let mut out: Vec<PathBuf> = entries
        .flatten()
        .map(|e| e.path())
        .filter(|p| p.is_file())
        .filter(|p| p.extension().and_then(|e| e.to_str()).map(|e| matches!(e.to_ascii_lowercase().as_str(), "txt" | "md")).unwrap_or(false))
        .collect();
    out.sort();
    out
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderImage {
    pub index: usize,
    pub name: String,
    pub size: u64,
}

const IMAGE_EXTS: [&str; 6] = ["jpg", "jpeg", "png", "webp", "gif", "svg"];

/// Image files directly inside `dir`, sorted by name.
pub fn list_images(dir: &Path) -> Vec<PathBuf> {
    let Ok(entries) = std::fs::read_dir(dir) else { return vec![] };
    let mut out: Vec<PathBuf> = entries
        .flatten()
        .map(|e| e.path())
        .filter(|p| p.is_file())
        .filter(|p| {
            p.extension()
                .and_then(|e| e.to_str())
                .map(|e| IMAGE_EXTS.contains(&e.to_ascii_lowercase().as_str()))
                .unwrap_or(false)
        })
        .collect();
    out.sort();
    out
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

pub(crate) fn header_name(request: &tauri::ipc::Request<'_>) -> Result<String, String> {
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

pub(crate) fn raw_body<'a>(request: &'a tauri::ipc::Request<'_>) -> Result<&'a Vec<u8>, String> {
    match request.body() {
        InvokeBody::Raw(bytes) => Ok(bytes),
        _ => Err("expected raw bytes".into()),
    }
}

// --- Single PNG export -----------------------------------------------------------

/// Saves PNG (or print PDF, by the suggested name's extension) bytes from the raw request body via a
/// save dialog. Returns the file name, or None if cancelled.
#[tauri::command]
pub async fn export_png(app: AppHandle, request: tauri::ipc::Request<'_>) -> Result<Option<String>, String> {
    let bytes = raw_body(&request)?;
    let suggested = header_name(&request).unwrap_or_else(|_| "flyer.png".into());
    let (label, ext) = if suggested.to_lowercase().ends_with(".pdf") { ("PDF for print", "pdf") } else { ("PNG image", "png") };
    let Some(path) = app.dialog().file().add_filter(label, &[ext]).set_file_name(&suggested).blocking_save_file() else {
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
    if let Some(src) = state.source.lock().unwrap().clone() {
        let dir = assets_dir(&pending);
        let _ = std::fs::create_dir_all(&dir);
        let _ = std::fs::write(dir.join(SOURCE_FILE), src.to_string_lossy().as_bytes());
    }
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
    *state.source.lock().unwrap() = read_source(&path);
    *state.current.lock().unwrap() = Some(path);
    Ok(Some(OpenedProject { name, json }))
}

/// The `.flyer` the app was started with (double-click in Explorer/Finder, via file association).
/// Checks OS open-file queue first (macOS `RunEvent::Opened`), then `argv` once per run.
/// Read here like `open_project`: only its name and JSON go to the webview.
#[tauri::command]
pub fn startup_project(state: tauri::State<'_, ProjectState>) -> Result<Option<OpenedProject>, String> {
    static ARGV_TAKEN: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
    let path = state.queued_open.lock().unwrap().take().or_else(|| {
        if ARGV_TAKEN.swap(true, std::sync::atomic::Ordering::SeqCst) {
            None
        } else {
            startup_file(std::env::args_os().skip(1).map(PathBuf::from))
        }
    });
    let Some(path) = path else {
        return Ok(None);
    };
    let json = std::fs::read_to_string(&path).map_err(|e| e.to_string())?;
    let name = file_name(&path);
    *state.source.lock().unwrap() = read_source(&path);
    *state.current.lock().unwrap() = Some(path);
    Ok(Some(OpenedProject { name, json }))
}

/// First argument that is an existing `.flyer` file.
pub fn startup_file(args: impl Iterator<Item = PathBuf>) -> Option<PathBuf> {
    args.into_iter().find(|p| {
        p.extension().and_then(|e| e.to_str()).is_some_and(|e| e.eq_ignore_ascii_case("flyer")) && p.is_file()
    })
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

// --- Relink missing photos -------------------------------------------------------------

/// A folder picked by the user. Tests set `FLYER_E2E_PICK_DIR` (in the app's own environment, never
/// sent from the webview) so the desktop e2e can drive "Start from a folder", "Add new photos" and
/// Relink without a native dialog it can't click.
fn pick_folder(app: &AppHandle, title: &str) -> Option<PathBuf> {
    if let Ok(dir) = std::env::var("FLYER_E2E_PICK_DIR") {
        let p = PathBuf::from(dir);
        return p.is_dir().then_some(p);
    }
    app.dialog().file().set_title(title).blocking_pick_folder()?.into_path().ok()
}

/// Asks for a folder and lists its images. Returns None if cancelled.
#[tauri::command]
pub async fn pick_relink_dir(app: AppHandle, state: tauri::State<'_, ProjectState>) -> Result<Option<Vec<FolderImage>>, String> {
    let Some(dir) = pick_folder(&app, "Folder with the project's photos") else {
        return Ok(None);
    };
    let files = list_images(&dir);
    let list = files
        .iter()
        .enumerate()
        .map(|(index, p)| FolderImage { index, name: file_name(p), size: std::fs::metadata(p).map(|m| m.len()).unwrap_or(0) })
        .collect();
    *state.relink_files.lock().unwrap() = files;
    Ok(Some(list))
}

/// New project from a folder: asks for it and lists its images and text files. None if cancelled.
#[tauri::command]
pub async fn pick_source_folder(app: AppHandle, state: tauri::State<'_, ProjectState>) -> Result<Option<FolderContents>, String> {
    let Some(dir) = pick_folder(&app, "Folder with the band photos, logo and event info") else {
        return Ok(None);
    };
    let describe = |files: &[PathBuf]| -> Vec<FolderImage> {
        files
            .iter()
            .enumerate()
            .map(|(index, p)| FolderImage { index, name: file_name(p), size: std::fs::metadata(p).map(|m| m.len()).unwrap_or(0) })
            .collect()
    };
    let images = list_images(&dir);
    let texts = list_texts(&dir);
    let out = FolderContents { folder: file_name(&dir), images: describe(&images), texts: describe(&texts) };
    *state.relink_files.lock().unwrap() = images;
    *state.folder_texts.lock().unwrap() = texts;
    *state.source.lock().unwrap() = Some(dir);
    Ok(Some(out))
}

/// Lists the images of the project's remembered source folder again (Relink…, "Add new photos
/// from the folder"), read by index like `pick_relink_dir`. None when there is no such folder.
#[tauri::command]
pub fn rescan_source_folder(state: tauri::State<'_, ProjectState>) -> Option<Vec<FolderImage>> {
    let dir = state.source.lock().unwrap().clone().filter(|d| d.is_dir())?;
    let files = list_images(&dir);
    let list = files
        .iter()
        .enumerate()
        .map(|(index, p)| FolderImage { index, name: file_name(p), size: std::fs::metadata(p).map(|m| m.len()).unwrap_or(0) })
        .collect();
    *state.relink_files.lock().unwrap() = files;
    Some(list)
}

/// One text file of the folder picked by `pick_source_folder` (UTF-8; other encodings decoded lossily).
#[tauri::command]
pub async fn read_folder_text(state: tauri::State<'_, ProjectState>, index: usize) -> Result<String, String> {
    let path = state.folder_texts.lock().unwrap().get(index).cloned().ok_or("unknown file")?;
    let bytes = std::fs::read(&path).map_err(|e| e.to_string())?;
    Ok(String::from_utf8_lossy(&bytes).into_owned())
}

/// Bytes of one image from the folder picked by `pick_relink_dir`, by its index in that list.
#[tauri::command]
pub async fn read_relink_file(state: tauri::State<'_, ProjectState>, index: usize) -> Result<tauri::ipc::Response, String> {
    let path = state.relink_files.lock().unwrap().get(index).cloned().ok_or("unknown file")?;
    let bytes = std::fs::read(&path).map_err(|e| e.to_string())?;
    Ok(tauri::ipc::Response::new(bytes))
}

#[tauri::command]
pub fn new_project(state: tauri::State<'_, ProjectState>) {
    *state.current.lock().unwrap() = None;
    *state.pending.lock().unwrap() = None;
    *state.source.lock().unwrap() = None;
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
    fn list_images_filters_and_sorts() {
        let dir = std::env::temp_dir().join(format!("flyer-list-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        for n in ["b.JPG", "a.png", "notes.txt", "c.webp", "logo.svg"] {
            std::fs::write(dir.join(n), b"x").unwrap();
        }
        let names: Vec<_> = list_images(&dir).iter().map(|p| file_name(p)).collect();
        assert_eq!(names, vec!["a.png", "b.JPG", "c.webp", "logo.svg"]);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn source_folder_sidecar() {
        let root = std::env::temp_dir().join(format!("flyer-src-{}", std::process::id()));
        let photos = root.join("photos");
        std::fs::create_dir_all(&photos).unwrap();
        let project = root.join("show.flyer");
        assert_eq!(read_source(&project), None);
        std::fs::create_dir_all(assets_dir(&project)).unwrap();
        std::fs::write(assets_dir(&project).join(SOURCE_FILE), photos.to_string_lossy().as_bytes()).unwrap();
        assert_eq!(read_source(&project), Some(photos.clone()));
        // Folder gone → nothing remembered.
        std::fs::remove_dir_all(&photos).unwrap();
        assert_eq!(read_source(&project), None);
        let _ = std::fs::remove_dir_all(&root);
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

    #[test]
    fn startup_file_picks_an_existing_flyer() {
        let dir = std::env::temp_dir().join(format!("flyer-startup-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let show = dir.join("Show.FLYER");
        std::fs::write(&show, b"{}").unwrap();
        let args = vec![PathBuf::from("--flag"), dir.join("missing.flyer"), dir.join("photo.jpg"), show.clone()];
        assert_eq!(startup_file(args.into_iter()), Some(show));
        assert_eq!(startup_file(vec![PathBuf::from("x.txt")].into_iter()), None);
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
