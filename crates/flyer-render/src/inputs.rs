//! A flyer's inputs as `n1-replay.mjs` writes them next to each trace (flyer-render-plan.md §3):
//! `flyer-XX.doc.json` = `{ doc, width, assets: { id: mime type } }`, and the files `assets/<id>`.
//!
//! Photos and logos are decoded like the app gets them (`createImageBitmap(blob)`, N1: identical on 74/74 photos)
//! and named like the recorder names bitmaps: `<w>x<h>-<FNV-1a 32 of the unpremultiplied RGBA, hex>`.

use serde_json::Value;
use skia_safe::{surfaces, AlphaType, ColorSpace, ColorType, Data, Image, ImageInfo, Paint};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;

/// One decoded photo or logo.
pub struct Asset {
    /// The recorder's bitmap name.
    pub key: String,
    pub w: i32,
    pub h: i32,
    /// Unpremultiplied RGBA, as getImageData reads it.
    pub rgba: Vec<u8>,
    /// The bitmap drawn (`canvas::bitmap_image` of `rgba`), made once.
    pub image: Image,
}

/// A flyer's document, output width and decoded assets.
pub struct Inputs {
    pub doc: Value,
    pub width: f64,
    /// By asset id. An asset that doesn't decode is missing (the app draws nothing for it). Shared, so one
    /// decoded photo can serve many renders.
    pub assets: BTreeMap<String, Arc<Asset>>,
    /// Assets the app had that are missing here or don't decode (a render would differ).
    pub missing: Vec<String>,
    /// Asset ids the document names that the app didn't have either (deleted assets): drawn as nothing in both.
    pub absent: Vec<String>,
}

pub fn fnv32(d: &[u8]) -> u32 {
    let mut h: u32 = 0x811c9dc5;
    for &b in d {
        h = (h ^ b as u32).wrapping_mul(0x01000193);
    }
    h
}

/// Decodes an image file's bytes like `createImageBitmap` + drawImage + getImageData on the page.
/// `recorded_key`: name it like the recorder (hashes every byte, 30 ms on a 5 MP photo); otherwise the key is empty.
pub fn decode(bytes: &[u8], recorded_key: bool) -> Option<Asset> {
    let img = Image::from_encoded(Data::new_copy(bytes))?;
    let (w, h) = (img.width(), img.height());
    let info = ImageInfo::new_n32_premul((w, h), ColorSpace::new_srgb());
    let mut s = surfaces::raster(&info, None, None)?;
    s.canvas().draw_image(&img, (0, 0), Some(&Paint::default()));
    let read = ImageInfo::new((w, h), ColorType::RGBA8888, AlphaType::Unpremul, ColorSpace::new_srgb());
    let mut rgba = vec![0u8; (w * h * 4) as usize];
    if !s.read_pixels(&read, &mut rgba, (w * 4) as usize, (0, 0)) {
        return None;
    }
    let key = if recorded_key { format!("{w}x{h}-{:x}", fnv32(&rgba)) } else { String::new() };
    let image = crate::canvas::bitmap_image(w, h, &rgba)?;
    Some(Asset { key, w, h, rgba, image })
}

impl Inputs {
    /// Reads `flyer-XX.doc.json` and decodes its assets from the `assets` folder beside it, with bitmaps named
    /// like the recorder names them (for comparing call logs).
    pub fn load(doc_file: &Path) -> Result<Inputs, String> {
        Self::load_with(doc_file, true)
    }

    /// Like `load`; with `recorded_keys` false the bitmaps are named `asset-<id>` instead, which skips hashing
    /// the pixels. The picture is the same (the name is only a lookup key).
    pub fn load_with(doc_file: &Path, recorded_keys: bool) -> Result<Inputs, String> {
        let text = std::fs::read_to_string(doc_file).map_err(|e| format!("{}: {e}", doc_file.display()))?;
        let info: Value = serde_json::from_str(&text).map_err(|e| format!("{}: {e}", doc_file.display()))?;
        let dir: PathBuf = doc_file.parent().unwrap_or(Path::new(".")).join("assets");
        let mut assets = BTreeMap::new();
        let mut missing = vec![];
        if let Some(list) = info["assets"].as_object() {
            for id in list.keys() {
                match std::fs::read(dir.join(id)).ok().and_then(|b| decode(&b, recorded_keys)) {
                    Some(mut a) => {
                        if !recorded_keys {
                            a.key = format!("asset-{id}");
                        }
                        assets.insert(id.clone(), Arc::new(a));
                    }
                    None => missing.push(id.clone()),
                }
            }
        }
        // Ids the document draws that the asset list lacks: the app had no pixels for them either.
        let mut absent = vec![];
        if let Some(els) = info["doc"]["elements"].as_array() {
            for el in els.iter().filter(|e| e["type"] == "image") {
                for id in [el["assetId"].as_str(), el["cutout"]["maskId"].as_str()].into_iter().flatten() {
                    if !assets.contains_key(id) && !missing.iter().chain(&absent).any(|m| m == id) {
                        absent.push(id.to_string());
                    }
                }
            }
        }
        Ok(Inputs { width: info["width"].as_f64().unwrap_or(1080.0), doc: info["doc"].clone(), assets, missing, absent })
    }
}
