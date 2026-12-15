//! CMYK print PDF (on-hold-plan.md §3, built 2026-11-22): the webview renders the flyer as a 300 dpi PNG
//! (RGB, the only thing a canvas can do); here it is converted to CMYK with LittleCMS through the print
//! shop's ICC profile and written as PDF/X-1a:2003 (DeviceCMYK image, the profile as OutputIntent,
//! TrimBox/BleedBox, crop marks in black only).
//!
//! Profile: the one the user picked ("Print profile…", copied into the app's config folder and only
//! named towards the webview), else Windows' own US web coated (SWOP) profile, `RSWOP.icm`.

use flate2::{write::ZlibEncoder, Compression};
use lcms2::{ColorSpaceSignature, Flags, InfoType, Intent, Locale, PixelFormat, Profile, Transform};
use std::io::Write;
use std::path::PathBuf;
use tauri::{AppHandle, Manager};
use tauri_plugin_dialog::DialogExt;

/// A CMYK output profile: its bytes and a readable name.
pub struct PrintProfile {
    pub icc: Vec<u8>,
    pub name: String,
}

fn describe(p: &Profile) -> String {
    p.info(InfoType::Description, Locale::none()).filter(|s| !s.trim().is_empty()).unwrap_or_else(|| "CMYK profile".into())
}

/// Checks the bytes are a CMYK output profile; returns its description.
pub fn check_profile(icc: &[u8]) -> Result<String, String> {
    let p = Profile::new_icc(icc).map_err(|_| "Not an ICC colour profile.".to_string())?;
    if p.color_space() != ColorSpaceSignature::CmykData {
        return Err("That profile isn't a CMYK (print) profile.".into());
    }
    Ok(describe(&p))
}

/// sRGB → CMYK through `icc`, relative colorimetric with black-point compensation. `rgba` is composited
/// over white. Returns CMYK bytes (255 = 100% ink) and the total area coverage, 99.5th percentile, in %.
pub fn to_cmyk(rgba: &[u8], icc: &[u8]) -> Result<(Vec<u8>, u32), String> {
    let out = Profile::new_icc(icc).map_err(|e| e.to_string())?;
    let srgb = Profile::new_srgb();
    let t: Transform<[u8; 3], [u8; 4]> = Transform::new_flags(&srgb, PixelFormat::RGB_8, &out, PixelFormat::CMYK_8, Intent::RelativeColorimetric, Flags::BLACKPOINT_COMPENSATION)
        .map_err(|e| e.to_string())?;
    let rgb: Vec<[u8; 3]> = rgba
        .chunks_exact(4)
        .map(|p| {
            let a = p[3] as u32;
            let over = |c: u8| ((c as u32 * a + 255 * (255 - a) + 127) / 255) as u8;
            [over(p[0]), over(p[1]), over(p[2])]
        })
        .collect();
    let mut cmyk = vec![[0u8; 4]; rgb.len()];
    t.transform_pixels(&rgb, &mut cmyk);
    // Total ink per pixel (0–400%), as a histogram for the percentile.
    let mut hist = vec![0u32; 401];
    for p in &cmyk {
        let tac = (p.iter().map(|&v| v as u32).sum::<u32>() * 100 + 127) / 255;
        hist[tac.min(400) as usize] += 1;
    }
    let want = (cmyk.len() as f64 * 0.995) as u32;
    let mut acc = 0;
    let mut tac = 0;
    for (v, n) in hist.iter().enumerate() {
        acc += n;
        if acc >= want {
            tac = v as u32;
            break;
        }
    }
    Ok((cmyk.into_iter().flatten().collect(), tac))
}

fn deflate(data: &[u8]) -> Vec<u8> {
    let mut e = ZlibEncoder::new(Vec::new(), Compression::default());
    e.write_all(data).expect("deflate in memory");
    e.finish().expect("deflate in memory")
}

