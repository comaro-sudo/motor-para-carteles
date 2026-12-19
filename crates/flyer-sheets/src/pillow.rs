//! The few Pillow 12.3 operations the sheets use, pixel for pixel: opening as RGB, `thumbnail` (box reduce, then
//! bicubic), outlined rectangles and text (FreeType, basic layout). The arithmetic follows Pillow's C source
//! (`reference/repos/Pillow/src`), rounding included, so don't simplify it.

use freetype_sys as ft;
use std::{ffi::CStr, fs, io::BufWriter, path::Path, ptr};
use turbojpeg_sys as tj;

pub type Res<T> = Result<T, Box<dyn std::error::Error + Send + Sync>>;
pub type Rgb = [u8; 3];

/// `#rrggbb`
pub const fn hex(v: u32) -> Rgb {
    [(v >> 16) as u8, (v >> 8) as u8, v as u8]
}

#[derive(Clone)]
pub struct Image {
    pub w: i32,
    pub h: i32,
    px: Vec<Rgb>,
}

impl Image {
    pub fn new(w: i32, h: i32, fill: Rgb) -> Image {
        Image { w, h, px: vec![fill; (w * h) as usize] }
    }

    /// `Image.open(…).convert('RGB')`: transparency is dropped, not blended.
    pub fn open(bytes: &[u8]) -> Res<Image> {
        if bytes.starts_with(&[0xff, 0xd8]) { open_jpeg(bytes) } else { open_png(bytes) }
    }

    pub fn read(path: &Path) -> Res<Image> {
        fs::read(path).map_err(Into::into).and_then(|b| Image::open(&b)).map_err(|e| format!("{}: {e}", path.display()).into())
    }

    pub fn save(&self, path: &Path) -> Res<()> {
        let mut e = png::Encoder::new(BufWriter::new(fs::File::create(path)?), self.w as u32, self.h as u32);
        e.set_color(png::ColorType::Rgb);
        e.write_header()?.write_image_data(self.px.as_flattened())?;
        Ok(())
    }

    pub fn paste(&mut self, im: &Image, x: i32, y: i32) {
        for sy in (-y).max(0)..im.h.min(self.h - y) {
            let (a, b) = ((-x).max(0), im.w.min(self.w - x));
            if a < b {
                let to = ((y + sy) * self.w + x + a) as usize;
                let from = (sy * im.w) as usize;
                self.px[to..to + (b - a) as usize].copy_from_slice(&im.px[from + a as usize..from + b as usize]);
            }
        }
    }

    /// `Image.thumbnail((tw, th))` with its defaults (bicubic, `reducing_gap` 2).
    pub fn thumbnail(&mut self, tw: i32, th: i32) {
        if tw >= self.w && th >= self.h {
            return;
        }
        let aspect = self.w as f64 / self.h as f64;
        let (x, y) = (tw as f64, th as f64);
        // Of the two whole numbers around `n`, the one whose shape is nearest; the lower one on a tie.
        let pick = |n: f64, off: &dyn Fn(f64) -> f64| {
            let (lo, hi) = (n.floor(), n.ceil());
            (if off(hi) < off(lo) { hi } else { lo }).max(1.0) as i32
        };
        let (w, h) = if x / y >= aspect {
            (pick(y * aspect, &|n| (aspect - n / y).abs()), th)
        } else {
            (tw, pick(x / aspect, &|n| if n == 0.0 { 0.0 } else { (aspect - x / n).abs() }))
        };
        if (w, h) == (self.w, self.h) {
            return;
        }
        let factor = |from: i32, to: i32| ((from as f64 / to as f64 / 2.0) as i32).max(1);
        let (fx, fy) = (factor(self.w, w), factor(self.h, h));
        let (bw, bh) = (self.w as f64 / fx as f64, self.h as f64 / fy as f64);
        let reduced = if fx > 1 || fy > 1 { Some(self.reduce(fx, fy)) } else { None };
        *self = reduced.as_ref().unwrap_or(self).bicubic(w, h, bw as f32, bh as f32);
    }

