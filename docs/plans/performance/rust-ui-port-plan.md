# Plan: port the UI side to Rust too (editor, stores, React interface), and how the A/B margin is decided

Status: **U0 done 2026-12-15: 0/60 pixel-identical, so native thumbnails and export are off (§4b). Next: U0b (byte-check the other native paths), then U1.**

The user asked to plan what the port rule (CLAUDE.md: "always port functions to rust, a/b the two, keep the fastest one if both have the same outputs") had left out:
- the React interface (about 2,800 lines in `src/components/` + `App.tsx`);
- the stores (`src/store/`, about 290 lines) and their actions (`src/lib/actions.ts`, about 1,100 lines);
- the interactive Konva editor (`src/canvas/`, about 1,160 lines);
- and the fixed 1.2× switching margin.

## 0. First: what's already "on" doesn't meet the rule yet
- `nativeThumbs` (gallery thumbnails) and `nativeExport` (full-size PNG export) are on by default. They were accepted on **visual** parity: Stage C allowed pixels within ±3 levels and checked by eye.
- Text is drawn by `cosmic-text` in Rust and by the browser in Konva, so the pixels are almost certainly not identical.
- Under the user's rule, a path only wins with identical outputs. So:
  1. **Measure it now.** Render the same 60 BRAILLE flyers with Konva and with Rust (thumbnail and full size), and count identical images and differing pixels, per element type (photo, text, logo, effects).
  2. **If they differ** (expected), there are two ways out:
     - (a) turn the Rust path off until it matches;
     - (b) **use one renderer everywhere**, so editor, thumbnails and export draw the same pixels by construction. That's U1 below, and the reason the editor port comes first.
  3. Recommended: (b), keeping (a) as the default until U1 is done. Question 1.

## 1. Options for each part

| Part | Rust option | What it buys | Main risk |
|---|---|---|---|
| **Editor drawing** (Konva `FlyerStage`, `ElementNode`, `attrs.ts`) | Draw the flyer with the **same Rust renderer as thumbnails/export** (`thumbs.rs`: tiny-skia + cosmic-text), compiled to **WASM** and painted into a `<canvas>` in the webview; the selection handles stay a thin overlay | **One renderer = identical pixels** in editor, gallery and export. Likely faster redraws for heavy flyers (mirror, grain, cut-out) | Typing and dragging need about 60 fps. A full redraw per frame must stay under about 16 ms at screen size (measure) |
| **Editor interaction** (select, drag, resize, rotate, snapping, text editing, "Mark faces") | Hit-testing, snapping and transforms in Rust/WASM; React keeps the panels | Small speed gain; one geometry implementation with the model | Text editing (caret, IME for accents) is hard outside the browser. Keep a native `<textarea>` overlay for typing |
| **Stores + actions** (Zustand `projectStore`/`docStore`, `actions.ts`) | State and actions in Rust: in WASM (same thread) or in the Tauri backend (IPC per change) | Little speed (these orchestrate; the heavy work is already being ported). Undo history and project state in Rust would let a future CLI/mobile share it | Needs the model in Rust first (`rust-someday-plan.md`, about 5,100 lines, text-measure parity is the hard part). IPC per keystroke would be slower |
| **React interface** (dialogs, panels, gallery) | (a) Rust web UI in WASM (Leptos / Dioxus-web / Yew), same webview; (b) **native Rust UI, no webview** (Slint, egui, Iced, Dioxus native) | (a) Nothing measurable: the same webview does the drawing. (b) **Memory**: no WebView2 (0.3–0.5 GB of processes), so a real help for the 8 GB laptop (`memory-plan.md`), and a faster start (3.1 s today) | (b) is a rewrite of every screen. It loses the browser build: the web e2e tests, `npm run dev`, and the "installable web app" option of `android-port-plan.md`. Fonts and text must then match too |

## 2. Stages (each A/B'd under the rule: identical outputs, then faster wins)

### U0: measure the renderers (½ day)
- §0 step 1 (Konva vs Rust, 60 flyers).
- Also the editor's frame time today (drag a text block on a mirrored grain poster; typing in a long lineup).
- Add both to `bench-session.mjs` (W6).