/// PDF literal string: printable Latin-1, ( ) \ escaped.
fn pdf_str(s: &str) -> String {
    let mut o = String::from("(");
    for ch in s.chars() {
        match ch {
            '(' | ')' | '\\' => {
                o.push('\\');
                o.push(ch);
            }
            c if (' '..='~').contains(&c) => o.push(c),
            _ => {}
        }
    }
    o.push(')');
    o
}

fn n(v: f64) -> String {
    let r = (v * 1000.0).round() / 1000.0;
    if r.fract() == 0.0 { format!("{}", r as i64) } else { format!("{r}") }
}

pub struct PdfInput<'a> {
    pub cmyk: &'a [u8],
    pub width: u32,
    pub height: u32,
    /// Bleed per side, px.
    pub bleed: u32,
    pub dpi: f64,
    pub icc: &'a [u8],
    pub profile_name: &'a str,
    pub title: &'a str,
    /// PDF date, e.g. "D:20261122120000Z".
    pub date: &'a str,
}

const SLUG: f64 = 27.0; // pt: room for crop marks
const MARK: f64 = 18.0;
const GAP: f64 = 3.0;

struct PageLayout {
    media_box: String,
    bleed_box: String,
    trim_box: String,
    content: String,
}

fn page_layout(width: u32, height: u32, bleed: u32, dpi: f64, stroke_color: &str) -> PageLayout {
    let pt = 72.0 / dpi;
    let marks = bleed > 0;
    let slug = if marks { SLUG } else { 0.0 };
    let (iw, ih, b) = (width as f64 * pt, height as f64 * pt, bleed as f64 * pt);
    let (pw, ph) = (iw + 2.0 * slug, ih + 2.0 * slug);
    let bx = |x0: f64, y0: f64, x1: f64, y1: f64| format!("[{} {} {} {}]", n(x0), n(y0), n(x1), n(y1));
    let (tx0, ty0, tx1, ty1) = (slug + b, slug + b, slug + iw - b, slug + ih - b);
    let mut content = format!("q {} 0 0 {} {} {} cm /Im0 Do Q\n", n(iw), n(ih), n(slug), n(slug));
    if marks {
        let (lo, hx, hy) = (slug - GAP, slug + iw + GAP, slug + ih + GAP);
        let mut l = Vec::new();
        for y in [ty0, ty1] {
            l.push(format!("{} {} m {} {} l", n(lo - MARK), n(y), n(lo), n(y)));
            l.push(format!("{} {} m {} {} l", n(hx), n(y), n(hx + MARK), n(y)));
        }
        for x in [tx0, tx1] {
            l.push(format!("{} {} m {} {} l", n(x), n(lo - MARK), n(x), n(lo)));
            l.push(format!("{} {} m {} {} l", n(x), n(hy), n(x), n(hy + MARK)));
        }
        content += &format!("q 0.25 w {stroke_color}\n{}\nS Q\n", l.join("\n"));
    }
    PageLayout {
        media_box: bx(0.0, 0.0, pw, ph),
        bleed_box: bx(slug, slug, slug + iw, slug + ih),
        trim_box: bx(tx0, ty0, tx1, ty1),
        content,
    }
}

pub struct RgbPdfInput<'a> {
    pub jpeg: &'a [u8],
    pub width: u32,
    pub height: u32,
    /// Bleed per side, px.
    pub bleed: u32,
    pub dpi: f64,
    pub title: &'a str,
}

