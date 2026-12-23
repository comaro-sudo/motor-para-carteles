//! Rust UI stage U4 prototype (docs/plans/performance/rust-ui-port-plan.md): the app's gallery screen drawn natively
//! with egui (wgpu, OpenGL by default), no webview. It shows the same thumbnail JPEGs the app makes, in the same
//! grid (cards at least 210 px wide, 16 px gaps), so start-up, memory and scrolling can be compared with the app.
//!
//!   flyer-gallery-native [--thumbs <dir>] [--bench <out.json>] [--idle-secs 30] [--scroll-secs 5]
//!
//! With `--bench`: once every thumbnail is on screen it writes `<out.json>.loaded`, waits `--idle-secs` (the harness
//! reads memory then), scrolls the grid 20 px a frame for `--scroll-secs`, writes the timings to `<out.json>`, exits.

use eframe::egui;
use rayon::prelude::*;
use std::path::PathBuf;
use std::sync::{mpsc, Arc};
use std::time::{Instant, SystemTime, UNIX_EPOCH};

const MIN_CARD: f32 = 210.0;
const GAP: f32 = 16.0;
const CAPTION: f32 = 22.0;

fn epoch_ms() -> f64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs_f64() * 1000.0).unwrap_or(0.0)
}

struct Args {
    thumbs: Option<PathBuf>,
    bench: Option<PathBuf>,
    idle_secs: f64,
    scroll_secs: f64,
}

fn args() -> Args {
    let mut a = Args { thumbs: None, bench: None, idle_secs: 30.0, scroll_secs: 5.0 };
    let mut it = std::env::args().skip(1);
    while let Some(k) = it.next() {
        let v = it.next();
        match (k.as_str(), v) {
            ("--thumbs", Some(v)) => a.thumbs = Some(v.into()),
            ("--bench", Some(v)) => a.bench = Some(v.into()),
            ("--idle-secs", Some(v)) => a.idle_secs = v.parse().unwrap_or(30.0),
            ("--scroll-secs", Some(v)) => a.scroll_secs = v.parse().unwrap_or(5.0),
            _ => {}
        }
    }
    a
}

struct Thumb {
    name: String,
    /// The JPEG as saved (14 MB for all 343): decoded only while near the screen, like the browser does.
    bytes: Arc<Vec<u8>>,
    aspect: f32,
    tex: Option<egui::TextureHandle>,
    pending: bool,
}

enum Phase {
    Loading,
    Idle(Instant),
    Scrolling(Instant),
    Done,
}

struct Gallery {
    args: Args,
    meta_rx: Option<mpsc::Receiver<Vec<Thumb>>>,
    dec_tx: mpsc::Sender<(usize, Arc<Vec<u8>>)>,
    done_rx: mpsc::Receiver<(usize, egui::ColorImage)>,
    thumbs: Vec<Thumb>,
    expected: usize,
    first_frame_ms: Option<f64>,
    loaded_ms: Option<f64>,
    screen_ready: bool,
    phase: Phase,
    offset: f32,
    last_frame: Option<Instant>,
    frame_ms: Vec<f64>,
    blank_cards: usize,
    content_h: f32,
}

impl Gallery {
    fn new(args: Args, ctx: egui::Context) -> Self {
        let mut files: Vec<PathBuf> = args
            .thumbs
            .as_ref()
            .and_then(|d| std::fs::read_dir(d).ok())
            .map(|rd| rd.filter_map(|e| e.ok().map(|e| e.path())).filter(|p| matches!(p.extension().and_then(|e| e.to_str()), Some("jpg" | "jpeg" | "png"))).collect())
            .unwrap_or_default();
        files.sort();
        let expected = files.len();
        // Read the files and their sizes off the UI thread.
        let (meta_tx, meta_rx) = mpsc::channel();
        std::thread::spawn(move || {
            let list: Vec<Thumb> = files
                .par_iter()
                .filter_map(|p| {
                    let bytes = std::fs::read(p).ok()?;
                    let (w, h) = image::ImageReader::new(std::io::Cursor::new(&bytes)).with_guessed_format().ok()?.into_dimensions().ok()?;
                    let name = p.file_stem().and_then(|s| s.to_str()).unwrap_or("").to_string();
                    Some(Thumb { name, bytes: Arc::new(bytes), aspect: h as f32 / w.max(1) as f32, tex: None, pending: false })
                })
                .collect();
            let _ = meta_tx.send(list);
        });
        // Decoding pool: requests in, decoded pixels out (the browser decodes on its own threads too).
        let (dec_tx, dec_rx) = mpsc::channel::<(usize, Arc<Vec<u8>>)>();
        let (done_tx, done_rx) = mpsc::channel();
        std::thread::spawn(move || {
            for (i, bytes) in dec_rx {
                let done_tx = done_tx.clone();
                let ctx = ctx.clone();
                rayon::spawn(move || {
                    if let Ok(img) = image::load_from_memory(&bytes) {
                        let rgba = img.to_rgba8();
                        let size = [rgba.width() as usize, rgba.height() as usize];
                        let _ = done_tx.send((i, egui::ColorImage::from_rgba_unmultiplied(size, rgba.as_raw())));
                        ctx.request_repaint();
                    }
                });
            }
        });
        let phase = if expected == 0 { Phase::Idle(Instant::now()) } else { Phase::Loading };
        Gallery {
            args,
            meta_rx: Some(meta_rx),
            dec_tx,
            done_rx,
            thumbs: Vec::new(),
            expected,
            first_frame_ms: None,
            loaded_ms: None,
            screen_ready: false,
            phase,
            offset: 0.0,
            last_frame: None,
            frame_ms: Vec::new(),
            blank_cards: 0,
            content_h: 0.0,
        }
    }

