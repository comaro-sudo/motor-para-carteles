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
    /// Face inside a collection (.ttc/.otc); 0 for single-font files.
    #[serde(skip)]
    pub face_index: u32,
}

#[derive(Default)]
pub struct FontState(pub Mutex<Option<Vec<FontInfo>>>);

fn font_dirs() -> Vec<PathBuf> {
    let mut dirs = Vec::new();
    #[cfg(target_os = "windows")]
    {
        let windir = std::env::var("WINDIR").unwrap_or_else(|_| r"C:\Windows".into());
        dirs.push(Path::new(&windir).join("Fonts"));
        if let Ok(local) = std::env::var("LOCALAPPDATA") {
            dirs.push(Path::new(&local).join(r"Microsoft\Windows\Fonts"));
        }
    }
    #[cfg(target_os = "macos")]
    {
        dirs.push(PathBuf::from("/System/Library/Fonts"));
        dirs.push(PathBuf::from("/Library/Fonts"));
        if let Ok(home) = std::env::var("HOME") {
            dirs.push(Path::new(&home).join("Library/Fonts"));
        }
    }
    #[cfg(target_os = "linux")]
    {
        dirs.push(PathBuf::from("/usr/share/fonts"));
        dirs.push(PathBuf::from("/usr/local/share/fonts"));
        if let Ok(home) = std::env::var("HOME") {
            dirs.push(Path::new(&home).join(".local/share/fonts"));
            dirs.push(Path::new(&home).join(".fonts"));
        }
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

/// Every face of a font file: one for .ttf/.otf, all of them for a collection (.ttc/.otc).
/// The browser FontFace API can only load face 0 of a collection, so `font_bytes` cuts the
/// requested face out into a standalone font (`extract_face`).
fn parse_file(path: &Path) -> Vec<FontInfo> {
    let Ok(file) = File::open(path) else { return Vec::new() };
    // SAFETY: the file is only read; font files are not expected to change while mapped.
    let Ok(mmap) = (unsafe { memmap2::Mmap::map(&file) }) else { return Vec::new() };
    let count = ttf_parser::fonts_in_collection(&mmap).unwrap_or(1);
    (0..count)
        .filter_map(|i| {
            let face = Face::parse(&mmap, i).ok()?;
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
                face_index: i,
            })
        })
        .collect()
}

fn be_u16(b: &[u8], at: usize) -> Option<u16> {
    Some(u16::from_be_bytes(b.get(at..at + 2)?.try_into().ok()?))
}
fn be_u32(b: &[u8], at: usize) -> Option<u32> {
    Some(u32::from_be_bytes(b.get(at..at + 4)?.try_into().ok()?))
}

/// One face of a font collection as a standalone font file: its table directory and tables,
/// copied out with new offsets (4-byte aligned). Returns the input unchanged when it isn't a collection.
pub fn extract_face(data: &[u8], index: u32) -> Option<Vec<u8>> {
    if data.get(0..4)? != b"ttcf" {
        return Some(data.to_vec());
    }
    let num_fonts = be_u32(data, 8)?;
    if index >= num_fonts {
        return None;
    }
    let dir = be_u32(data, 12 + 4 * index as usize)? as usize;
    let sfnt_version = be_u32(data, dir)?;
    let num_tables = be_u16(data, dir + 4)? as usize;
    let header_len = 12 + 16 * num_tables;
    let mut out = Vec::with_capacity(header_len);
    out.extend_from_slice(data.get(dir..dir + 12)?);
    out[0..4].copy_from_slice(&sfnt_version.to_be_bytes());
    let mut tables: Vec<(u32, u32, usize, usize)> = Vec::with_capacity(num_tables);
    for t in 0..num_tables {
        let rec = dir + 12 + 16 * t;
        tables.push((be_u32(data, rec)?, be_u32(data, rec + 4)?, be_u32(data, rec + 8)? as usize, be_u32(data, rec + 12)? as usize));
    }
    out.resize(header_len, 0);
    let mut body: Vec<u8> = Vec::new();
    for (t, (tag, checksum, offset, length)) in tables.iter().enumerate() {
        let new_offset = header_len + body.len();
        let rec = 12 + 16 * t;
        out[rec..rec + 4].copy_from_slice(&tag.to_be_bytes());
        out[rec + 4..rec + 8].copy_from_slice(&checksum.to_be_bytes());
        out[rec + 8..rec + 12].copy_from_slice(&(new_offset as u32).to_be_bytes());
        out[rec + 12..rec + 16].copy_from_slice(&(*length as u32).to_be_bytes());
        body.extend_from_slice(data.get(*offset..offset + length)?);
        while body.len() % 4 != 0 {
            body.push(0);
        }
    }
    out.extend_from_slice(&body);
    Some(out)
}

