# Plan: the full native Rust UI (no webview)

Status: **started 2026-12-23 (user: "start now", after the U4 prototype numbers). Answers in §6: outputs must stay identical, so N1 is an experiment: can a renderer built from the browser's own parts give the same pixels? If not, the native UI stops there. N1 so far (§6): with Skia m159 built from source with Chromium's settings, 9/9 scenes and **60/60 real BRAILLE thumbnails are pixel-identical**. measureText widths are bit-equal too (0 of 12,742 differ), 1080 px exports are 60/60, photo decoding is 74/74, and stability tests S1–S6 pass (92 coverage flyers, print size). Still open: S7 on the whole batch, S8, S9 (x64 PC), S10.** Background and the prototype's numbers: `../performance/rust-ui-port-plan.md` §4f (U4) and §4g (U3 phase 1).

## 1. Goal
Today the app is Tauri: a Rust backend plus a WebView2 window running React (interface), Konva (editor and flyer drawing) and TypeScript (the model and generator). The native UI replaces the whole webview with Rust:
- **Interface:** egui (measured in the U4 prototype, OpenGL: 105 MB empty window against 195 MB, first paint 0.16 s against 0.45 s).
- **Flyer drawing:** one Rust renderer (`thumbs.rs`: tiny-skia + cosmic-text) for the editor, gallery, export and PDF.
- **Model and generator:** Rust (`crates/flyer-model`, U3 phase 1 already there).
- **AI and photo analysis:** the native paths already in `src-tauri` (`ai.rs`, `imaging.rs`).

What it gains: about 90 MB less for the window and 0.3 s faster start for sure; up to a few hundred MB less with a project open (not proven, §4f). What it ends: running the app in a browser (accepted by the user, 2026-12-15).

