# Plan: port the UI side to Rust too (editor, stores, React interface), and how the A/B margin is decided

Status: **U0, U0b, U1 (render workers, §4e), U2 (TypeScript stays) done; U4 prototype measured, full native UI not now (user, 2026-12-23, §4f); U3 phase 1 built and measured 2026-12-23 (§4g: identical, TypeScript faster, stays), the rest **stopped** (user, 2026-12-23), phase 1 kept off.**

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

### U2: interaction in Rust/WASM (2–3 days) — done 2026-12-23, TypeScript stays
- Hit-testing, snapping and transforms; text typing stays in an HTML overlay.
- A/B: drag latency, and the same resulting element positions (identical numbers).
- **What the app's own interaction code is:** the snapping (`src/model/snap.ts`, on every drag frame) plus a few multiplications when a resize or rotate ends (`ElementNode.tsx`, `FlyerStage.tsx`). Hit-testing and the resize/rotate handles are inside Konva; replacing them only makes sense with a native UI (U4).
- **Built:** `crates/flyer-imaging/src/snap.rs` (line-by-line port), WASM export `wasm_snap`, `runWasmSnap` in `src/lib/imagingWasm.ts` behind the switch `wasmSnap` (off), used by the drag handler when on. The end-of-gesture math wasn't ported: it runs once per gesture and is cheaper than one WASM call.
- **Same output:** unit test on 20 000 random drag frames (whole px, half px, ties, threshold edges), and 30 760 frames from 60 BRAILLE flyers in the release exe: all moves and guide lines identical, bit for bit.
- **Speed** (`node scripts/bench/u2-snap.mjs`, release exe, ARM64 on the charger, warm-up + 7 interleaved rounds, all 30 760 frames a round; `bench/results/2026-12-23-arm64-u2-snap.json`): TypeScript 26.2–27.9 ms a round (0.87 µs a frame), WASM 36.4–37.5 ms (1.19 µs a frame), so WASM is 38% slower: copying the boxes into WASM memory costs more than the dozen subtractions per box. Verdict: **TypeScript stays** (`wasmSnap` off). Both are about 10 000× under a 16 ms frame, so drag latency comes from Konva's redraw, not from snapping.

### U3: stores and actions in Rust (after the model port; 1–2 weeks with it)
- Only together with `rust-someday-plan.md` (model + generator in Rust).
- A/B: batch build time, and the same recipes and elements byte for byte, as JSON.
- On its own it's mostly a rewrite with little speed to gain, so it waits for that plan's trigger.
- **Phase 1 built and measured 2026-12-23 (§4g). User: stop here, keep phase 1 off** (2026-12-23).

