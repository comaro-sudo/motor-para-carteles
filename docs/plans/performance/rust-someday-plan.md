# Plan: Full Rust Engine & Headless CLI (`crates/flyer-model` + `flyer-cli`)

Status: **expanded plan (2026-12-13), parked until triggered. Started 2026-12-23 as Rust UI U3: `crates/flyer-model` holds phase M1's colour, palette, wrap, presets and `.flyer` read/write, identical to the TypeScript (`rust-ui-port-plan.md` §4g); M2–M5 not started: stopped by the user 2026-12-23 until the batch build becomes a felt wait.** Originally drafted 2026-12-12; updated after Stages B, C, and D shipped native ONNX AI, parallel Rust rendering (`tiny-skia` + `cosmic-text` + `rayon`), full-res PNG export, bundled OFL fonts, and bundled CC0 CMYK ICC profile.

---

## 1. What changed since 2026-12-12 (why this is ~60% smaller now)
Back on 2026-12-12, porting flyers to Rust required building *both* a 2D renderer and the layout engine from scratch. Today, **most of the native stack already exists in `src-tauri/` and `crates/flyer-imaging`**:

| Capability | Status today | Location |
|---|---|---|
| Pixel effects & keying (`grain`, `paper`, `folds`, `cutout_alpha`, `patch_fill`, `key_flat_background`, `key_gradient`) | **Done** | `crates/flyer-imaging` |
| Photo decode, EXIF, downscale, `browser_resize`, full `PhotoAnalysis`, `_mirrors` | **Done** | `src-tauri/src/imaging.rs` |
| Native ONNX AI (`ultraface`, `u2netp`, `ppocr-det`, `migan`) | **Done** | `src-tauri/src/ai.rs` |
| Parallel 2D renderer (320 px JPEG + full-res 1080×1440 PNG) | **Done** (missing `arc` text & `tape`) | `src-tauri/src/thumbs.rs` |
| RGB PDF 1.4 & CMYK PDF/X-1a + bundled CC0 ICC profile | **Done** | `src-tauri/src/print.rs` |
| Bundled 16 OFL fonts + OS font scanner (`.ttf`/`.otf`/`.ttc`) | **Done** | `src-tauri/src/fonts.rs` |
| **Generator, 15+ templates, show/date formatting, face layout** | **TypeScript only (~5,100 LOC)** | `src/model/` |

---

## 2. Why do it? (Triggers)
Today `src/model/` builds 804 BRAILLE flyers in **1.2–1.5 s** in V8, so speed alone is **not** a trigger. The real triggers are:
1. **Headless CLI (`flyer-cli`):** `flyer-cli generate ./show-folder --out ./flyers --pdf-cmyk` — a single native executable with zero browser, zero Node, zero WebView2, usable in scripts, CI, or a server.
2. **Non-webview native UI** (e.g., native Android/iOS or Rust desktop UI without a WebView).
3. **Single source of truth via WASM:** if `crates/flyer-model` compiles to both native Rust (`flyer-cli` / `src-tauri`) *and* `flyer_model.wasm` (for the web/editor UI), TypeScript `src/model/` can eventually be retired so templates are never maintained twice.

> **Cheaper alternative (if you only want a CLI, not a full Rust port):** a thin Node script that runs the existing TypeScript `src/model/` directly (using `canvas`/`skia-canvas` or `fontkit` for `measureText`) and shells out to a small Rust `flyer-render` binary (extracted from `thumbs.rs` + `print.rs`) for parallel PNG/PDF rendering. Takes ~2–3 days instead of 2–3 weeks, with zero template duplication.

---

## 3. Target Cargo Workspace Architecture

```
crates/
├── flyer-imaging/   (exists)  Zero-dep pixel kernels + browser_resize (native + WASM)
├── flyer-model/     (new)     Pure layout/generator/templates/types/serde (native + WASM)
├── flyer-render/    (extract) tiny-skia + cosmic-text + rayon + print PDF + fonts (from src-tauri)
└── flyer-cli/       (new)     Headless CLI: folder → analyze → ONNX → generate → PNG/PDF/.flyer
src-tauri/           (thin)    Tauri IPC shell calling flyer-render + ai + files
```

---