    fn take_decoded(&mut self, ctx: &egui::Context) {
        if let Some(rx) = &self.meta_rx {
            if let Ok(list) = rx.try_recv() {
                self.thumbs = list;
                self.meta_rx = None;
            }
        }
        while let Ok((i, ci)) = self.done_rx.try_recv() {
            let t = &mut self.thumbs[i];
            t.pending = false;
            t.tex = Some(ctx.load_texture(&t.name, ci, egui::TextureOptions::LINEAR));
        }
    }

    fn write(&self, suffix: &str, body: String) {
        if let Some(out) = &self.args.bench {
            let mut p = out.clone().into_os_string();
            p.push(suffix);
            let _ = std::fs::write(PathBuf::from(p), body);
        }
    }

    fn grid(&mut self, ui: &mut egui::Ui) {
        let mut area = egui::ScrollArea::vertical().auto_shrink([false, false]);
        if matches!(self.phase, Phase::Scrolling(_)) {
            area = area.vertical_scroll_offset(self.offset);
        }
        let scrolling = matches!(self.phase, Phase::Scrolling(_));
        let thumbs = &mut self.thumbs;
        let dec = &self.dec_tx;
        let mut content_h = 0.0;
        let mut blank = 0;
        area.show_viewport(ui, |ui, viewport| {
            let w = ui.available_width();
            let cols = (((w - GAP) / (MIN_CARD + GAP)).floor() as usize).max(1);
            let card_w = (w - GAP * (cols as f32 + 1.0)) / cols as f32;
            // Rows as tall as their tallest card (CSS grid rows, max-content).
            let mut y = GAP;
            let mut rows = Vec::new();
            for chunk in thumbs.chunks(cols) {
                let h = chunk.iter().map(|t| card_w * t.aspect).fold(0.0, f32::max) + CAPTION;
                rows.push((y, h));
                y += h + GAP;
            }
            content_h = y;
            ui.set_min_height(y);
            let origin = ui.min_rect().min;
            let screen = viewport.height().max(1.0);
            let painter = ui.painter();
            for (r, &(ry, rh)) in rows.iter().enumerate() {
                let start = r * cols;
                let end = (start + cols).min(thumbs.len());
                // Decode one screen ahead and behind; free textures more than 3 screens away.
                let near = ry + rh >= viewport.min.y - screen && ry <= viewport.max.y + screen;
                let far = ry + rh < viewport.min.y - 3.0 * screen || ry > viewport.max.y + 3.0 * screen;
                for i in start..end {
                    let t = &mut thumbs[i];
                    if near && t.tex.is_none() && !t.pending {
                        t.pending = true;
                        let _ = dec.send((i, t.bytes.clone()));
                    } else if far {
                        t.tex = None;
                    }
                }
                if ry + rh < viewport.min.y || ry > viewport.max.y {
                    continue; // off screen: not drawn, like the browser
                }
                for i in start..end {
                    let t = &thumbs[i];
                    let x = GAP + (i - start) as f32 * (card_w + GAP);
                    let card = egui::Rect::from_min_size(origin + egui::vec2(x, ry), egui::vec2(card_w, rh));
                    painter.rect_filled(card, 10.0, egui::Color32::from_rgb(28, 28, 34));
                    let img = egui::Rect::from_min_size(card.min, egui::vec2(card_w, card_w * t.aspect));
                    match &t.tex {
                        Some(tex) => { painter.image(tex.id(), img, egui::Rect::from_min_max(egui::pos2(0.0, 0.0), egui::pos2(1.0, 1.0)), egui::Color32::WHITE); }
                        None => {
                            blank += 1;
                            painter.rect_filled(img, 0.0, egui::Color32::from_rgb(40, 40, 48));
                        }
                    }
                    painter.text(card.min + egui::vec2(8.0, card_w * t.aspect + 4.0), egui::Align2::LEFT_TOP, &t.name, egui::FontId::proportional(12.0), egui::Color32::from_gray(170));
                }
            }
        });
        self.content_h = content_h;
        if scrolling {
            self.blank_cards += blank;
        }
        if !self.thumbs.is_empty() && blank == 0 {
            self.screen_ready = true;
        }
    }
}