/// PDF 1.4 with one page: the RGB JPEG image, TrimBox/BleedBox, and RGB crop marks when there is a bleed.
pub fn rgb_pdf(i: &RgbPdfInput) -> Vec<u8> {
    let layout = page_layout(i.width, i.height, i.bleed, i.dpi, "0 0 0 RG");
    let mut out: Vec<u8> = Vec::new();
    let mut offsets = vec![0usize; 7];
    out.extend_from_slice(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n");
    let mut obj = |out: &mut Vec<u8>, id: usize, head: String, stream: Option<&[u8]>| {
        offsets[id] = out.len();
        out.extend_from_slice(format!("{id} 0 obj\n{head}\n").as_bytes());
        if let Some(s) = stream {
            out.extend_from_slice(b"stream\n");
            out.extend_from_slice(s);
            // Same bytes as src/model/pdf.ts (U0b, 2026-12-15): no extra line break when the stream already
            // ends with one (the page's drawing instructions); the JPEG gets one, as there.
            out.extend_from_slice(if s.last() == Some(&b'\n') { b"endstream\n" } else { b"\nendstream\n" });
        }
        out.extend_from_slice(b"endobj\n");
    };
    obj(&mut out, 1, "<< /Type /Catalog /Pages 2 0 R >>".into(), None);
    obj(&mut out, 2, "<< /Type /Pages /Kids [3 0 R] /Count 1 >>".into(), None);
    obj(
        &mut out,
        3,
        format!(
            "<< /Type /Page /Parent 2 0 R /MediaBox {} /BleedBox {} /TrimBox {} /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>",
            layout.media_box, layout.bleed_box, layout.trim_box
        ),
        None,
    );
    obj(
        &mut out,
        4,
        format!(
            "<< /Type /XObject /Subtype /Image /Width {} /Height {} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length {} >>",
            i.width, i.height, i.jpeg.len()
        ),
        Some(i.jpeg),
    );
    obj(&mut out, 5, format!("<< /Length {} >>", layout.content.len()), Some(layout.content.as_bytes()));
    obj(&mut out, 6, format!("<< /Title {} /Creator (Flyer Engine) >>", pdf_str(i.title)), None);
    let xref = out.len();
    let mut x = String::from("xref\n0 7\n0000000000 65535 f \n");
    for o in &offsets[1..] {
        x += &format!("{o:010} 00000 n \n");
    }
    x += &format!("trailer\n<< /Size 7 /Root 1 0 R /Info 6 0 R >>\nstartxref\n{xref}\n%%EOF\n");
    out.extend_from_slice(x.as_bytes());
    out
}

/// PDF/X-1a:2003 with one page: the CMYK image, OutputIntent, boxes, and crop marks when there is a bleed.
pub fn cmyk_pdf(i: &PdfInput) -> Vec<u8> {
    let layout = page_layout(i.width, i.height, i.bleed, i.dpi, "0 0 0 1 K");
    let image = deflate(i.cmyk);
    let icc = deflate(i.icc);
    let mut out: Vec<u8> = Vec::new();
    let mut offsets = vec![0usize; 9];
    out.extend_from_slice(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n");
    let mut obj = |out: &mut Vec<u8>, id: usize, head: String, stream: Option<&[u8]>| {
        offsets[id] = out.len();
        out.extend_from_slice(format!("{id} 0 obj\n{head}\n").as_bytes());
        if let Some(s) = stream {
            out.extend_from_slice(b"stream\n");
            out.extend_from_slice(s);
            out.extend_from_slice(b"\nendstream\n");
        }
        out.extend_from_slice(b"endobj\n");
    };
    obj(&mut out, 1, "<< /Type /Catalog /Pages 2 0 R /OutputIntents [7 0 R] >>".into(), None);
    obj(&mut out, 2, "<< /Type /Pages /Kids [3 0 R] /Count 1 >>".into(), None);
    obj(
        &mut out,
        3,
        format!(
            "<< /Type /Page /Parent 2 0 R /MediaBox {} /BleedBox {} /TrimBox {} /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>",
            layout.media_box, layout.bleed_box, layout.trim_box
        ),
        None,
    );
    obj(
        &mut out,
        4,
        format!("<< /Type /XObject /Subtype /Image /Width {} /Height {} /ColorSpace /DeviceCMYK /BitsPerComponent 8 /Filter /FlateDecode /Length {} >>", i.width, i.height, image.len()),
        Some(&image),
    );
    obj(&mut out, 5, format!("<< /Length {} >>", layout.content.len()), Some(layout.content.as_bytes()));
    obj(&mut out, 6, format!("<< /N 4 /Filter /FlateDecode /Length {} >>", icc.len()), Some(&icc));
    obj(
        &mut out,
        7,
        format!(
            "<< /Type /OutputIntent /S /GTS_PDFX /OutputConditionIdentifier {} /RegistryName (http://www.color.org) /Info {} /DestOutputProfile 6 0 R >>",
            pdf_str(i.profile_name),
            pdf_str(i.profile_name)
        ),
        None,
    );
    obj(
        &mut out,
        8,
        format!(
            "<< /Title {} /Creator (Flyer Engine) /Producer (Flyer Engine) /CreationDate ({}) /ModDate ({}) /Trapped /False /GTS_PDFXVersion (PDF/X-1a:2003) /GTS_PDFXConformance (PDF/X-1a:2003) >>",
            pdf_str(i.title),
            i.date,
            i.date
        ),
        None,
    );
    let xref = out.len();
    let mut x = String::from("xref\n0 9\n0000000000 65535 f \n");
    for o in &offsets[1..] {
        x += &format!("{o:010} 00000 n \n");
    }
    // Document ID: a hash of the content (X-1a requires an ID).
    let id = {
        use std::hash::{Hash, Hasher};
        let mut h = std::collections::hash_map::DefaultHasher::new();
        i.cmyk.len().hash(&mut h);
        i.title.hash(&mut h);
        i.date.hash(&mut h);
        image.iter().step_by(997).for_each(|b| b.hash(&mut h));
        format!("{:016x}{:016x}", h.finish(), h.finish().rotate_left(17))
    };
    x += &format!("trailer\n<< /Size 9 /Root 1 0 R /Info 8 0 R /ID [<{id}> <{id}>] >>\nstartxref\n{xref}\n%%EOF\n");
    out.extend_from_slice(x.as_bytes());
    out
}

// --- Profile choice (desktop) -----------------------------------------------------------------------

fn custom_profile_path(app: &AppHandle) -> Option<PathBuf> {
    Some(app.path().app_config_dir().ok()?.join("print-profile.icc"))
}

fn windows_swop() -> Option<PathBuf> {
    #[cfg(windows)]
    {
        let windir = std::env::var("WINDIR").unwrap_or_else(|_| r"C:\Windows".into());
        let p = PathBuf::from(windir).join(r"System32\spool\drivers\color\RSWOP.icm");
        return p.is_file().then_some(p);
    }
    #[cfg(not(windows))]
    {
        None
    }
}

/// The profile in use: the user's, else Windows' SWOP. None when neither exists.
/// Bundled CC0 1.0 (Public Domain) US Web Coated (SWOP) / CGATS TR 001 compatible CMYK ICC v2 profile
/// from saucecontrol/Compact-ICC-Profiles, used when no custom print profile or Windows RSWOP.icm exists.
const BUNDLED_CMYK_ICC: &[u8] = include_bytes!("../profiles/CGATS001Compat-v2-micro.icc");

pub fn bundled_profile() -> Option<PrintProfile> {
    let name = check_profile(BUNDLED_CMYK_ICC).ok()?;
    Some(PrintProfile { icc: BUNDLED_CMYK_ICC.to_vec(), name })
}

pub fn current_profile(app: &AppHandle) -> Option<PrintProfile> {
    if let Some(path) = custom_profile_path(app).filter(|p| p.is_file()).or_else(windows_swop) {
        if let Ok(icc) = std::fs::read(&path) {
            if let Ok(name) = check_profile(&icc) {
                return Some(PrintProfile { icc, name });
            }
        }
    }
    bundled_profile()
}

/// Name of the print profile in use (for the export menu), or None.
#[tauri::command]
pub fn print_profile_name(app: AppHandle) -> Option<String> {
    current_profile(&app).map(|p| p.name)
}

/// "Print profile…": pick the shop's .icc/.icm; it is checked and copied into the app's config folder.
/// Returns its name, or None if cancelled.
#[tauri::command]
pub async fn choose_print_profile(app: AppHandle) -> Result<Option<String>, String> {
    let Some(file) = app.dialog().file().set_title("Your print shop's CMYK profile (.icc)").add_filter("ICC colour profile", &["icc", "icm"]).blocking_pick_file() else {
        return Ok(None);
    };
    let path = file.into_path().map_err(|e| e.to_string())?;
    let icc = std::fs::read(&path).map_err(|e| e.to_string())?;
    let name = check_profile(&icc)?;
    let dest = custom_profile_path(&app).ok_or("no config folder")?;
    std::fs::create_dir_all(dest.parent().unwrap()).map_err(|e| e.to_string())?;
    std::fs::write(&dest, &icc).map_err(|e| e.to_string())?;
    Ok(Some(name))
}

#[derive(serde::Serialize)]
pub struct CmykExport {
    pub file: String,
    pub profile: String,
    /// Total area coverage (99.5th percentile), %.
    pub tac: u32,
}

/// PNG (raw body) → CMYK PDF/X-1a through the save dialog. Headers: x-file-name, x-bleed (px), x-dpi.
/// Tests set FLYER_E2E_SAVE_DIR (app environment) to skip the dialog.
#[tauri::command]
pub async fn export_cmyk_pdf(app: AppHandle, request: tauri::ipc::Request<'_>) -> Result<Option<CmykExport>, String> {
    let png_bytes = crate::files::raw_body(&request)?;
    let header = |k: &str| request.headers().get(k).and_then(|v| v.to_str().ok()).map(str::to_string);
    let name = crate::files::header_name(&request)?;
    let bleed: u32 = header("x-bleed").and_then(|v| v.parse().ok()).unwrap_or(0);
    let dpi: f64 = header("x-dpi").and_then(|v| v.parse().ok()).unwrap_or(300.0);
    let profile = current_profile(&app).ok_or("No CMYK print profile: choose your print shop's profile (Print profile…).")?;
    let (rgba, w, h) = decode_png(png_bytes)?;
    let (cmyk, tac) = to_cmyk(&rgba, &profile.icc)?;
    let date = pdf_date();
    let title = name.trim_end_matches(".pdf");
    let pdf = cmyk_pdf(&PdfInput { cmyk: &cmyk, width: w, height: h, bleed, dpi, icc: &profile.icc, profile_name: &profile.name, title, date: &date });
    let path = if let Ok(dir) = std::env::var("FLYER_E2E_SAVE_DIR") {
        PathBuf::from(dir).join(&name)
    } else {
        let Some(p) = app.dialog().file().add_filter("PDF for print (CMYK)", &["pdf"]).set_file_name(&name).blocking_save_file() else {
            return Ok(None);
        };
        p.into_path().map_err(|e| e.to_string())?
    };
    std::fs::write(&path, pdf).map_err(|e| e.to_string())?;
    Ok(Some(CmykExport { file: path.file_name().map(|f| f.to_string_lossy().into_owned()).unwrap_or(name), profile: profile.name, tac }))
}

/// JPEG (raw body) → RGB PDF 1.4 through the save dialog.
/// Headers: x-file-name, x-width, x-height, x-bleed (px), x-dpi, x-title.
#[tauri::command]
pub async fn export_rgb_pdf(app: AppHandle, request: tauri::ipc::Request<'_>) -> Result<Option<String>, String> {
    let jpeg = crate::files::raw_body(&request)?;
    let header = |k: &str| request.headers().get(k).and_then(|v| v.to_str().ok()).map(str::to_string);
    let name = crate::files::header_name(&request)?;
    let width: u32 = header("x-width").and_then(|v| v.parse().ok()).ok_or("missing x-width")?;
    let height: u32 = header("x-height").and_then(|v| v.parse().ok()).ok_or("missing x-height")?;
    let bleed: u32 = header("x-bleed").and_then(|v| v.parse().ok()).unwrap_or(0);
    let dpi: f64 = header("x-dpi").and_then(|v| v.parse().ok()).unwrap_or(300.0);
    let title = header("x-title").unwrap_or_else(|| name.trim_end_matches(".pdf").to_string());
    let pdf = rgb_pdf(&RgbPdfInput { jpeg, width, height, bleed, dpi, title: &title });
    let path = if let Ok(dir) = std::env::var("FLYER_E2E_SAVE_DIR") {
        PathBuf::from(dir).join(&name)
    } else {
        let Some(p) = app.dialog().file().add_filter("PDF for print (RGB)", &["pdf"]).set_file_name(&name).blocking_save_file() else {
            return Ok(None);
        };
        p.into_path().map_err(|e| e.to_string())?
    };
    std::fs::write(&path, pdf).map_err(|e| e.to_string())?;
    Ok(Some(path.file_name().map(|f| f.to_string_lossy().into_owned()).unwrap_or(name)))
}

fn decode_png(bytes: &[u8]) -> Result<(Vec<u8>, u32, u32), String> {
    let mut d = png::Decoder::new(std::io::Cursor::new(bytes));
    d.set_transformations(png::Transformations::EXPAND | png::Transformations::STRIP_16 | png::Transformations::ALPHA);
    let mut r = d.read_info().map_err(|e| e.to_string())?;
    let mut buf = vec![0; r.output_buffer_size().ok_or("PNG too large")?];
    let info = r.next_frame(&mut buf).map_err(|e| e.to_string())?;
    buf.truncate(info.buffer_size());
    let rgba = match info.color_type {
        png::ColorType::Rgba => buf,
        png::ColorType::GrayscaleAlpha => buf.chunks_exact(2).flat_map(|p| [p[0], p[0], p[0], p[1]]).collect(),
        other => return Err(format!("unexpected PNG colour type {other:?}")),
    };
    Ok((rgba, info.width, info.height))
}

fn pdf_date() -> String {
    let secs = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
    // Civil date from Unix time (UTC), Howard Hinnant's algorithm.
    let days = (secs / 86400) as i64;
    let rem = secs % 86400;
    let z = days + 719468;
    let era = z.div_euclid(146097);
    let doe = z - era * 146097;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = yoe + era * 400 + if m <= 2 { 1 } else { 0 };
    format!("D:{y:04}{m:02}{d:02}{:02}{:02}{:02}Z", rem / 3600, rem % 3600 / 60, rem % 60)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn swop() -> Vec<u8> {
        windows_swop().and_then(|p| std::fs::read(p).ok()).unwrap_or_else(|| BUNDLED_CMYK_ICC.to_vec())
    }

    #[test]
    fn bundled_profile_is_valid_cmyk() {
        let p = bundled_profile().expect("bundled CMYK profile must parse");
        assert!(!p.name.is_empty());
        assert_eq!(p.icc.len(), BUNDLED_CMYK_ICC.len());
    }

    #[test]
    fn converts_through_the_profile() {
        let icc = swop();
        assert!(check_profile(&icc).is_ok());
        // white, black, red, a mid grey
        let rgba = [255, 255, 255, 255, 0, 0, 0, 255, 255, 0, 0, 255, 128, 128, 128, 255];
        let (c, _) = to_cmyk(&rgba, &icc).unwrap();
        assert!(c[0..4].iter().all(|&v| v < 3), "white = no ink: {:?}", &c[0..4]);
        assert!(c[7] > 200, "black has lots of K: {:?}", &c[4..8]);
        assert!(c[4..8].iter().map(|&v| v as u32).sum::<u32>() * 100 / 255 <= 320, "black within SWOP's ink limit");
        assert!(c[9] > 200 && c[10] > 200 && c[8] < 40, "red = M + Y: {:?}", &c[8..12]);
        // Transparent pixels count as white paper.
        let (t, _) = to_cmyk(&[0, 0, 0, 0], &icc).unwrap();
        assert!(t.iter().all(|&v| v < 3));
    }

    #[test]
    fn rejects_rgb_profiles() {
        let srgb = Profile::new_srgb().icc().expect("built-in sRGB ICC bytes");
        assert!(check_profile(&srgb).is_err());
        assert!(check_profile(b"not a profile").is_err());
    }

    #[test]
    fn pdf_x1a_structure() {
        let icc = swop();
        let cmyk = vec![0u8; 4 * 1819 * 2551];
        let pdf = cmyk_pdf(&PdfInput { cmyk: &cmyk, width: 1819, height: 2551, bleed: 35, dpi: 300.0, icc: &icc, profile_name: "U.S. Web Coated (SWOP) v2", title: "BRAILLE (a5)", date: "D:20261122120000Z" });
        // One char per byte (binary streams become "?"), so string offsets are byte offsets.
        let s: String = pdf.iter().map(|&b| if b.is_ascii() { b as char } else { '?' }).collect();
        assert!(s.starts_with("%PDF-1.4"));
        for key in ["/OutputIntents [7 0 R]", "/S /GTS_PDFX", "/DestOutputProfile 6 0 R", "/GTS_PDFXVersion (PDF/X-1a:2003)", "/ColorSpace /DeviceCMYK", "/TrimBox", "/BleedBox", "/Trapped /False", "/ID [<", "0 0 0 1 K", "/Title (BRAILLE \\(a5\\))"] {
            assert!(s.contains(key), "missing {key}");
        }
        assert!(!s.contains("DeviceRGB"));
        // Every xref offset points at its object.
        let start: usize = s[s.rfind("startxref\n").unwrap() + 10..].lines().next().unwrap().parse().unwrap();
        assert!(s[start..].starts_with("xref"));
        for (k, line) in s[start..].lines().skip(3).take(8).enumerate() {
            let off: usize = line[..10].parse().unwrap();
            assert!(s[off..].starts_with(&format!("{} 0 obj", k + 1)), "object {}", k + 1);
        }
        // A5 trim: 148 × 210 mm.
        let trim = &s[s.find("/TrimBox [").unwrap() + 10..];
        let v: Vec<f64> = trim[..trim.find(']').unwrap()].split(' ').map(|x| x.parse().unwrap()).collect();
        assert_eq!((((v[2] - v[0]) / 72.0 * 25.4).round(), ((v[3] - v[1]) / 72.0 * 25.4).round()), (148.0, 210.0));
    }

    #[test]
    fn rgb_pdf_structure() {
        let fake_jpeg = [0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0xff, 0xd9];
        let pdf = rgb_pdf(&RgbPdfInput { jpeg: &fake_jpeg, width: 1819, height: 2551, bleed: 35, dpi: 300.0, title: "BRAILLE (a5)" });
        let s: String = pdf.iter().map(|&b| if b.is_ascii() { b as char } else { '?' }).collect();
        assert!(s.starts_with("%PDF-1.4"));
        for key in ["/ColorSpace /DeviceRGB", "/Filter /DCTDecode", "/TrimBox", "/BleedBox", "0 0 0 RG", "/Title (BRAILLE \\(a5\\))"] {
            assert!(s.contains(key), "missing {key}");
        }
        let start: usize = s[s.rfind("startxref\n").unwrap() + 10..].lines().next().unwrap().parse().unwrap();
        assert!(s[start..].starts_with("xref"));
        for (k, line) in s[start..].lines().skip(3).take(6).enumerate() {
            let off: usize = line[..10].parse().unwrap();
            assert!(s[off..].starts_with(&format!("{} 0 obj", k + 1)), "object {}", k + 1);
        }
        let trim = &s[s.find("/TrimBox [").unwrap() + 10..];
        let v: Vec<f64> = trim[..trim.find(']').unwrap()].split(' ').map(|x| x.parse().unwrap()).collect();
        assert_eq!((((v[2] - v[0]) / 72.0 * 25.4).round(), ((v[3] - v[1]) / 72.0 * 25.4).round()), (148.0, 210.0));
    }

    #[test]
    fn pdf_dates_are_well_formed() {
        let d = pdf_date();
        assert!(d.starts_with("D:20") && d.ends_with('Z') && d.len() == 17, "{d}");
    }
}