## 4. Exact Module Mapping (`src/model/` → `crates/flyer-model`, ~5,100 LOC)

### Phase M1 — Core types, PRNG, colour, wrap & `.flyer` schema (~950 LOC, ~2 days)
| TypeScript source | LOC | Rust module | Notes |
|---|---:|---|---|
| `types.ts` | 463 | `types.rs` | Serde `#[serde(rename_all = "camelCase")]`; exact `.flyer` v4 JSON round-trip |
| `presets.ts` | 46 | `presets.rs` | 7 artboard presets (3:4, 9:16, A5, 11×17, etc.) |
| `color.ts` | 74 | `color.rs` | Hex/RGB/HSL, contrast, shade, `textOn` (`js_round` parity) |
| `palette.ts` | 55 | `palette.rs` | `rankBuckets`, tied top-2 colours |
| `wrap.ts` | 37 | `wrap.rs` | Greedy word wrapping (`wrapCount`) |
| `doc.ts` | 248 | `doc.rs` | `newDoc`, `makeAsset`, `parseProject`, `serializeProject`, v1–v4 migrations |

### Phase M2 — Show copy, dates, set times, font pairs & event info (~1,080 LOC, ~2–3 days)
| TypeScript source | LOC | Rust module | Notes |
|---|---:|---|---|
| `showLayout.ts` | 262 | `show_layout.rs` | `es-MX` / `en-US` copy, `formatShowDate` (all 5 date presets + ordinals), `venueText`, `priceText`, `applyShowToDoc` |
| `eventInfo.ts` | 257 | `event_info.rs` | Plain-text folder parser (`event info.txt` → `ShowInfo`) |
| `setTimes.ts` | 385 | `set_times.rs` | Schedule parser (glued table cells, crew rows, `runningOrderRows`, WhatsApp text) |
| `fontPairs.ts` | 82 | `font_pairs.rs` | 7 font pairings + bundled 16 OFL family resolution |
| `qr.ts` | 40 | `qr.rs` | QR SVG generator (`qrcode` crate) |
| `label.ts` / `tape.ts` | 127 | `deco.rs` | Starburst/pill/box label geometry + tape strips |

### Phase M3 — Geometry, faces, subjects, mirrors & photo metrics (~800 LOC, ~2 days)
| TypeScript source | LOC | Rust module | Notes |
|---|---:|---|---|
| `faceLayout.ts` | 257 | `face_layout.rs` | `facesOfPhoto`, `faceRectFor` (hair-margin rule), `faceOverlaps`, `coveredFaceArea`, `blockOverlaps` |
| `photoMetrics.ts` | 143 | `photo_metrics.rs` | `regionLuma`, `treatedLuma`, `leveledLuma`, `textColorForLuma`, `photoResolution` |
| `mirror.ts` | 123 | `mirror.rs` | `mirrorUseful`, `mirroredFaces`, `memberFaces`, `cropCutsFaces` |
| `subject.ts` | 83 | `subject.rs` | `subjectCovered`, `clutterOf`, `bodiesUnderFaces` |
| `gallery.ts` | 203 | `gallery.rs` | Best-first ranking, twin grouping, filtering |

### Phase M4 — Shared template helpers & core 5 templates (~1,650 LOC, ~4–5 days)
| TypeScript source | LOC | Rust module | Notes |
|---|---:|---|---|
| `templates/common.ts` | 593 | `templates/common.rs` | `writer`, `fit`, `photoBox`, `logoHeadline`, `logoStrip`, `actLines`, `actsFlow`, `behindSlices`, `logoOutlineFor` |
| `templates/poster.ts` | 489 | `templates/poster.rs` | Photo poster + `CANDIDATES` search + `tryTopLine` (all rules in `docs/design-rules.md`) |
| `templates/house.ts` | 172 | `templates/house.rs` | House frame + dark twin |
| `templates/editorial.ts` | 143 | `templates/editorial.rs` | Minimal editorial + dark twin |
| `templates/lineup.ts` | 108 | `templates/lineup.rs` | Lineup strip |
| `templates/night.ts` | 147 | `templates/night.rs` | Themed night |