## 2. Why the flyers can't stay identical to today's
The project rule says a Rust path wins only with identical output. A native UI can't meet that, for three reasons:
1. **Text drawing and measuring.** The browser lays out and rasterises text with its own engine (Skia + DirectWrite). cosmic-text places letters a few pixels apart, and the generator measures text to wrap and size it, so some flyers wrap differently ("BRAILLE Y AMIGOS" on poster 42 in U0). U0: 0 of 60 flyers pixel-identical.
2. **AI detections.** Without a webview, faces, heads, instruments and masks come from native ONNX Runtime: heads identical on 4 of 39 BRAILLE photos, instruments 24 of 39, faces (UltraFace) 25 of 39, masks 37 of 39 (`nativeMasks` already uses Rust by the user's exception).
3. **Photo analysis.** Native import gives the same palette on 36 of 38 photos.

So this needs **one exception from the user (§5 Q1)**, as with `nativeMasks`: the native app's own outputs define the new reference. Before switching, before/after sheets show every visible difference on BRAILLE (`preview-before-wiring`).

## 3. Stages
Each stage ends with checks and, where something visible changes, before/after sheets for the user.

| # | Stage | What | Size |
|---|---|---|---|
| N0 | Decisions | §5 answered | – |
| N1 | Renderer complete | `thumbs.rs` draws everything Konva draws (arc text, tape, SVG logos, every filter), as one crate `flyer-render`; sheets vs today's Konva | 1 week |
| N2 | Model and generator in Rust | U3 phases 2–5 (`../performance/rust-someday-plan.md` §4), checked byte for byte against the TypeScript with the browser's measurer, then switched to the native measurer | 2–3 weeks |
| N3 | Native shell | egui app: open/save `.flyer`, Show details, photo import (native analysis + AI), the gallery with stars/filters, export PNG/PDF | 1–2 weeks |
| N4 | Native editor | canvas with selection, move/resize/rotate, snapping (`snap.rs` exists), text editing, layers, inspector, undo | 2 weeks |
| N5 | Parity and switch | every feature of today's app (dialogs: Faces, Clean, Set times, brand kits…), e2e tests rewritten for the native app, installer, the A/B on start/RAM/scroll and the user's yes | 1 week |

About 7–9 weeks in all. The Tauri app stays the shipped app until N5 is accepted.

## 4. Risks
- **Text:** cosmic-text vs the browser is the largest visible change; fonts with kerning tables and `.ttc` faces need checking.
- **Editor feel:** Konva's transformer and text editing are mature; the egui versions are new code.
- **Accessibility and IME** (typing accents): egui supports both, but less well than a browser.
- **Effort:** the interface is about 5,700 lines of React and Konva code today, rewritten.

## 5. Questions for the user (asked 2026-12-23)
1. **New outputs:** accept that the native app's flyers, detections and analysis become the new reference (slightly different from today's: text a few pixels apart, some wraps different, some detections different), after before/after sheets?
2. **Model:** port the generator to Rust (U3 phases 2–5; the project's Rust rule), or run the existing TypeScript model in an embedded JavaScript engine (faster to build, one model source, but not Rust)?
3. **Toolkit:** egui (measured in the prototype) or Slint?
4. **Order:** start with N1 (the renderer, the biggest visible risk) or N3 (a usable native shell sooner)?

## 6. The user's answers (2026-12-23)
1. **Outputs must stay identical** ("No, must be identical"). So the native app can't use cosmic-text or native ONNX Runtime as they are.
2. **The generator goes to Rust** (U3 phases 2–5).
3. **Toolkit: try both egui and Slint, with real tests, and pick the best.**
4. **Renderer first.**

### What "identical" means for the plan
The only way left is to build the native app from **the same parts the browser uses**, set up the way the browser sets them up:
- **Drawing:** Skia (the browser's 2D library, through the `skia-safe` crate) at the same Skia version as this PC's WebView2, CPU raster like the render workers, with **HarfBuzz** shaping and **DirectWrite** fonts like the browser on Windows. Text measuring for the generator comes from the same shaper, so wraps stay the same.
- **AI:** the same onnxruntime-web WebAssembly build the app runs today, executed inside the native app by a WebAssembly runtime (e.g. wasmtime), so the numbers are the same instructions. Native ONNX Runtime stays out.
- **Photo analysis and filters:** the browser's resize (`browser_resize.rs`, 36/38 today) must reach 38/38; Konva's filters are pixel code, ported line by line.

### N1 is the deciding experiment
1. Find this PC's WebView2 version and its Skia milestone; get `skia-safe` for the same milestone on Windows ARM64 (prebuilt or built).
2. Draw the 60 U0 flyers (`scripts/bench/u0-render-identity.mjs`) with Skia set up like the browser's canvas, compare decoded pixels with Konva's.
3. **If they're identical** (or the differences can be traced and removed), go on with N2–N5. **If not**, stop the native UI and report why, as the user said.

### N1 results so far (2026-12-23)
Tools: `crates/flyer-skia-probe` (two binaries: `flyer-skia-probe` draws small scenes, `flyer-skia-replay` replays a recorded canvas trace), `scripts/bench/n1-skia-identity.mjs` (scenes), `scripts/bench/n1-canvas-calls.mjs` (which canvas calls Konva makes), `scripts/bench/n1-replay.mjs` (records every 2D-canvas call Konva makes for a real flyer and replays it in Skia; `CHECKS=1` names the first call that differs), `scripts/bench/n1-trace-run.mjs` (runs a hand-cut trace in both). Results: `bench/results/2026-12-23-arm64-n1-skia.json`, `…-n1-canvas-calls.json`, `…-n1-replay.json`.

**Step 1, version:** WebView2 159.0.4402.78 = Skia m159; `skia-safe` 0.159 has a prebuilt Windows ARM64 binary. It links once 16 MSVC STL helpers are supplied (`msvc_stl.rs`; the prebuilt was made with newer build tools than this PC's 14.44).

**Step 2a, scenes: 9 of 9 identical.** Rectangles, an antialiased star path, and text (Arial 13 and 32 px, bold, fractional x/y/size, kerning pairs, accents, yellow on dark). Text matches only with all of Blink's settings:
- font: subpixel edging, subpixel positions, slight hinting, baseline snap;
- surface text contrast 1.0 and sRGB gamma (Chromium builds Skia with `SK_GAMMA_SRGB`, `SK_GAMMA_CONTRAST=1.0` on Windows);
- HarfBuzz shaping **word by word** (Blink's word cache: no kerning across a space; Arial kerns "space + A");
- the font size **cut to hundredths** (Blink's `FontCacheKey` stores `size × 100` as an integer: 32.6 → 32.59).

**Step 2b, what Konva calls for 60 BRAILLE flyers:** text fill and stroke (with per-letter drawing, kerning on/off), save/restore, transforms, rect paths, clearRect, drawImage (canvases and photos, smoothing on/off, quality low), shadows, linear gradients, getImageData/putImageData (the filters). 8 font families: 5 bundled web fonts + Arial, Impact, Georgia. No composite modes, CSS filters or globalAlpha.

**Step 2c, replaying real flyers: 0 of 60 identical yet**, and the causes found so far are all traced:
1. **Photo scaling uses Skia's legacy blitter in Chromium.** A 1440 → 1080 photo draw differs by up to 10 levels; the browser's pixels are **100% equal to Skia's legacy `SkBitmapProcState` bilinear** (32.32 fixed-point steps, 4-bit weights, emulated in Python), while the skia-safe prebuilt uses the raster pipeline. Chromium builds Skia with `SK_ENABLE_LEGACY_SHADERCONTEXT` (and about 15 other legacy defines in `skia/BUILD.gn` and `skia/config/SkUserConfig.h`). The prebuilt has none of them, so **identity needs Skia m159 built from source with Chromium's defines.**
2. **measureText is 1/65536 px off per glyph** (7616 of 12742 calls): Blink hands Skia's advances to HarfBuzz truncated (`SkiaScalarToHarfBuzzPosition`), SkShaper rounds them. With a source build this is a one-line change in SkShaper's HarfBuzz font funcs (or shape with HarfBuzz directly, set up like Blink's `HarfBuzzFace`).
3. Still to check once 1 and 2 are fixed: shadows (Blink: cc draw looper, shadow ignores the transform, sigma = blur / 2; non-opaque images use a DropShadow filter), gradients (always dithered; premul or not), the filters' getImageData reads (48 of 49 differ now, downstream of 1), web fonts (Chromium may load them with Fontations, `SK_TYPEFACE_FACTORY_FONTATIONS`, not DirectWrite), and JPEG decoding (photos are sent as decoded pixels for now).

**Next:** build Skia m159 from source (skia-bindings full build: LLVM clang-cl, ninja, and Skia's source with its third-party deps, about 1–2 GB; 30–60 min) with Chromium's defines, then rerun `n1-replay.mjs`. Needs the user's yes to install LLVM and Ninja (winget) and download the sources.

### Building Skia m159 like Chromium (2026-12-23, user: "yes, install them and build Skia")
- Tools (winget): `LLVM.LLVM` 23.1.7 (ARM64, `C:\Program Files\LLVM`), `Ninja-build.Ninja` 1.13.2.
- Source: `git clone --depth 1 --branch m159.1 https://github.com/rust-skia/skia.git C:\proyectos\skia-m159` (the fork skia-bindings 0.159 pins), then `python tools/git-sync-deps` with `GIT_SYNC_DEPS_SKIP_EMSDK=1` (third-party libraries and `bin/gn.exe`, about 1 GB in all). It lives outside the repo.
- Two patches in that tree (`git diff` there shows them):
  - `include/config/SkUserConfig.h`: Chromium's Windows raster and text defines (`SK_ENABLE_LEGACY_SHADERCONTEXT`, `SK_GAMMA_SRGB`, `SK_GAMMA_CONTRAST 1.0`, `SK_WIN_FONTMGR_NO_SIMULATIONS`, the legacy blur/layer/sampling defines, font cache limits).
  - `modules/skshaper/src/SkShaper_harfbuzz.cpp`: `skhb_position` truncates like Blink's `SkiaScalarToHarfBuzzPosition` instead of rounding.
    Run widths are summed in double and rounded to float once, like Blink's `InlineLayoutUnit` sum (two places; see below). SkShaper is its own library (`skshaper.lib`): after patching it, run ninja on target `skshaper`, not only `skia`.
  - `third_party/externals/harfbuzz/src/hb-ot-layout-common.hh`: `INVALID = __builtin_nanf ("")` instead of the UCRT `NAN` macro, which clang 23 rejects in a `constexpr` (compile fix only, same value).
- **Scripted (2026-12-24): `npm run skia`** (`crates/flyer-tools/src/skia.rs`) does all of this: tool checks, clone and sync, pinned-commit checks, patches, a ninja rebuild of every Skia library after a tree change, and the cargo build. Steps already done are skipped. The hand-run commands below are what it runs.
- Build (from `crates/flyer-skia-probe`, Git Bash): `PATH="/c/Program Files/LLVM/bin:$PATH" SKIA_SOURCE_DIR='C:\proyectos\skia-m159' SKIA_NINJA_COMMAND=<ninja.exe> SKIA_GN_COMMAND='C:\proyectos\skia-m159\bin\gn.exe' cargo build --release --target-dir target/skia-src`. The prebuilt build in `target/` stays for comparison.

### N1 with the source-built Skia (2026-12-23, continued)
Fixed and confirmed identical in cut-down traces (`n1-trace-run.mjs`):
- **Photo scaling:** identical once `SK_ENABLE_LEGACY_SHADERCONTEXT` is on (was up to 10 levels off).
- **Image edge antialiasing:** Blink's `ShouldDrawImageAntialiased`. AA is on only with rotation/skew, or a destination under 1 device px.
- **Gradients:** Blink hands the stop colours to Skia as **8-bit** (rgba alpha 0.3 → 77/255); dithered; unpremultiplied interpolation. Solid fills with fractional alpha keep the float alpha.
- **`fontKerning = "none"`:** shaped with HarfBuzz's `kern` feature off. Most of the big measureText misses were this.
- **Shadows on transparent images** use a DropShadow image filter, not the draw looper. The looper is 106 levels off; the filter is ±1 on 1731 px, still being traced.
- **Recorder bug found and fixed:** the hook read a new canvas's pixels before the real `getContext`, which made the context without `willReadFrequently` (so on the GPU) during recording. Earlier replay numbers that involve those canvases are void.
- **Compiler flags:** Chromium builds with `/clang:-ffp-contract=off` and `-fno-math-errno` on Windows (`build/config/compiler/BUILD.gn`). clang-cl silently ignores a plain `-ffp-contract=off`, so the Skia tree's `gn/skia/BUILD.gn` patch now uses Chromium's spelling.

- **Shadows on transparent images:** one DropShadow filter that draws the shadow and the image together (Blink's `ShadowAndForegroundImageFilter`), not shadow first and image after. Identical. With global alpha < 1 (found 2026-12-25): the image goes into the filter's layer with the alpha already applied; Blink applies the global alpha to the image inside the DropShadow layer, Skia's filter-on-paint applies it after. The replayer now draws it that way (`canvas.rs` `draw_with_shadow`; the old way stays as `N1_SHADOW_MODE=filter-paint`).
- **drawImage source rect:** Blink's fast constraint, not strict. Strict is 1 level off on upscaled crops.
- **Transforms:** sent to Skia's canvas call by call (`concat`/`translate`/`scale`/`setMatrix`, in float) like Blink's PaintCanvas, not composed in doubles and set once. Composing once moved a few bilinear samples inside rotated photos (up to 5 levels).
- **Result: 60 of 60 BRAILLE thumbnails (320 px) pixel-identical** to WebView2's software render, and every getImageData read the filters make identical (49/49). Before the last two items it was 49/60. This covers 8 font families, including the 5 bundled web fonts loaded from their files, plus shadows, gradients, rotated and mirrored photos and filters. Results: `bench/results/2026-12-23-arm64-n1-replay.json`.

**measureText made bit-equal (2026-12-23): 0 of 12,742 widths differ** (`bench/results/2026-12-23-arm64-n1-replay.json`, 320 px; pixels still 60/60, getImageData 49/49):
- **Most of the 1,098 "last digit" misses were our tool, not Chromium:** `serde_json` reads decimals with a fast routine that can land 1 double ulp off. Turned on its `float_roundtrip` feature in `crates/flyer-skia-probe`. That left 54.
- **The other 54 were wide words (over 256 px), where a float can't hold every 1/65536 step.** A probe of single letters, pairs and prefixes (`bench/tmp/n1/wprobe.mjs`, temporary) showed Chromium's rule: inside a word the glyph advances are summed exactly (`InlineLayoutUnit`, 1/65536) and rounded to float once, half to even; then `ShapedText::MeasureRuns` adds the words up in float (`float xpos`). SkShaper summed glyph by glyph in float, in two places. Both are patched in `C:\proyectos\skia-m159\modules\skshaper\src\SkShaper_harfbuzz.cpp` (`ShaperHarfBuzz::shape` run advance, and `makeRunInfo` in `ShapeThenWrap`) to sum in double and round once. Glyph positions are unchanged.
- An exact sum across words too was tried and is wrong (94 misses): Chromium rounds each word.

**Full-size exports (2026-12-23): 60 of 60 identical at 1080 px** too (`bench/results/2026-12-23-arm64-n1-replay-1080.json`; `WIDTH=1080`, which is the software export path, `renderPng(doc, true)`).

**Photo decoding (2026-12-23): 74 of 74 identical.** These are all the unique images in the BRAILLE project: 36 JPEGs (baseline and progressive, 4:2:0, 7 with an ICC profile, 1 with EXIF) and 38 PNGs. WebView2's `createImageBitmap(blob)` drawn on a canvas was compared with Skia's codecs (`Image::from_encoded`, drawn on an sRGB N32 surface) and read back the same way. Tools: `scripts/bench/n1-decode.mjs`, `flyer-skia-decode`. Results: `bench/results/2026-12-23-arm64-n1-decode.json`. The native app can therefore decode photos with this Skia build and needs no browser.

**Glyph x positions like Blink (found by the per-call checks at 1080 px):** canvases drawn at 1.5× (Konva's buffer at this PC's pixel ratio) render large glyphs as outlines at their exact positions. One stroked title differed by 1 level on 18 pixels. Later steps hid it, so the final images were still identical. Blink places each glyph at the word start plus the exact advance sum, rounded to float once (`ShapeResult::ForEachGlyph`, `InlineLayoutUnit`). SkShaper's `append` is patched to do the same, and the replayer passes the word start in as the run origin. That canvas is now identical. The patches are kept in `crates/flyer-render/skia-patches/`.

Stability tests run so far: see §7 "Results".

## 7. Stability tests (plan, user 2026-12-23: "plan stability tests")
"Identical" only counts if it holds every time, not on one lucky run. These tests check that both sides are steady and that the comparison itself is honest. Run them on AC power with the app's other work idle; no side tasks during the timing parts.

| # | Test | How | Pass |
|---|---|---|---|
| S1 | **Browser repeats itself** | Render the same 60 flyers 5× in one session and once after an app restart, with the software path (`renderThumbnail(doc, 320, true)`) and with a render worker; hash the pixels | All runs give the same hash per flyer; page and worker agree (U1's claim) |
| S2 | **Skia repeats itself** | Replay each recorded trace 5×, and 12 at once on 12 threads | Same hash every time |
| S3 | **Recording doesn't change the result** | Hash each flyer drawn with no hooks, with the recorder on, and with `CHECKS=1` | All three equal. This guards against bugs like the `getContext` one fixed today |
| S4 | **Fresh replay = real render** | Replay each recorded trace in the browser (`n1-trace-run.mjs`) and compare with the real render's final hash | Equal. If not, something isn't in the trace |
| S5 | **Coverage** | Beyond the 60: every template, mirrored, grain, dark, each of the 8 font families, long names that wrap, accents/ñ/·/$, missing glyphs (fallback fonts), SVG logos, cut-out masks, every filter, shadows on text and photos | No call or value the replayer reports as unsupported, and every case identical |
| S6 | **Sizes** | The same flyers as 320 px thumbnails, 1080 px exports and the largest print size | Identical at every size |
| S7 | **Text measuring** | Every `measureText` the generator makes for a full ~345-flyer batch, browser vs Skia | Bit-equal doubles (BRAILLE 320 px: 12,742 of 12,742 equal since 2026-12-23), so wraps and layouts can't change |
| S8 | **Long runs** | A full batch 3× in a row in the native renderer; memory and handle counts after each | Same hashes each time, no growth batch to batch, no crash |
| S9 | **Machine and version drift** | Record the WebView2 version with every result. Repeat S1–S4 on an x64 PC (Skia's CPU code differs from ARM64). Rerun when WebView2 updates to a new Skia milestone | Identical on each machine against its own WebView2. A WebView2 update that changes the browser's pixels is flagged, not silently followed |
| S10 | **Regression guard** | Keep per-flyer hashes of today's BRAILLE outputs as golden files (`bench/results/`) and an automated check that replays and compares them | Fails loudly on any one-pixel change |

Notes:
- S9 matters for the decision: a native app ships its own Skia, while WebView2 updates itself. After an update the native app would still match today's outputs, but no longer what the WebView2 app draws. The reference is therefore **today's outputs (golden hashes)**, not "whatever WebView2 draws this month".
- S1, S3 and S4 come first: until they pass, a mismatch could be the comparison's fault rather than Skia's.

### Results (2026-12-23, WebView2 159.0.4402.78, ARM64)
| # | Result |
|---|---|
| S1 | **Pass.** 60 flyers at full size, 5× on the page plus once in a render worker, in two app sessions: all the same per flyer (`scripts/bench/n1-stability.mjs s1`, `bench/results/2026-12-23-arm64-n1-s1.json`) |
| S2 | **Pass.** Each of the 60 traces replayed 5× in a row, then twice more with 12 replays at once: the same hash every time, and the browser's pixels each time (`n1-stability.mjs s2`, `…-n1-s2.json`) |
| S3 | **Pass.** No hooks (S1's renders), recorder on, and recorder with `CHECKS=1`: the same pixels for all 60 at 1080 px |
| S4 | **Pass.** All 60 recorded 1080 px traces, replayed in the browser, give back the real render exactly, and Skia matches them (`WARM=1 node scripts/bench/n1-trace-run.mjs bench/tmp/n1/replay-1080/flyer-*.json`, `realRender: true`, 0 differing pixels) |
| S5 | **Pass: 92 of 92 coverage flyers identical at 320 px and at 1080 px, recorded with per-call checks: 0 failed checks, 21,217/21,217 widths, 176/176 filter reads** (`SET=cover CHECKS=1 node scripts/bench/n1-replay.mjs`; `bench/results/2026-12-24-arm64-n1-replay-cover.json`, `…-cover-1080.json`; the first run, before the fixes, is `2026-12-23-…-cover.json`). They are built in the page to cover what the BRAILLE batch lacks: all 14 layouts in 3:4 and 9:16 (editorial, admat, grid, collage, promo, centerpiece, cut-out, logo wall, set times and running order too); B&W, duotone and neon; folds, paper + folds and clean finishes; no logo, minimal, left-aligned, no band name, inset, zoomed in; both mirror-face styles; main colour 2; every font pair; and made-up text with ñ, accents, ·, $, «», Cyrillic, Japanese, Greek, ★ and ♥. At first 60/92 matched. Three fixes, all in the replayer: (1) **variable system fonts** (Bahnschrift): WebView2 draws the default face plus its fake bold, not DirectWrite's named Bold instance; (2) **font fallback like Blink**: the CSS family list, then the generic or standard font (Times New Roman when the list names no generic), then by script (Han → Microsoft YaHei), then DirectWrite's fallback; (3) a fallback face is looked up again by family name, because DirectWrite's character fallback can return a simulated bold face with wider advances. |
| S6 | **Pass.** 320 px and 1080 px: 60/60 batch and 92/92 coverage flyers each. Print size (11×17″ tabloid with bleed, 3375 × 5175 px, at 1:1 like the PDF export; poster, house, night, lineup): **4/4 identical**, 842/842 widths (`SET=cover PRINT=1`, `bench/results/2026-12-24-arm64-n1-replay-cover-print.json`) |
| S7 | **Pass.** The generator rebuilt the whole 343-flyer BRAILLE batch with every `measureText` recorded: 240 distinct calls (the generator caches widths), **0 mismatches**, 0 missing glyphs, nothing unsupported (`n1-stability.mjs s7`, `bench/results/2026-12-24-arm64-n1-s7.json`). With the render-time widths (12,742/12,742 batch, 21,217/21,217 coverage, 842/842 print) no width the app measures differs |
| S8 | **Pass.** All 156 recorded traces (60 batch + 92 coverage at 1080 px, 4 print) replayed 3× in one replayer process (`--batch`): **156/156 the same hash in every pass**, and the browser's. Memory flat: 116 MB private and 94 handles after pass 1 and after pass 2; peak 805 MB (the 3375 × 5175 print flyers). A pass took about 11 minutes. The PC went into standby during pass 3 (01:14–11:57), so that pass's time isn't real, and its memory sample came after the process had exited (`n1-stability.mjs s8`, `bench/results/2026-12-24-arm64-n1-s8.json`) |
| S10 | **In place and passing.** `bench/results/n1-golden.json` holds the browser's pixel hash for each of the 156 recorded flyers (60 batch + 92 coverage at 1080 px, 4 print); `n1-stability.mjs s10` checks the recordings and the Skia replays against it and exits 1 on any change: **156/156 browser, 156/156 Skia** (2026-12-24). **2026-12-25: 166 flyers**, the coverage set has 10 comunicados at the end (flyers 92–101: plain / photo / split in 3:4 and 9:16, a 2-slide carousel on plain and split; `bench/results/2026-12-25-arm64-n1-replay-cover-1080.json`, 101/102 before the shadow fix below, 102/102 after); the first 156 hashes are unchanged. Trace folders are now named by set and size (`replay-1080`, `replay-cover-1080`, `replay-cover-print`), so recording one size doesn't overwrite another. To catch a WebView2 update, record again first (`n1-replay.mjs`) and then run the check |
| Per-call checks | With `CHECKS=1` (a pixel hash after every drawing call), after the glyph-position fix: **0 failed checks at 320 px and at 1080 px**, all 60 identical, 12,742/12,742 widths, 49/49 filter reads |

Also fixed: the N1 scripts named their results files by the UTC date, so evening runs went to tomorrow's file. They now use the local date.

Found on the way: twice, a `CHECKS=1` run at 320 px lost the WebView2 page ("Target closed") at flyer 14. A third run passed, with the largest WebView2 process peaking at 2.5 GB private memory. Flyer 14 alone is fine. This is probably the recorder's per-call reads piling up in one page, not the renderer, but it isn't proven yet.