    /// `Image.reduce`: each pixel is the average of an fx × fy block (smaller at the right and bottom edges).
    fn reduce(&self, fx: i32, fy: i32) -> Image {
        let mut out = Image::new((self.w - 1) / fx + 1, (self.h - 1) / fy + 1, [0; 3]);
        for y in 0..out.h {
            for x in 0..out.w {
                let (x1, y1) = (((x + 1) * fx).min(self.w), ((y + 1) * fy).min(self.h));
                let n = ((x1 - x * fx) * (y1 - y * fy)) as u32;
                let mul = (((1u32 << 30) as f32 * 4.0) / (256 * n) as f32) as u32;
                let mut s = [n / 2; 3];
                for yy in y * fy..y1 {
                    for p in &self.px[(yy * self.w + x * fx) as usize..(yy * self.w + x1) as usize] {
                        for c in 0..3 {
                            s[c] += p[c] as u32;
                        }
                    }
                }
                out.px[(y * out.w + x) as usize] = s.map(|v| (v.wrapping_mul(mul) >> 24) as u8);
            }
        }
        out
    }

    /// `Image.resize((w, h), BICUBIC, box=(0, 0, bw, bh))`
    fn bicubic(&self, w: i32, h: i32, bw: f32, bh: f32) -> Image {
        let across = |im: &Image| if w == im.w && bw == w as f32 { im.clone() } else { im.pass_x(&weights(im.w, bw, w)) };
        let down = |im: &Image| if h == im.h && bh == h as f32 { im.clone() } else { im.pass_y(&weights(im.h, bh, h)) };
        // The order changes the rounding. Pillow 13 shrinks tall pictures downwards first.
        down(&across(self))
    }

    fn pass_x(&self, ks: &[(usize, Vec<i32>)]) -> Image {
        let mut out = Image::new(ks.len() as i32, self.h, [0; 3]);
        for (row, to) in self.px.chunks_exact(self.w as usize).zip(out.px.chunks_exact_mut(ks.len())) {
            for ((from, k), o) in ks.iter().zip(to) {
                let mut s = [1i32 << (BITS - 1); 3];
                for (p, k) in row[*from..].iter().zip(k) {
                    for c in 0..3 {
                        s[c] += p[c] as i32 * k;
                    }
                }
                *o = s.map(clip8);
            }
        }
        out
    }

    fn pass_y(&self, ks: &[(usize, Vec<i32>)]) -> Image {
        let w = self.w as usize;
        let mut out = Image::new(self.w, ks.len() as i32, [0; 3]);
        let mut sum = vec![[0i32; 3]; w];
        for ((from, k), to) in ks.iter().zip(out.px.chunks_exact_mut(w)) {
            sum.fill([1 << (BITS - 1); 3]);
            for (row, k) in self.px.chunks_exact(w).skip(*from).zip(k) {
                for (s, p) in sum.iter_mut().zip(row) {
                    for c in 0..3 {
                        s[c] += p[c] as i32 * k;
                    }
                }
            }
            for (o, s) in to.iter_mut().zip(&sum) {
                *o = s.map(clip8);
            }
        }
        out
    }

    fn hline(&mut self, x0: i32, y: i32, x1: i32, c: Rgb) {
        if y >= 0 && y < self.h {
            for x in x0.max(0)..=x1.min(self.w - 1) {
                self.px[(y * self.w + x) as usize] = c;
            }
        }
    }

    /// `ImageDraw.rectangle([x0, y0, x1, y1], outline=c, width=width)`
    pub fn rectangle(&mut self, [x0, y0, x1, y1]: [f64; 4], c: Rgb, width: i32) {
        let (x0, y0, x1, y1) = (x0 as i32, y0 as i32, x1 as i32, y1 as i32);
        // From `a` up to, not including, `b`; in a box lower than its lines this runs upwards.
        let (a, b) = (y0 + width, y1 - width + 1);
        let side = if a <= b { a..b } else { b + 1..a + 1 };
        for i in 0..width {
            self.hline(x0, y0 + i, x1, c);
            self.hline(x0, y1 - i, x1, c);
            for y in side.clone() {
                self.hline(x1 - i, y, x1 - i, c);
                self.hline(x0 + i, y, x0 + i, c);
            }
        }
    }

    /// `ImageDraw.text((x, y), text, fill=c, font=font)`
    pub fn text(&mut self, x: f64, y: f64, text: &str, c: Rgb, font: &Font) -> Res<()> {
        let m = font.mask(text, x.fract(), y.fract())?;
        for my in 0..m.h {
            for mx in 0..m.w {
                let (px, py) = (x as i32 + m.x + mx, y as i32 + m.y + my);
                if px >= 0 && py >= 0 && px < self.w && py < self.h {
                    let a = m.a[(my * m.w + mx) as usize] as u32;
                    let p = &mut self.px[(py * self.w + px) as usize];
                    for i in 0..3 {
                        p[i] = div255(p[i] as u32 * (255 - a) + c[i] as u32 * a) as u8;
                    }
                }
            }
        }
        Ok(())
    }
}

