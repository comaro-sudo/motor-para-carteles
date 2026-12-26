//! The renderer's API (flyer-render-plan.md, R6): draw a flyer document from its decoded photos and logos, with
//! no call log, and encode the picture like the app's canvases do.
//!
//! ```ignore
//! let engine = Engine::new("public/fonts");             // once: fonts are loaded on first use and shared
//! let photo = Engine::decode("abc123", &jpeg_bytes)?;  // once per asset: shared by every flyer that uses it
//! let assets = BTreeMap::from([("abc123".to_string(), photo)]);
//! let picture = engine.render(&doc, 320.0, &assets)?;  // any thread: Engine is Send + Sync
//! let thumb = jpeg(&picture, 0.85);
//! ```
//!
//! The pixels are the ones `render::render` gives (the call-for-call port that `--check` compares with WebView2);
//! only the bitmap names differ, and they are lookup keys, not pixels.

use crate::canvas::FontStore;
use crate::inputs::{decode, Asset, Inputs};
use crate::render::render_with;
use serde_json::Value;
use skia_safe::{AlphaType, ColorSpace, ColorType, ImageInfo, Pixmap};
use std::collections::BTreeMap;
use std::sync::Arc;

/// Fonts shared by every render; cheap to share between threads.
pub struct Engine {
    fonts: FontStore,
}

/// A drawn flyer: unpremultiplied RGBA, as `getImageData` reads it.
pub struct Picture {
    pub width: i32,
    pub height: i32,
    pub rgba: Vec<u8>,
}

impl Engine {
    /// `fonts_dir`: the app's `public/fonts` (`fonts.json` and the font files).
    pub fn new(fonts_dir: &str) -> Engine {
        Engine { fonts: FontStore::new(fonts_dir) }
    }

    /// Decodes a photo or logo file (JPEG, PNG…) as the app's `createImageBitmap` does; `None` if it doesn't
    /// decode (the app then draws nothing for it). `id` is the document's `assetId`.
    pub fn decode(id: &str, bytes: &[u8]) -> Option<Arc<Asset>> {
        let mut a = decode(bytes, false)?;
        a.key = format!("asset-{id}");
        Some(Arc::new(a))
    }

    /// Draws `doc` (a `FlyerDoc` as JSON) `width` px wide. `assets` by asset id; ids that are missing are drawn
    /// as nothing, as in the app. An error names a part of the drawing chain that isn't ported.
    pub fn render(&self, doc: &Value, width: f64, assets: &BTreeMap<String, Arc<Asset>>) -> Result<Picture, String> {
        let inputs = Inputs { doc: doc.clone(), width, assets: assets.clone(), missing: vec![], absent: vec![] };
        let r = render_with(&inputs, &self.fonts, false);
        if let Some(u) = r.unported {
            return Err(format!("not ported: {u}"));
        }
        let (rgba, width, height) = r.pixels.ok_or("no picture")?;
        Ok(Picture { width, height, rgba })
    }
}

/// Encodes `p` with `enc` (skia-safe's pixmaps want writable pixels, so they get a copy).
fn encode_with(p: &Picture, enc: impl FnOnce(&Pixmap, &mut Vec<u8>) -> bool) -> Option<Vec<u8>> {
    // Tagged sRGB like the browser's canvas pixels, so the encoders write the same colour profile Chromium's do.
    let info = ImageInfo::new((p.width, p.height), ColorType::RGBA8888, AlphaType::Unpremul, ColorSpace::new_srgb());
    let mut px = p.rgba.clone();
    let pm = Pixmap::new(&info, &mut px, p.width as usize * 4)?;
    let mut out = vec![];
    enc(&pm, &mut out).then_some(out)
}