fn walk_font_dir(dir: &Path, depth: u8, out: &mut Vec<FontInfo>) {
    if depth == 0 {
        return;
    }
    let Ok(entries) = std::fs::read_dir(dir) else { return };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            walk_font_dir(&path, depth - 1, out);
            continue;
        }
        let ext = path
            .extension()
            .and_then(|e| e.to_str())
            .map(|e| e.to_ascii_lowercase());
        if !matches!(ext.as_deref(), Some("ttf" | "otf" | "ttc" | "otc")) {
            continue;
        }
        out.extend(parse_file(&path));
    }
}

pub fn scan() -> Vec<FontInfo> {
    let mut out = Vec::new();
    for dir in font_dirs() {
        walk_font_dir(&dir, 6, &mut out);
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
    let (path, face_index) = {
        let guard = state.0.lock().unwrap();
        let list = guard.as_ref().ok_or("fonts not scanned yet")?;
        let f = list.get(id).ok_or("unknown font id")?;
        (f.path.clone(), f.face_index)
    };
    let bytes = std::fs::read(&path).map_err(|e| e.to_string())?;
    // A face of a collection is cut out into a standalone font the browser can load.
    let bytes = extract_face(&bytes, face_index).ok_or("font face not found in its collection")?;
    Ok(tauri::ipc::Response::new(bytes))
}

#[cfg(test)]
mod tests {
    #[test]
    fn collection_faces_become_standalone_fonts() {
        #[cfg(target_os = "windows")]
        let path = {
            let windir = std::env::var("WINDIR").unwrap_or_else(|_| r"C:\Windows".into());
            Some(std::path::Path::new(&windir).join(r"Fonts\cambria.ttc"))
        };
        #[cfg(target_os = "macos")]
        let path = Some(std::path::PathBuf::from("/System/Library/Fonts/Helvetica.ttc"));
        #[cfg(not(any(target_os = "windows", target_os = "macos")))]
        let path = super::scan()
            .into_iter()
            .find(|f| f.face_index > 0)
            .map(|f| f.path);

        let Some(path) = path else { return };
        let Ok(data) = std::fs::read(&path) else { return }; // not on every PC
        let n = ttf_parser::fonts_in_collection(&data).unwrap();
        assert!(n >= 2);
        for i in 0..n {
            let one = super::extract_face(&data, i).unwrap();
            assert_ne!(&one[0..4], b"ttcf");
            let a = ttf_parser::Face::parse(&data, i).unwrap();
            let b = ttf_parser::Face::parse(&one, 0).unwrap();
            assert_eq!(a.number_of_glyphs(), b.number_of_glyphs());
            assert_eq!(super::read_name(&a, &[ttf_parser::name_id::FAMILY]), super::read_name(&b, &[ttf_parser::name_id::FAMILY]));
        }
        #[cfg(target_os = "windows")]
        assert!(super::scan().iter().any(|f| f.family == "Cambria Math"));
    }

    #[test]
    fn single_fonts_pass_through() {
        let data = b"\x00\x01\x00\x00rest".to_vec();
        assert_eq!(super::extract_face(&data, 0).unwrap(), data);
    }

    #[test]
    fn scan_finds_fonts() {
        let list = super::scan();
        assert!(!list.is_empty(), "no fonts found");
        #[cfg(target_os = "windows")]
        assert!(list.iter().any(|f| f.family == "Arial"), "Arial missing");
    }
}