const BITS: i32 = 32 - 8 - 2;

fn clip8(v: i32) -> u8 {
    (v >> BITS).clamp(0, 255) as u8
}

fn div255(v: u32) -> u32 {
    let t = v + 128;
    ((t >> 8) + t) >> 8
}

/// For each of `out` pixels: the first source pixel it uses and how much of each one, in fixed point.
fn weights(size: i32, end: f32, out: i32) -> Vec<(usize, Vec<i32>)> {
    let scale = end as f64 / out as f64;
    let wide = scale.max(1.0);
    let (support, inv) = (2.0 * wide, 1.0 / wide);
    let cubic = |x: f64| {
        const A: f64 = -0.5;
        let x = x.abs();
        if x < 1.0 {
            ((A + 2.0) * x - (A + 3.0)) * x * x + 1.0
        } else if x < 2.0 {
            (((x - 5.0) * x + 8.0) * x - 4.0) * A
        } else {
            0.0
        }
    };
    (0..out)
        .map(|i| {
            let center = (i as f64 + 0.5) * scale;
            let from = ((center - support + 0.5) as i32).max(0);
            let to = ((center + support + 0.5) as i32).min(size);
            let k: Vec<f64> = (0..to - from).map(|x| cubic(((x + from) as f64 - center + 0.5) * inv)).collect();
            let sum: f64 = k.iter().sum();
            let fixed = |v: &f64| {
                let v = if sum != 0.0 { v / sum } else { *v } * (1 << BITS) as f64;
                (if v < 0.0 { v - 0.5 } else { v + 0.5 }) as i32
            };
            (from as usize, k.iter().map(fixed).collect())
        })
        .collect()
}

fn open_jpeg(bytes: &[u8]) -> Res<Image> {
    // SAFETY: the handle lives to the end of the block, and the buffer has the size the header gives.
    unsafe {
        let h = tj::tj3Init(tj::TJINIT_TJINIT_DECOMPRESS as _);
        let done = (|| {
            if tj::tj3DecompressHeader(h, bytes.as_ptr(), bytes.len() as _) < 0 {
                return None;
            }
            let get = |p| tj::tj3Get(h, p as _);
            let mut im = Image::new(get(tj::TJPARAM_TJPARAM_JPEGWIDTH), get(tj::TJPARAM_TJPARAM_JPEGHEIGHT), [0; 3]);
            let to = im.px.as_flattened_mut().as_mut_ptr();
            (tj::tj3Decompress8(h, bytes.as_ptr(), bytes.len() as _, to, 0, tj::TJPF_TJPF_RGB as _) == 0).then_some(im)
        })();
        let error = CStr::from_ptr(tj::tj3GetErrorStr(h)).to_string_lossy().into_owned();
        tj::tj3Destroy(h);
        done.ok_or_else(|| error.into())
    }
}

fn open_png(bytes: &[u8]) -> Res<Image> {
    let mut d = png::Decoder::new(std::io::Cursor::new(bytes));
    d.set_transformations(png::Transformations::EXPAND);
    let mut r = d.read_info()?;
    let mut buf = vec![0; r.output_buffer_size().ok_or("picture too big")?];
    let info = r.next_frame(&mut buf)?;
    if info.bit_depth != png::BitDepth::Eight {
        return Err("only 8-bit PNGs".into());
    }
    let n = info.color_type.samples();
    let px = buf[..info.buffer_size()].chunks_exact(n).map(|p| if n < 3 { [p[0]; 3] } else { [p[0], p[1], p[2]] }).collect();
    Ok(Image { w: info.width as i32, h: info.height as i32, px })
}

/// A line of text as coverage, with where it goes relative to the point it was asked for.
struct Mask {
    w: i32,
    h: i32,
    x: i32,
    y: i32,
    a: Vec<u8>,
}

pub struct Font {
    lib: ft::FT_Library,
    face: ft::FT_Face,
    _file: Vec<u8>,
}