### U4: native Rust UI, no webview (4–8 weeks; decision needed)
- Only worth it for **memory and start-up**: about 0.3–0.5 GB less and a faster start. Measure with a small prototype first: one screen (the gallery) in Slint or egui showing BRAILLE thumbnails, compared on RAM and start time.
- It ends the browser build (web e2e, Android-as-web-app). A big trade-off for the user (question 2).
- A/B: start time, RAM, gallery scroll fps, and identical flyers (guaranteed if U1's renderer is used).
- **Prototype measured 2026-12-23 (§4f). User: not now, keep the prototype** (2026-12-23).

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
4. **U2** (done 2026-12-23: identical, TypeScript faster, stays).
5. **U4 prototype** (RAM/start-up numbers, done 2026-12-23, §4f) → the user decides on a native UI.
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

## 4d. U1, option B: the editor's own Konva code in render workers (prototype 2026-12-15, not wired)

Instead of matching the browser's text and resampling from Rust (cosmic-text, tiny-skia; 0/60 identical in U0), run **the same Konva drawing code** in a pool of Web Workers.

**Code:**
- `src/canvas/draw.ts`: `drawDoc`, shared by `render.ts` and the worker.
- `workerShim.ts`: OffscreenCanvas for `document.createElement('canvas')`; Konva runs in its non-browser mode.
- `renderWorker.ts`, `renderPool.ts`: images and fonts are sent once per worker.
- `fonts.ts` `fontSources`.

**Test:** `u1-worker-render.mjs`, since deleted (release exe, 60 BRAILLE flyers, 332 thumbnails, 3 interleaved rounds). Diagnosis: `scripts/bench/diag-worker-render.mjs`.

| Try | Identical PNG | Identical thumbnail JPEG |
|---|---:|---:|
| Page (default canvases) vs worker | 1/60 | 2/60 |
| Both on **software** (CPU) canvases (`willReadFrequently`; `drawDoc(…, software)`) | 39/60 | 5/60 |
| … and both drawing the **same bitmap copy** of each image (`renderBitmap`), not `<img>` on the page | **60/60** | **60/60** |

**Why the first two tries differed:**
- The page's default canvases are GPU-backed and a worker's are CPU-backed, so photo resampling differed by up to about 35 levels. Text differed by 1–2 levels at letter edges.
- Then the logos with transparency (tint/outline): an `<img>` and an `ImageBitmap` hold alpha differently.
- The page drawn twice is always identical (12/12).

**Speed (thumbnails, 332 flyers):**

| Path | Round 1 (cold) | Rounds 2–3 |
|---|---:|---:|
| Today: page, GPU | 5.3 s | 5.1–5.2 s |
| Page, software | 13.2 s | 12.5–13.4 s |
| **Workers, software (3 workers)** | 7.6 s | **2.7–3.3 s** |

**What it would take to switch (needs the user's decision):**
1. **Software rendering becomes the one renderer** for thumbnails and exports (the worker pool, with the page's software path as fallback).
   - Today's GPU-drawn images shift slightly, **once** (most pixels off by 5–35 levels on photos).
   - From then on, gallery, export, page and workers all give the same pixels, **on every PC whatever its graphics card**. GPU output can vary between machines and drivers.
   - The on-screen editor stays Konva on the GPU: it's a display, not a stored output.
2. **Cold start:** round 1 is slower than today (7.6 s vs 5.3 s) because every photo and font goes to each worker first. To pass the rule (every run faster), send photos and fonts to the workers during import, before the first batch, and re-measure.
3. The Rust thumbnail/export renderer (`thumbs.rs`) then has no role. It stays behind its switch (off), and is proposed for removal after two lost rounds (§4.4 of round 2).

## 4e. Option B reworked for the app (on since 2026-12-18, user OK; switch `rustAb.workerRender`)
- A photo belongs to one worker, which decodes the file itself: and the page never decodes it. Up to 3 workers, closed after 20 s idle; each keeps the 2 last photos decoded and frees every canvas after each flyer. A relinked or cleaned photo is sent again.
- `src/canvas/output.ts` routes gallery thumbnails, PNG exports and PDF pictures. What a worker can't draw (SVG images) is drawn on the page in software mode, with the same pixels.
- **Output:** 30/30 PNG and 30/30 thumbnail JPEG identical, worker vs software page (headless Edge). Against today's GPU render: typical mean difference 0.6 of 255 levels.
- **Text outlines under 0.75 px are left out of software renders.** The design has 0.3–0.4 px white ones on coloured text: today they show as a thin grey edge on small text and almost not at all on big text; the CPU drew them on big text too. Without them small coloured text is cleaner and slightly thinner.
- **Speed** (full power, 3 interleaved rounds, headless Edge, 340 flyers; `bench/results/2026-12-18-arm64-u1-worker-render-edge.json`):

| | Today | Workers, cold | Workers, warm |
|---|---:|---:|---:|
| All thumbnails | 4.0–4.3 s | 2.5 s | 1.8–2.0 s |
| 24 exports (drawing only) | 1.6–1.7 s | – | 0.6–0.7 s |

Every worker run beats today's best one, the cold start included.

**In the release exe** (full power, 3 runs each; memory = private, after the first batch):

| | First 24 | Whole batch | 24 exports | Peak after batch |
|---|---:|---:|---:|---:|
| Page (before) | 3.4 s | 9.3–9.7 s | 1.6–1.8 s | 1.8 GB |
| 6 workers, photos and canvases kept | 2.4–3.1 s | 5.4–8.2 s | 0.8–0.9 s | 4.8 GB |
| 6 workers, freed after each flyer | 2.3–2.4 s | 4.9–5.1 s | 0.5–0.6 s | 2.9 GB |
| 4 workers | 2.0–2.2 s | 5.0–5.3 s | 0.7 s | 2.6 GB |
| **3 workers (chosen)** | **2.2–2.6 s** | **5.6–6.0 s** | **0.8–0.9 s** | **2.4 and 2.6 GB** |

The user accepts about 2.5 GB. With 3 workers the batch no longer sets the peak: the photo import alone takes 2.4–2.6 GB. Idle memory was 1.2 GB after 30 s; since 2026-12-19 it settles at about 0.6 GB within a minute (`memory-plan.md`).

## 4f. U4 prototype results (2026-12-23)
**What was built:** `crates/flyer-gallery-native`, the gallery screen in egui (wgpu), no webview. It shows the app's own 343 BRAILLE thumbnails (saved from the app as JPEGs, so the pictures are the same), in the same grid (cards ≥ 210 px, 16 px gaps). Like the browser, it keeps the JPEGs and decodes only the cards within one screen of the view, freeing them three screens away. Not built: the editor, the stores, any of the app's actions.

**Graphics backend** (empty window / with the gallery): OpenGL 106 / 164 MB, DirectX 12 315 / 331 MB, Vulkan (wgpu's own pick) 320 / 646 MB, Vulkan also with 28–39 slow frames in 5 s of scrolling. OpenGL is the prototype's default.

**Head-to-head** (`node scripts/bench/u4-native-gallery.mjs`, release exe vs prototype, ARM64 on the charger, 5 interleaved rounds; memory = private memory of every process; `bench/results/2026-12-23-arm64-u4-native-gallery.json`):

| Median of 5 | App (WebView2) | Native prototype | Every round? |
|---|---:|---:|---|
| Start → first paint | 0.45 s (0.44–0.47) | 0.16 s (0.15–0.19) | yes, native faster |
| Empty window, 30 s after start | 195 MB (192–198) | 105 MB | yes, native smaller |
| Gallery of 343 flyers, 30 s after the last thumbnail | 662 MB (635–681) | 143 MB | yes |
| Scrolling 20 px a frame, 5 s: median frame | 16.7 ms | 16.7 ms | both hold 60 Hz |
| p95 frame / frames over 25 ms | 16.8 ms / 0 | 23.6 ms / 1–3 | the app is steadier |
| Cards blank while scrolling | – | 0 | |

**What the numbers mean:**
- **Certain gain:** about 90 MB less for the window itself and about 0.3 s faster to the first paint.
- **The gallery gap (about 520 MB) is not all a UI gain.** The app's 662 MB also holds the open project: 343 flyer layouts, thumbnails as text, the photo files (19 MB), the web workers. The prototype holds only the 343 JPEGs. A native app would keep the project too, so its real gallery figure would sit between the two; the plan's guess of 0.3–0.5 GB less still looks right, but the prototype can't prove it.
- **Scrolling:** the app is a little steadier (WebView2 composites the scroll on its own thread). The prototype's few late frames would need work (frame pacing, DirectX 12 with less memory).
- **The hard part isn't measured:** the full port (4–8 weeks) needs a native renderer whose flyers are identical to Konva's for the editor, gallery and export. U0 found 0/60 identical with the earlier Rust renderer. It also ends the browser build (accepted by the user, 2026-12-15).

**Decision (user, 2026-12-23): not now, keep the prototype.** The recommendation was: don't start the full native UI now. The sure gain (90 MB, 0.3 s) is small next to 4–8 weeks of work and the renderer risk, and memory is already under the 2.5 GB the user accepts. Keep the prototype; reconsider if memory becomes a problem again (`memory-plan.md`) or a native renderer becomes identical to Konva.

## 4g. U3 phase 1 results (2026-12-23)
The user asked to start U3. The stores have to stay in JavaScript while the UI is React in a webview (U4 is "not now"), so U3 means porting `src/model/` to Rust and calling it from the actions. That's about 9,500 lines; this first phase lays the ground and ports the first slice.

**Built:** `crates/flyer-model` (native + WebAssembly, `public/wasm/flyer_model.wasm`, 147 KB), loaded by `src/lib/modelWasm.ts`, switch `rustAb.wasmModel` (off):
- **JSON like JavaScript:** numbers as f64 written like `Number::toString` (shortest digits closest to the value, from `ryu`; Rust's own `{:e}` picked a different last digit for some 17-digit numbers), JavaScript's key order (array-index keys first, ascending), `JSON.stringify` escapes. Lone surrogates are declined.
- **Math like V8:** `sin`, `cos`, `log`, `pow` and `cbrt` from the `libm` crate differed from V8 in the last bit for 0.4–10% of inputs, so the WebAssembly build imports the browser's own `Math` functions: identical by construction. Native builds use `libm` (close, not identical).
- **Ported:** `color.ts`, `palette.ts`, `wrap.ts`, `presets.ts`, the templates' mulberry32 generator, and `doc.ts`'s `parseProject` / `serializeProject` / `usedAssetIds`. Older files (schema 1–3, whose migration makes random ids) and odd shapes are declined, so the TypeScript handles them and its error messages stay.
- **Wired:** opening and saving a project try the Rust first when the switch is on.

**Same output** (`src/lib/modelWasm.test.ts`): 3,000 random JSON documents; 20,000 inputs for the Math functions; 5,000 colour pairs (luminance, contrast, textOn, shade, hexToHsl); opening all 30 BRAILLE project files under `reference/test-shows/`; saving 6 of them with asset files and with embedded pictures. All identical.

**Speed** (`node scripts/bench/u3-model.mjs`, release exe, ARM64 on the charger, the newest BRAILLE project: 27 MB, 343 flyers, warm-up + 7 interleaved rounds; `bench/results/2026-12-23-arm64-u3-model.json`):

| | TypeScript | Rust (WebAssembly) |
|---|---:|---:|
| Open (`parseProject`) | 6.6–11.0 ms | 198.6–204.5 ms |
| Save (`serializeProject`) | 14.1–15.8 ms | 217.0–218.5 ms |

The Rust is 14–20× slower: V8's built-in `JSON.parse`/`JSON.stringify` are native code, and the Rust path must also copy 27 MB of text into WebAssembly, rebuild every string (the photos are embedded as data URLs) and hand the result back as text for `JSON.parse`. **Verdict: TypeScript stays** (`wasmModel` off).

**What this means for the rest of U3:**
- Any model function whose input or output is big and whose own work is small loses the same way, as snapping did in U2.
- Only one call can plausibly win: **the whole batch build in one WebAssembly call** (show + photo analyses in, about 345 flyers out; today 1.3–2.1 s in TypeScript), with text measuring and Math supplied by the browser. That needs the rest of the model ported first: phases 2–5 of `rust-someday-plan.md` §4 (show text and dates, set times, faces and mirrors, all templates, the generator), about 2–3 weeks, every step byte-identical.
- Risks: each template must match to the bit (the identity tests show exactly where); the gain is unknown until the end, since the batch is only 1.3–2.1 s now.
- **Decision (user, 2026-12-23): stop here, keep phase 1 off.** The recommendation was: stop U3 here unless the batch build becomes a felt wait (e.g. much bigger shows), and keep phase 1 (it's tested and costs nothing while off).

## 5. Answers (user, 2026-12-15)
1. **Yes:** if U0 shows the Rust thumbnails/export aren't pixel-identical to Konva, `nativeThumbs` and `nativeExport` go off until U1 makes them identical (the rule wins over speed).
2. **Acceptable:** a native Rust UI (U4) may end the browser build if its numbers are good.
3. **Recommended:** the margin is any repeatable gain of ≥ 5% (§3), in place of the fixed 1.2×.

## 5a. The questions as asked
1. **Thumbnails/export today (§0):** if they're not pixel-identical to the editor, should I (a) turn the Rust path off until U1 makes them identical (slower gallery: about 5.5 s → 15–20 s for ~345 flyers), or (b) keep it on as an exception until U1? The rule says (a). Recommended: (b) for the few days U1 takes, since the differences are sub-pixel text edges. Your call.
2. **The browser build:** a native Rust UI (U4) would end running the app in a browser: the web tests, `npm run dev`, and the "installable web app" Android option. Is that acceptable if U4's numbers are good, or must the app keep running in a browser?
3. **Margin (§3):** switch on any measured, repeatable gain of ≥ 5% (recommended), or keep the fixed 1.2×?