/// `canvas.toBlob(…, 'image/png')` as Chromium encodes it: Skia's Rust PNG encoder (`SkPngRustEncoder`, compression
/// `kLow` = `Level1WithUpFilter`): the `png` crate, deflate level 1, the Up filter on every row, the rows written
/// through a `StreamWriter`; no colour chunks for sRGB.
pub fn png(p: &Picture) -> Option<Vec<u8>> {
    use std::io::Write;
    // The stream writer wants a writer it owns ('static): the bytes go into a shared buffer.
    #[derive(Clone, Default)]
    struct Sink(std::rc::Rc<std::cell::RefCell<Vec<u8>>>);
    impl Write for Sink {
        fn write(&mut self, b: &[u8]) -> std::io::Result<usize> {
            self.0.borrow_mut().extend_from_slice(b);
            Ok(b.len())
        }
        fn flush(&mut self) -> std::io::Result<()> {
            Ok(())
        }
    }
    let sink = Sink::default();
    {
        let mut e = png18::Encoder::new(sink.clone(), p.width as u32, p.height as u32);
        e.set_color(png18::ColorType::Rgba);
        e.set_depth(png18::BitDepth::Eight);
        e.set_deflate_compression(png18::DeflateCompression::Level(1));
        e.set_filter(png18::Filter::Up);
        let w = e.write_header().ok()?;
        let mut sw = w.into_stream_writer().ok()?;
        for row in p.rgba.chunks(p.width as usize * 4) {
            sw.write_all(row).ok()?;
        }
        sw.finish().ok()?;
    }
    let out = sink.0.take();
    Some(out)
}

/// The libjpeg quality a canvas `quality` argument gives (Blink's `ImageEncoder::ComputeJpegQuality`: 0–1 scaled
/// to 0–100 and rounded, 0.92 when missing or out of range).
pub fn jpeg_quality(quality: f64) -> u32 {
    let q = if (0.0..=1.0).contains(&quality) { quality } else { 0.92 };
    (q * 100.0 + 0.5) as u32
}

/// `canvas.toBlob(…, 'image/jpeg', quality)` / `toDataURL`; see-through pixels are blended onto black.
pub fn jpeg(p: &Picture, quality: f64) -> Option<Vec<u8>> {
    use skia_safe::jpeg_encoder::{AlphaOption, Downsample, Options};
    let q = jpeg_quality(quality);
    let opts = Options {
        quality: q,
        downsample: if q == 100 { Downsample::No } else { Downsample::BothDirections },
        alpha_option: AlphaOption::BlendOnBlack,
        ..Default::default()
    };
    encode_with(p, |pm, out| skia_safe::jpeg_encoder::encode(pm, out, &opts))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn jpeg_quality_like_blink() {
        assert_eq!(jpeg_quality(0.85), 85);
        assert_eq!(jpeg_quality(0.95), 95);
        assert_eq!(jpeg_quality(1.0), 100);
        assert_eq!(jpeg_quality(-1.0), 92);
        assert_eq!(jpeg_quality(f64::NAN), 92);
    }

    #[test]
    fn encodes_and_decodes_back() {
        let (w, h) = (17, 9);
        let rgba: Vec<u8> = (0..w * h).flat_map(|i| [(i * 7) as u8, (i * 3) as u8, 200, 255]).collect();
        let p = Picture { width: w, height: h, rgba: rgba.clone() };
        let back = decode(&png(&p).unwrap(), false).unwrap();
        assert_eq!((back.w, back.h), (w, h));
        assert_eq!(back.rgba, rgba, "PNG is lossless");
        let j = jpeg(&p, 0.85).unwrap();
        assert_eq!(&j[..2], &[0xff, 0xd8]);
        assert!(decode(&j, false).is_some());
    }

    /// The encoders' bytes matched WebView2's on 60 flyers (JPEG at 1080 and 320, PNG at 1080; R6). These hashes
    /// guard them: a crate or Skia update that changes a byte fails here, and needs that check redone.
    #[test]
    fn encoded_bytes_unchanged() {
        let (w, h) = (64, 48);
        let rgba: Vec<u8> = (0..w * h).flat_map(|i| [(i * 7 % 251) as u8, (i / 3 % 256) as u8, (i * 13 % 199) as u8, 255]).collect();
        let p = Picture { width: w, height: h, rgba };
        let f = crate::inputs::fnv32;
        assert_eq!((f(&png(&p).unwrap()), f(&jpeg(&p, 0.85).unwrap())), (595584927, 4203119544));
    }

    #[test]
    fn engine_is_shareable() {
        fn send_sync<T: Send + Sync>() {}
        send_sync::<Engine>();
        send_sync::<Arc<Asset>>();
    }
}