impl Drop for Font {
    fn drop(&mut self) {
        // SAFETY: both come from `load` and are freed once.
        unsafe {
            ft::FT_Done_Face(self.face);
            ft::FT_Done_FreeType(self.lib);
        }
    }
}

fn ok(e: ft::FT_Error) -> Res<()> {
    if e == 0 { Ok(()) } else { Err(format!("FreeType error {e}").into()) }
}

/// 26.6 fixed point to the nearest pixel.
fn pixel(v: i64) -> i32 {
    ((v + 32) >> 6) as i32
}

impl Font {
    /// `ImageFont.truetype(name, size)`, from the Windows fonts folder.
    pub fn load(name: &str, size: i32) -> Res<Font> {
        let path = Path::new(&std::env::var_os("WINDIR").unwrap_or_default()).join("fonts").join(name);
        let file = fs::read(&path).map_err(|e| format!("{}: {e}", path.display()))?;
        // SAFETY: the font file's bytes stay in the struct for as long as the face.
        unsafe {
            let mut f = Font { lib: ptr::null_mut(), face: ptr::null_mut(), _file: file };
            ok(ft::FT_Init_FreeType(&mut f.lib))?;
            ok(ft::FT_New_Memory_Face(f.lib, f._file.as_ptr(), f._file.len() as _, 0, &mut f.face))?;
            ok(ft::FT_Set_Char_Size(f.face, 0, (size * 64) as _, 0, 0))?;
            Ok(f)
        }
    }

    /// `font.getmask2`: `fx`, `fy` are the fractions of a pixel to shift by.
    fn mask(&self, text: &str, fx: f64, fy: f64) -> Res<Mask> {
        // SAFETY: FreeType calls on our own face; the glyph slot is read before the next load.
        unsafe {
            let kerning = (*self.face).face_flags as i64 & ft::FT_FACE_FLAG_KERNING as i64 != 0;
            let mut glyphs: Vec<(u32, i64)> = vec![];
            for ch in text.chars() {
                let index = ft::FT_Get_Char_Index(self.face, ch as _);
                ok(ft::FT_Load_Glyph(self.face, index, ft::FT_LOAD_DEFAULT as _))?;
                if let Some(last) = glyphs.last_mut().filter(|l| kerning && l.0 != 0 && index != 0) {
                    let mut d = ft::FT_Vector { x: 0, y: 0 };
                    if ft::FT_Get_Kerning(self.face, last.0, index, ft::FT_KERNING_DEFAULT as _, &mut d) == 0 {
                        last.1 += pixel(d.x as i64) as i64; // Pillow's own mix of units, kept
                    }
                }
                glyphs.push((index, (*(*self.face).glyph).metrics.horiAdvance as i64));
            }
            // The box around all glyphs and the pen's path.
            let (mut pen, mut x0, mut x1, mut y0, mut y1) = (0i64, 0, 0, 0, 0);
            for &(index, advance) in &glyphs {
                let px = pixel(pen);
                pen += advance;
                x1 = x1.max(pixel(pen));
                ok(ft::FT_Load_Glyph(self.face, index, ft::FT_LOAD_DEFAULT as _))?;
                let mut b = ft::FT_BBox { xMin: 0, yMin: 0, xMax: 0, yMax: 0 };
                ft::FT_Outline_Get_CBox(&(*(*self.face).glyph).outline, &mut b);
                x0 = x0.min(px + (b.xMin as i64 >> 6) as i32);
                x1 = x1.max(px + ((b.xMax as i64 + 63) >> 6) as i32);
                y0 = y0.min((b.yMin as i64 >> 6) as i32);
                y1 = y1.max(((b.yMax as i64 + 63) >> 6) as i32);
            }
            let ascender = pixel((*(*self.face).size).metrics.ascender as i64);
            let (w, h) = (x1 - x0 + fx.ceil() as i32, y1 - y0 + fy.ceil() as i32);
            let mut m = Mask { w, h, x: x0, y: ascender - y1, a: vec![0; (w * h) as usize] };
            let render = |index| ok(ft::FT_Load_Glyph(self.face, index, (ft::FT_LOAD_DEFAULT | ft::FT_LOAD_RENDER) as _));
            let (mut pen, mut left, mut top) = (0i64, 0, 0);
            for &(index, advance) in &glyphs {
                render(index)?;
                let g = &*(*self.face).glyph;
                top = top.max(g.bitmap_top);
                left = left.min(g.bitmap_left + pixel(pen));
                pen += advance;
            }
            let mut pen = ((-left as f32 + fx as f32) * 64.0).round() as i64;
            let base = pixel(((-top as f32 - fy as f32) * 64.0).round() as i64);
            for &(index, advance) in &glyphs {
                render(index)?;
                let g = &*(*self.face).glyph;
                let (gx, gy) = (pixel(pen) + g.bitmap_left, -(base + g.bitmap_top));
                for y in (-gy).max(0)..(g.bitmap.rows as i32).min(h - gy) {
                    for x in (-gx).max(0)..(g.bitmap.width as i32).min(w - gx) {
                        let a = *g.bitmap.buffer.offset((y * g.bitmap.pitch as i32 + x) as isize) as u32;
                        let to = &mut m.a[((gy + y) * w + gx + x) as usize];
                        *to = (a + div255(*to as u32 * (255 - a))).min(255) as u8;
                    }
                }
                pen += advance;
            }
            Ok(m)
        }
    }
}