### Phase M5 — Extra templates, schedule templates & generator (~1,570 LOC, ~3–4 days)
| TypeScript source | LOC | Rust module | Notes |
|---|---:|---|---|
| `templates/extra.ts` | 545 | `templates/extra.rs` | `admat`, `grid`, `collage`, `promo`, `centerpiece`, `cutout`, `logowall` |
| `templates/settimes.ts` | 158 | `templates/settimes.rs` | Fan `HORARIOS` (`photo` / `plain` / `split`) |
| `templates/runsheet.ts` | 253 | `templates/runsheet.rs` | Band `ITINERARIO` (`black` / `color`) |
| `generator.ts` | 620 | `generator.rs` | `mulberry32` seeded PRNG, `planRecipes`, `firstBatch`, `buildFlyer`, `autoVariations`, `deriveRecipe`, `cutsFaces` |

### Phase M6 — Renderer completion & `flyer-cli` (~2–3 days)
- Extract `thumbs.rs` + `print.rs` + `fonts.rs` into `crates/flyer-render`.
- Add the last 2 missing Konva elements to `flyer-render`: **`arc` text** (glyph placement along circular arc) and **`tape`** (semi-transparent jagged masking-tape strips).
- Build `crates/flyer-cli`:
  - `flyer-cli generate <folder> --out <dir> [--seed N] [--9x16] [--pdf] [--cmyk] [--save-project show.flyer]`
  - `flyer-cli render <project.flyer> --out <dir> [--starred-only]`
  - `flyer-cli schedule <project.flyer> --out <dir>` (`HORARIOS` + `ITINERARIO`)

---

## 5. The Hard Part: Text Measurement Parity (`Measure` trait)
Templates call `ctx.measure(text, family, weight, italic)` to compute widths in `em` units. If Rust's width differs by even 3–5%, a line wraps differently or a font shrinks one step earlier.

### Two-step verification strategy
1. **Step 1 — Recorded width table (exact algorithmic parity):**
   - A Vitest script exports `tests/fixtures/generator-parity.json` containing the BRAILLE `ShowInfo`, `Asset` analyses, seed, a lookup table of every `(text, family, weight, italic) -> width_em` measured by the browser, and the resulting 804 `FlyerDoc` JSONs.
   - `crates/flyer-model` takes a `trait Measure` parameter. Feeding the recorded table into `flyer-model` must reproduce all **804 recipes, element positions, font sizes, and colours** identically (f64 arithmetic + identical `mulberry32` PRNG + `js_round`).
2. **Step 2 — Real `cosmic-text` measurement (standalone CLI parity):**
   - Implement `CosmicMeasure` using `cosmic-text` (the exact same font shaping engine already in `thumbs.rs`).
   - Compare `CosmicMeasure` against browser `measureText` across all 16 bundled OFL fonts (Latin + Spanish accents `ÁÉÍÓÚÑ`); verify ≤ 1–2% width delta and **0** overlaps / **0** cut faces across all 804 BRAILLE flyers.

---

## 6. Avoiding Dual Maintenance (Decision Required Before Starting)
If we ever start this port, pick **one** of two end-states up front:
- **Option A — Rust replaces TS (`flyer_model.wasm`):** compile `crates/flyer-model` to WebAssembly for the React/Tauri frontend so there is only **one** copy of every template. Tradeoff: all future template tweaks happen in Rust instead of TypeScript (slower hot-reload than Vite HMR, ~2–3 s WASM rebuild).
- **Option B — Thin Node CLI + Rust renderer (recommended if you only want a CLI):** keep `src/model/` in TypeScript (instant Vite HMR for design tweaks) and only extract `crates/flyer-render` as a standalone CLI binary that renders `.flyer` JSON → PNGs / CMYK PDFs in parallel.

---

## 7. Verification Gates (when un-parked)
1. `cargo test --workspace --release` — 100% fixture parity on BRAILLE (804 flyers) with recorded `Measure` table.
2. `flyer-cli generate reference/test-shows/braille/source --out tmp/cli-out` — completes in < 10 s end-to-end (import + ONNX + layout + parallel PNGs), **0** text overlaps, **0** cut members, visually verified against Konva output.
3. `.flyer` saved by `flyer-cli` opens cleanly in the desktop Tauri app with zero migration errors.
