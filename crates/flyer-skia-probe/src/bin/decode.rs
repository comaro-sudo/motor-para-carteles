//! N1 (docs/plans/platform/native-ui-plan.md §6): decodes photos with Skia's codecs the way the page gets them
//! (`createImageBitmap(blob)`, then drawn on a 2D canvas and read back with getImageData), so the pixels can be
//! compared with WebView2's.
//!
//!   flyer-skia-decode <out dir> <image>...    # writes <out dir>/<name>.skia.rgba (unpremultiplied RGBA) per image
//!
//! Prints one JSON line per image: name, width, height, orientation-applied size, encoded colour space.
#![allow(deprecated)]

#[path = "../msvc_stl.rs"]
mod msvc_stl;

use skia_safe::{surfaces, AlphaType, ColorSpace, ColorType, Data, Image, ImageInfo, Paint};
use std::path::Path;

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let out = Path::new(&args[0]);
    for file in &args[1..] {
        let name = Path::new(file).file_name().unwrap().to_string_lossy().to_string();
        let bytes = std::fs::read(file).expect("read image");
        let Some(img) = Image::from_encoded(Data::new_copy(&bytes)) else {
            println!("{}", serde_json::json!({ "name": name, "error": "decode failed" }));
            continue;
        };
        let (w, h) = (img.width(), img.height());
        // The page's canvas: N32 premultiplied, sRGB; drawImage at 1:1, then getImageData (unpremultiplied).
        let info = ImageInfo::new_n32_premul((w, h), ColorSpace::new_srgb());
        let mut s = surfaces::raster(&info, None, None).expect("surface");
        s.canvas().draw_image(&img, (0, 0), Some(&Paint::default()));
        let read = ImageInfo::new((w, h), ColorType::RGBA8888, AlphaType::Unpremul, ColorSpace::new_srgb());
        let mut px = vec![0u8; (w * h * 4) as usize];
        assert!(s.read_pixels(&read, &mut px, (w * 4) as usize, (0, 0)));
        std::fs::write(out.join(format!("{name}.skia.rgba")), &px).expect("write");
        let cs = img.color_space().map(|c| if c.is_srgb() { "srgb".to_string() } else { "other".to_string() });
        println!("{}", serde_json::json!({ "name": name, "w": w, "h": h, "colorSpace": cs }));
    }
}