/// Every operation against what Pillow 12.3 drew (`tests/golden/hashes.txt`): a made-up picture, awkward sizes and boxes.
#[cfg(all(test, windows))]
mod tests {
    use super::*;

    fn synth(w: i32, h: i32) -> Image {
        let at = |i: i32| {
            let (x, y) = (i % w, i / w);
            [((x * 7 + y * 3) % 256) as u8, (x * y % 251) as u8, ((x / 5 + y / 7) % 2 * 255) as u8]
        };
        Image { w, h, px: (0..w * h).map(at).collect() }
    }

    #[test]
    fn same_pixels_as_pillow() {
        let mut got = String::new();
        let mut add = |name: &str, im: &Image| {
            let hash = im.px.as_flattened().iter().fold(0xcbf29ce484222325u64, |h, b| (h ^ *b as u64).wrapping_mul(0x100000001b3));
            got += &format!("{name}: {}x{} {hash:016x}\n", im.w, im.h);
        };
        for (w, h, tw, th) in [
            (97, 61, 50, 50), (300, 200, 33, 44), (200, 300, 44, 33), (640, 90, 64, 64), (90, 640, 64, 64), (257, 511, 40, 40),
            (50, 40, 50, 40), (50, 40, 60, 30), (333, 333, 37, 37), (400, 3, 50, 50), (123, 457, 122, 456),
        ] {
            let mut im = synth(w, h);
            im.thumbnail(tw, th);
            add(&format!("{w}x{h} in {tw}x{th}"), &im);
        }
        let mut im = synth(160, 120);
        for (b, w) in [
            ([10.9, 10.2, 60.5, 50.7], 2), ([70.0, 10.0, 74.0, 13.0], 5), ([100.0, 20.0, 100.0, 20.0], 2),
            ([-5.5, 60.0, 30.0, 200.0], 5), ([150.0, 100.0, 400.0, 110.0], 2), ([40.0, 70.0, 90.0, 73.9], 2),
        ] {
            im.rectangle(b, hex(0xff3030), w);
        }
        add("rectangles", &im);
        let chars = |r: std::ops::Range<u8>| r.map(char::from).collect::<String>();
        for size in [14, 15, 17, 22] {
            let mut im = synth(900, 140);
            let font = Font::load("arialbd.ttf", size).unwrap();
            for (x, y, s) in [
                (3.0, 2.0, chars(32..80).as_str()), (3.37, 27.81, &chars(80..127)),
                (5.5, 52.5, "AVATAR To. LT Wa Yo f) ¿Ñáéíóúü¡ 漢 \"jgpqy\""), (-7.25, 80.1, "jcut off"),
                (850.6, 110.4, "0.87 cut off"), (100.0, -6.0, "top"), (300.0, 100.0, ""),
            ] {
                im.text(x, y, s, hex(0xffd400), &font).unwrap();
            }
            add(&format!("text {size}"), &im);
        }
        let golden = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/golden");
        for f in ["progressive.jpg", "444.jpg", "gray.jpg", "rgba.png", "palette.png"] {
            add(f, &Image::read(&golden.join(f)).unwrap());
        }
        let want = fs::read_to_string(golden.join("hashes.txt")).unwrap().replace("\r\n", "\n");
        let wrong: Vec<_> = got.lines().zip(want.lines()).filter(|(a, b)| a != b).collect();
        assert!(wrong.is_empty() && got.len() == want.len(), "{wrong:#?}");
    }
}
