# Plan: Rust ports for "maybe someday later"

Status: **parked 2026-12-12, no code.** Asked by the user: plan these "for MAYBE someday later". Today none of them gains anything the user would notice (measurements in `rust-port-plan.md`). Each section says what would make it worth doing (the trigger), what it would take, and how to keep the output identical.

---

## 1. Flyer layouts and the generator in Rust
**Today:** `src/model/` (generator, 15 templates, layout helpers, show text) is pure TypeScript, unit-tested with Vitest. Building ~900 flyers takes under 2 s; the time goes into rendering thumbnails, not layout.

**Trigger:** a **command-line tool** (`flyer-cli generate ./show-folder --out ./flyers`, for scripting or a server), or an app **without a web view** (a native mobile or desktop UI), or a second engine that has to produce exactly the same flyers.

**What it would take:**
- A `crates/flyer-model` crate: types (`ShowInfo`, `Recipe`, `Style`, `FlyerDoc`, elements) with serde, so `.flyer` files load as is; the generator (`planRecipes`, `pickStyle`, `firstBatch`, twins, dark twins, second colours, face/cut checks); every template; text formatting (`showLayout.ts`, dates in es-MX / en-US).
- **Text measuring** is the hard part: templates size text with `ctx.measure(text, family, weight)`, which today is the browser's canvas `measureText`. A Rust version needs font metrics from the font files (`ttf-parser` with kerning via `rustybuzz`), and every width must match the browser's to the pixel, or lines wrap differently.
- Rendering the flyer to PNG (section 2), unless the CLI only writes `.flyer` files for the app to open.

**Keeping it identical:** the same fixture approach as `crates/flyer-imaging`. A TS test writes `tests/fixtures/generator-parity.json` (show + seed → recipes and element geometry for every template), and the Rust test must reproduce it exactly (f64 maths, `mulberry32` seeded RNG, the same rounding). Text widths come from a recorded table first (measured in the browser), then from real font metrics once they match.

**Cost:** large (2–4 weeks, most of it templates and text metrics) plus keeping two copies in step after every template change. **Alternative that's much cheaper:** a CLI that runs the existing TS through Node (no browser needed for layout; `measure` from a font-metrics library) and renders with section 2's option B.

---

## 2. Rendering flyers to images (Konva → Rust)
**Today:** `src/canvas/render.ts` draws a `FlyerDoc` with Konva on an offscreen canvas, the same code as the interactive editor (`ElementNode`, `attrs.ts`), so the editor and the exported PNG look the same. Effects run as Konva filters (grain, folds, cut-out: WASM since phase 1).

**Trigger:** the same as section 1 (CLI or no web view), or exports that must render where no browser engine exists, or thumbnails becoming the bottleneck again on big batches.

**What it would take:**
- **Option A, Rust 2D:** `tiny-skia` (paths, images, blend modes) + `cosmic-text` or `rustybuzz` for text shaping, letter spacing, stretch, strokes, shadows, labels, arc text; image filters (grayscale, contrast, duotone, levels, tint, saturation, luminance) ported with JS semantics; crops, rotation, masking tape, QR. Every Konva behaviour has to be matched: line wrapping at `width`, `lineHeight`, stroke drawn under the fill (`fillAfterStrokeEnabled`), shadow blur.
- **Option B, Skia directly:** `skia-safe` (the same engine Chromium uses) gets closer to the browser's text and antialiasing, but adds ~10–20 MB and a C++ build on every platform.

**Keeping it identical:** a pixel-diff test over a set of flyers (every template, effects on and off): render in the browser and in Rust, compare with a tolerance (antialiasing and font rasterising will never be bit-identical: aim for "no visible difference", e.g. ≤ 2 levels on 99.9 % of pixels, and identical text line breaks). The editor would keep Konva, so the risk is the **editor and the export drifting apart**: the reason this stays parked.

**Cost:** very large (option A: weeks to match text; option B: days to wire, then the same matching work for text layout). Only together with section 1.

---

## 3. Small pure functions: duplicate fingerprints, colour maths, PDF for the browser version
**Today:** `dHash` / `dHashMask` / `hashDistance` / `duplicates` (model/imaging/clean.ts), colour maths (`model/color.ts`: hex/RGB/HSL, contrast, shade, textOn), `model/pdf.ts` (RGB print PDF in the browser version). Each runs in microseconds to milliseconds.

**Trigger:** only as **part of** section 1 (a Rust generator needs colour maths and duplicates), or if a Rust-only import (no web view at all) needs them. Never for speed.

**What it would take:** small: the fingerprint and colour helpers are ~200 lines; `rgb_to_hsl` / `hsl_to_rgb` / hex already exist in `src-tauri/src/imaging.rs` and should move into `crates/flyer-imaging` and be checked against `color.ts` (same rounding: `Math.round` ties up, f64). The browser PDF writer can't move (the browser version has no Rust); the desktop already writes RGB PDFs in Rust (`print.rs`, phase 4).

**Keeping it identical:** a table test: a few hundred colours / 9 × 8 thumbnails through both, outputs compared exactly.

**Cost:** about a day, and only worth it when section 1 starts.

---

## If one of these ever starts
1. Re-measure first (`BENCH=1 npx vitest run src/model/__tests__/imaging.perf.test.ts`, batch timings in the BRAILLE e2e log): the reason to port must be visible in numbers or in a new kind of app.
2. Fixture-based parity tests before removing any TS (as `crates/flyer-imaging` does).
3. Keep `src/model/` as the reference until the Rust version has matched it for a full BRAILLE run (906+ flyers, same recipes, same geometry).