impl eframe::App for Gallery {
    fn ui(&mut self, ui: &mut egui::Ui, _frame: &mut eframe::Frame) {
        let ctx = ui.ctx().clone();
        if self.first_frame_ms.is_none() {
            self.first_frame_ms = Some(epoch_ms());
        }
        self.take_decoded(&ctx);
        egui::Frame::central_panel(ui.style()).show(ui, |ui| {
            ui.horizontal(|ui| {
                ui.heading("Flyers");
                ui.label(format!("{} flyers", self.thumbs.len().max(self.expected)));
            });
            self.grid(ui);
        });

        let now = Instant::now();
        match self.phase {
            Phase::Loading => {
                if self.screen_ready {
                    self.loaded_ms = Some(epoch_ms());
                    self.write(".loaded", format!("{{\"loadedMs\":{}}}", self.loaded_ms.unwrap()));
                    self.phase = Phase::Idle(now);
                }
                ctx.request_repaint();
            }
            Phase::Idle(since) => {
                if self.args.bench.is_some() {
                    if self.loaded_ms.is_none() {
                        self.loaded_ms = Some(epoch_ms());
                        self.write(".loaded", format!("{{\"loadedMs\":{}}}", self.loaded_ms.unwrap()));
                    }
                    if now.duration_since(since).as_secs_f64() >= self.args.idle_secs {
                        self.phase = Phase::Scrolling(now);
                        self.last_frame = None;
                    }
                    // Idle like the app: wake up only to check the clock, no redraw needed.
                    ctx.request_repaint_after(std::time::Duration::from_millis(250));
                }
            }
            Phase::Scrolling(since) => {
                if let Some(last) = self.last_frame {
                    self.frame_ms.push(now.duration_since(last).as_secs_f64() * 1000.0);
                }
                self.last_frame = Some(now);
                self.offset += 20.0;
                if self.offset > (self.content_h - 600.0).max(0.0) {
                    self.offset = 0.0;
                }
                if now.duration_since(since).as_secs_f64() >= self.args.scroll_secs {
                    let mut v = self.frame_ms.clone();
                    v.sort_by(|a, b| a.partial_cmp(b).unwrap());
                    let q = |p: f64| v.get(((v.len() as f64 - 1.0) * p).round() as usize).copied().unwrap_or(0.0);
                    let body = format!(
                        "{{\"firstFrameMs\":{},\"loadedMs\":{},\"thumbs\":{},\"blankCardsWhileScrolling\":{},\"frames\":{},\"frameMsMedian\":{:.3},\"frameMsP95\":{:.3},\"frameMsMax\":{:.3},\"slowFrames\":{}}}",
                        self.first_frame_ms.unwrap_or(0.0),
                        self.loaded_ms.unwrap_or(0.0),
                        self.thumbs.len(),
                        self.blank_cards,
                        v.len(),
                        q(0.5),
                        q(0.95),
                        v.last().copied().unwrap_or(0.0),
                        v.iter().filter(|&&f| f > 25.0).count()
                    );
                    self.write("", body);
                    self.phase = Phase::Done;
                    ctx.send_viewport_cmd(egui::ViewportCommand::Close);
                }
                ctx.request_repaint();
            }
            Phase::Done => {}
        }
    }
}

fn main() -> eframe::Result {
    // OpenGL unless WGPU_BACKEND says otherwise: on the ARM64 test PC it took 106 MB for an empty window
    // against 315 MB with DirectX 12 and 320 MB with Vulkan (wgpu's own pick), with the same frame times.
    if std::env::var_os("WGPU_BACKEND").is_none() {
        std::env::set_var("WGPU_BACKEND", "gl");
    }
    let a = args();
    let opts = eframe::NativeOptions {
        viewport: egui::ViewportBuilder::default().with_title("Flyer Engine (native gallery prototype)").with_inner_size([1400.0, 900.0]),
        ..Default::default()
    };
    eframe::run_native("flyer-gallery-native", opts, Box::new(move |cc| Ok(Box::new(Gallery::new(a, cc.egui_ctx.clone())))))
}