### U1: one renderer (3–5 days)
1. Build `thumbs.rs`'s renderer also as WASM (`crates/flyer-render`, shared by `src-tauri` and the webview).
2. Draw the editor's flyer with it, behind a switch `rustAb.wasmEditorRender`.
3. **A/B against Konva:**
   - frame time while dragging/typing;
   - first paint when opening a flyer;
   - memory.
4. **Output:** the editor, gallery and export images are identical (one code path). Compare against today's Konva images to list the visible differences for the user, since the look may shift slightly (font rasterising). **User OK needed before switching**: `preview-before-wiring`.
5. If it wins, `nativeThumbs` and `nativeExport` meet the rule by construction.

### U2: interaction in Rust/WASM (2–3 days)
- Hit-testing, snapping and transforms; text typing stays in an HTML overlay.
- A/B: drag latency, and the same resulting element positions (identical numbers).

### U3: stores and actions in Rust (after the model port; 1–2 weeks with it)
- Only together with `rust-someday-plan.md` (model + generator in Rust).
- A/B: batch build time, and the same recipes and elements byte for byte, as JSON.
- On its own it's mostly a rewrite with little speed to gain, so it waits for that plan's trigger.

### U4: native Rust UI, no webview (4–8 weeks; decision needed)
- Only worth it for **memory and start-up**: about 0.3–0.5 GB less and a faster start. Measure with a small prototype first: one screen (the gallery) in Slint or egui showing BRAILLE thumbnails, compared on RAM and start time.
- It ends the browser build (web e2e, Android-as-web-app). A big trade-off for the user (question 2).
- A/B: start time, RAM, gallery scroll fps, and identical flyers (guaranteed if U1's renderer is used).

## 3. The switching margin (instead of a fixed 1.2×)
- The fixed 1.2× guards against noise, but it would ignore a real 10% gain. A better rule decides from the measurements themselves:
  - **interleaved runs** (A, B, A, B…, at least 5 each), on an idle machine;
  - B wins when **its slowest run is faster than A's fastest run**, or, with more runs, when a bootstrap 95% interval of the time ratio is entirely above 1.0;
  - and the gain is **at least 5%** (below that, the switch's upkeep isn't worth it);
  - **re-confirmed** by the `--check` run before it's kept.
- This keeps noise from flipping defaults while still taking real small gains. Question 3.

## 4. Order
1. **U0** (now): measure Konva vs Rust identity and editor frame time.
2. **§3** margin rule in the bench scripts (small).
3. **U1** one renderer, with a preview for the user before switching.
4. **U2.**
5. **U4 prototype** (RAM/start-up numbers) → the user decides on a native UI.
6. **U3** with the model port.

## 4b. U0 results (2026-12-15)

**Setup:**
- `node scripts/bench/u0-render-identity.mjs`, inside the release exe.
- 60 flyers from today's BRAILLE output (`output/soft-on/braille.flyer`), spread over poster, house, night and lineup.
- Native full-size PNG export compared with Konva's `renderPng`, decoded pixels.
- Raw data in `bench/results/2026-12-15-arm64-u0-render.json`; diff images (red = differing pixels) of the 6 worst in `output/u0-diffs/` (`sheet.png`).

**Results:**

| | Result |
|---|---|
| Pixel-identical | **0 of 60** |
| Share of pixels differing (median) | 39% (poster 71%, house 39%, lineup 32%, night 27%) |
| Mean difference per pixel (median by layout) | 9–30 levels |
| Konva fallbacks | 0 |

**What differs:**
1. **Text placement:** letters land a few pixels off (visibly doubled in the diff), and on poster 42 the top line wraps differently ("BRAILLE Y AMIGOS"). cosmic-text and the browser measure and kern differently.
2. **Photos:** resampling and grain differ almost everywhere, by small amounts.
3. **Some whole-tone shifts** (treatments/levels) on a few posters.

So the gallery thumbnails (Rust) didn't exactly match the editor and export (Konva). Under the user's rule (answer 1), **`nativeThumbs` and `nativeExport` are off** until U1 makes one renderer. Gallery thumbnails are Konva again, as the session benchmark shows.

**What turning them off cost** (`bench-session.mjs`, quiet machine):
- **Gallery thumbnails for about 345 flyers:** 6.1 s → **8.1 s** (all cards 9.2 s → 9.8 s; median of 3).
- **Export of 24 full-size PNGs:** 0.45 s → **1.7 s** (Konva render + encode, without the file write; 1 run).

  `bench-session.mjs` W5 now follows the app's own `nativeExport` setting. Before, it always timed the Rust path.

These are the speed gains U1 can win back with identical output.

**The other Rust paths that are on, against the identical-output rule:**
- **Proven identical:**
  - `wasm` (cut-out, patch fill): bit-exact;
  - `wasmClean`: bit-exact;
  - u2netp masks: mean diff 0;
  - SFace: 85/85.
- **Not yet proven:**
  - `nativeRgbPdf`: the files were 1 byte apart, 147,045 vs 147,046;
  - UltraFace boxes: only the count was checked, 12/12;
  - OCR boxes: count only;
  - MI-GAN inpaint: "identical" by eye.

  **Next: U0b checks these four byte for byte** and turns off any that differ.

## 4c. U0b results (2026-12-15)

**Setup:** `node scripts/bench/u0b-native-identity.mjs`, release exe, the whole BRAILLE folder (39 images); raw data in `bench/results/2026-12-15-arm64-u0b.json`.

| Path | Identical? | Web / TS | Rust | Now |
|---|---|---:|---:|---|
| RGB PDF | No: Rust wrote one extra line break before the drawing stream's `endstream` (1 byte). **Fixed** in `print.rs` to match `pdf.ts` | **1 ms** | 14 ms | `nativeRgbPdf: false`: TS is faster anyway |
| Faces (UltraFace) at import | 25/39 photos. The rest are off in the 3rd decimal, and one has two near-equal faces in swapped order | 4.4 s | 4.5 s | `nativeFaces: false` |
| Band masks (u2netp) | 37/39 (two grids off by 1) | 16.0 s (WebGPU) | **4.0 s** (DirectML) | `nativeMasks: false`. About 12 s more background work at import, the price of identical output |
| Find text (PP-OCR det) | **39/39** | 16.9 s | **10.7 s** | `nativeText: true` |
| Inpaint (MI-GAN) | 0/4 (pixels off by 1, 2,408 px) | 7.1 s | **1.9 s** | `nativeInpaint: false` |

- `nativeAi` stays as the master switch. The four per-model switches under it hold the per-model verdicts.
- As with YuNet (R1), the differences are ORT's different kernels: native CPU/DirectML against WebAssembly/WebGPU. No setting removes them.
- Getting the masks and inpaint speed back with identical output would need the **same** kernels on both sides. That's the same problem as U1 for drawing: one implementation.

## 5. Answers (user, 2026-12-15)
1. **Yes:** if U0 shows the Rust thumbnails/export aren't pixel-identical to Konva, `nativeThumbs` and `nativeExport` go off until U1 makes them identical (the rule wins over speed).
2. **Acceptable:** a native Rust UI (U4) may end the browser build if its numbers are good.
3. **Recommended:** the margin is any repeatable gain of ≥ 5% (§3), in place of the fixed 1.2×.

## 5a. The questions as asked
1. **Thumbnails/export today (§0):** if they're not pixel-identical to the editor, should I (a) turn the Rust path off until U1 makes them identical (slower gallery: about 5.5 s → 15–20 s for ~345 flyers), or (b) keep it on as an exception until U1? The rule says (a). Recommended: (b) for the few days U1 takes, since the differences are sub-pixel text edges. Your call.
2. **The browser build:** a native Rust UI (U4) would end running the app in a browser: the web tests, `npm run dev`, and the "installable web app" Android option. Is that acceptable if U4's numbers are good, or must the app keep running in a browser?
3. **Margin (§3):** switch on any measured, repeatable gain of ≥ 5% (recommended), or keep the fixed 1.2×?
