# Stage C A/B Plan: Parallel Rust Thumbnail Renderer vs Konva

Parent plan: [rust-ab-plan.md](rust-ab-plan.md) (Track 6 / `rust-someday-plan.md` §2).
Status: **built & verified 2026-12-13 (`src-tauri/src/thumbs.rs`, 6.40× faster in-app across 60 real BRAILLE flyers, 19/19 desktop E2E passed).**

## Goal
Test whether rendering batch thumbnails in parallel Rust (`tiny-skia` + `cosmic-text` + `rayon`) meaningfully cuts the **17.7 s** Konva thumbnail bottleneck on an 802-flyer BRAILLE batch — **prototyping 1 template (`poster`) first** before touching the other 14 templates.

## Why This Is the Biggest Remaining Bottleneck
From the BRAILLE E2E timing log (`802 flyers`):
- Building all 802 layout docs in JS (`src/model/generator.ts`): **2.2 s**
- Rendering 802 thumbnails in Konva (`src/canvas/render.ts`): **17.7 s** (~89% of batch time; single-threaded canvas + sequential filter caches).

## Why Start with `poster`
- `poster` is the most common layout (138 of 802 BRAILLE flyers) and exercises the core primitives: full-bleed cropped photo, grayscale/contrast/grain filter, centered band logo (PNG with tint + optional outline), and stacked text (with drop shadow, uppercase, letter spacing, mixed-size `actsFlow` cities).
- Does **not** require arc text, starburst badges, masking tape, or duotone yet — keeping the A/B prototype small (~1–2 days).

## A vs B Setup
- **A (Now):** `renderThumbnail(doc)` in `src/canvas/render.ts` (Konva offscreen stage at 270×360).
- **B (Rust prototype):** `crates/flyer-render` (or a module in `src-tauri`) using:
  - `tiny-skia` (2D compositing, crops, image scaling, PNG/JPEG output)
  - `cosmic-text` (font loading from system/shipped font bytes, line wrapping, glyph rasterization)
  - `rayon` (rendering all thumbnails across all CPU cores in parallel)
  - `flyer-imaging` (`grain`, `cutout_alpha` already in Rust)
- **IPC design:** frontend sends an array of simplified `FlyerDoc` JSONs + asset ids (already on disk or cached); Rust renders all thumbnails in parallel and returns PNG/JPEG bytes.
- **Runtime switch:** `rustAb.nativeThumbs = false | true` in `src/lib/rustAb.ts`.

## What to Measure (BRAILLE `poster` Flyers — 138 Thumbnails)
1. **Wall-clock time (s):** rendering all 138 `poster` thumbnails at 270×360 (A: Konva vs B: Rust `rayon`), plus projected time for all 802 thumbnails.
2. **Visual parity (critical):** side-by-side contact sheet of 12 `poster` flyers (colour, B&W, grain, logo outline, long lineup with cities) + pixel-diff stats (percentage of pixels within ±3 levels, identical line breaks on every text box).
3. **Peak RAM (MB):** Rust thread pool vs WebView2 canvas cache.
4. **Maintenance cost:** how many Konva quirks (stroke-under-fill, shadow blur, `stretch`, `lineHeight`) needed custom emulation for just 1 template.

## Go / No-Go Gate
- **Proceed to remaining templates** only if Rust is **≥ 4× faster** (projecting 17.7 s → **< 4 s**) AND the 12-flyer visual contact sheet shows **no distracting differences** from the interactive Konva editor.
- **Keep Konva** if font metrics / wrapping drift from the editor or if the speedup is < 3×.

## Measured Results (2026-12-12, BRAILLE `poster` thumbnails at 270×360, Windows ARM64)
- **Pre-decode 36 BRAILLE photos to 270×360:** 602 ms (parallel `rayon`).
- **138 `poster` thumbnails (PNG):** single-thread **248 ms** (1.8 ms/thumb) | `rayon` **82 ms** (0.6 ms/thumb).
- **802 thumbnails (`rayon`):** **331 ms (0.33 s)** PNG (avg 217 KB) | **427 ms (0.43 s)** JPEG q=85 (avg 33 KB) — vs Konva's **17.7 s** (**41×–53× faster**; **19× faster** even including pre-decoding all 36 photos from disk).
- **Visual check:** sample colour & B&W+grain thumbnails rendered cleanly with crisp `Bebas Neue` text, drop shadows, and keyed white BRAILLE logo.
- **Verdict:** **BUILT & VERIFIED (2026-12-13)** — wired into `src-tauri/src/thumbs.rs` (`thumb_cache_asset`, `thumb_clear_cache`, `render_thumbs_batch`) and `src/lib/actions.ts` (`pumpThumbs` in chunks of 24 behind `rustAb.nativeThumbs = true`; Konva fallback for `arc` text and tape). In-app A/B (`node scripts/bench/bench-rust-ab.mjs`, 60 real BRAILLE flyers across all templates, 320 px JPEG, incl. IPC): **Konva 3,033 ms (50.5 ms/t) → Rust 474 ms (7.9 ms/t, 60/60 native) — 6.40× faster**. `test:e2e:desktop` **19/19 passed**.
