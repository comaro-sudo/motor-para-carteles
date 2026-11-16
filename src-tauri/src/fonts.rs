//! Windows system + per-user font enumeration.
//!
//! Fonts are identified by an index into the cached list, so the frontend
//! never sends filesystem paths back to the backend.

use serde::Serialize;
use std::{
    fs::File,
    path::{Path, PathBuf},
    sync::Mutex,
};
use ttf_parser::{name_id, Face};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FontInfo {
    pub id: usize,
    pub family: String,
    pub style: String,
    pub weight: u16,
    pub italic: bool,
    #[serde(skip)]
    pub path: PathBuf,
}

#[derive(Default)]
pub struct FontState(pub Mutex<Option<Vec<FontInfo>>>);

fn font_dirs() -> Vec<PathBuf> {
    let mut dirs = Vec::new();
    let windir = std::env::var("WINDIR").unwrap_or_else(|_| r"C:\Windows".into());
    dirs.push(Path::new(&windir).join("Fonts"));
    if let Ok(local) = std::env::var("LOCALAPPDATA") {
        dirs.push(Path::new(&local).join(r"Microsoft\Windows\Fonts"));
    }
    dirs
}

fn read_name(face: &Face, ids: &[u16]) -> Option<String> {
    for &id in ids {
        // Prefer a Unicode / English record.
        let mut fallback = None;
        for name in face.names() {
            if name.name_id != id {
                continue;
            }
            if let Some(s) = name.to_string() {
                if name.language_id == 0x0409 {
                    return Some(s);
                }
                fallback.get_or_insert(s);
            }
        }
        if fallback.is_some() {
            return fallback;
        }
    }
    None
}

fn parse_file(path: &Path) -> Option<FontInfo> {
    let file = File::open(path).ok()?;
    // SAFETY: the file is only read; font files are not expected to change while mapped.
    let mmap = unsafe { memmap2::Mmap::map(&file).ok()? };
    // For collections (.ttc) only face 0 is used: the browser FontFace API
    // cannot select a face index inside a collection.
    let face = Face::parse(&mmap, 0).ok()?;
    let family = read_name(&face, &[name_id::TYPOGRAPHIC_FAMILY, name_id::FAMILY])?;
    let style = read_name(&face, &[name_id::TYPOGRAPHIC_SUBFAMILY, name_id::SUBFAMILY])
        .unwrap_or_else(|| "Regular".into());
    Some(FontInfo {
        id: 0,
        family,
        style,
        weight: face.weight().to_number(),
        italic: face.is_italic(),
        path: path.to_path_buf(),
    })
}

pub fn scan() -> Vec<FontInfo> {
    let mut out = Vec::new();
    for dir in font_dirs() {
        let Ok(entries) = std::fs::read_dir(&dir) else { continue };
        for entry in entries.flatten() {
            let path = entry.path();
            let ext = path
                .extension()
                .and_then(|e| e.to_str())
                .map(|e| e.to_ascii_lowercase());
            if !matches!(ext.as_deref(), Some("ttf" | "otf" | "ttc" | "otc")) {
                continue;
            }
            if let Some(info) = parse_file(&path) {
                out.push(info);
            }
        }
    }
    out.sort_by(|a, b| {
        a.family
            .to_lowercase()
            .cmp(&b.family.to_lowercase())
            .then(a.italic.cmp(&b.italic))
            .then(a.weight.cmp(&b.weight))
    });
    // Same family/weight/italic installed twice (system + user): keep the first.
    out.dedup_by(|b, a| a.family == b.family && a.weight == b.weight && a.italic == b.italic);
    for (i, f) in out.iter_mut().enumerate() {
        f.id = i;
    }
    out
}

#[tauri::command]
pub async fn list_fonts(state: tauri::State<'_, FontState>) -> Result<Vec<FontInfo>, String> {
    if let Some(list) = state.0.lock().unwrap().as_ref() {
        return Ok(list.clone());
    }
    let list = tauri::async_runtime::spawn_blocking(scan)
        .await
        .map_err(|e| e.to_string())?;
    *state.0.lock().unwrap() = Some(list.clone());
    Ok(list)
}

#[tauri::command]
pub async fn font_bytes(
    id: usize,
    state: tauri::State<'_, FontState>,
) -> Result<tauri::ipc::Response, String> {
    let path = {
        let guard = state.0.lock().unwrap();
        let list = guard.as_ref().ok_or("fonts not scanned yet")?;
        list.get(id).ok_or("unknown font id")?.path.clone()
    };
    let bytes = std::fs::read(&path).map_err(|e| e.to_string())?;
    Ok(tauri::ipc::Response::new(bytes))
}

#[cfg(test)]
mod tests {
    #[test]
    fn scan_finds_fonts() {
        let list = super::scan();
        assert!(!list.is_empty(), "no fonts found");
        assert!(list.iter().any(|f| f.family == "Arial"), "Arial missing");
    }
}
