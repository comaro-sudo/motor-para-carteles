# The native renderer: `crates/flyer-render`

Stage "N1 proper" of `native-ui-plan.md` §3 (user, 2026-12-24: "start the flyer-render crate"). N1 showed that Skia, built and set up like Chromium's, draws every recorded flyer exactly like WebView2 (`native-ui-plan.md` §6–§7: 156/156 flyers, every text width bit-equal). The replayer only replays **recorded** canvas calls. This crate draws a flyer **from its document**, as the app does, with the same pixels.

## 1. Goal and rule
- Input: a `FlyerDoc` (JSON, as in the `.flyer` file), its photos and logos, and an output width.
- Output: RGBA pixels **identical** to the app's software render (`renderThumbnail(doc, width, true)`, `renderPng(doc, true)`, the render workers), at every size.
- Near-identical doesn't count (`CLAUDE.md`). Nothing is wired into the app; the Tauri app stays the shipped app until N5.

## 2. Approach: port the drawing chain call for call
Today a flyer is drawn by `src/canvas/draw.ts` → `attrs.ts` → Konva 10.9.1 → the 2D canvas. The crate ports that chain to Rust so that it **makes the same canvas calls in the same order with the same numbers**, and the N1 canvas engine (`flyer_render::canvas`, moved from the replayer) runs them on Skia.

Why call for call and not "something that looks the same": the browser's pixels depend on every detail (Konva's internal canvases and their pixel ratio 1.5 on this PC, the order of save/restore, transforms sent call by call, the float values of each argument). If the calls are equal, the pixels are equal, because N1 already proved the engine.

What gets ported (only the paths our flyers use):
| Part | From | Notes |
|---|---|---|
| The scene | `draw.ts` `drawWith` | stage, one layer, background rect, then per element: label shape + text/text-on-arc, or image (+ filter cache) + tape |
| Element → attributes | `attrs.ts` | `textAttrs`, `labelAttrs`, `tapeAttrs`, `textPathAttrs`, `imageAttrs`, mirrored 3×3 crops, soft fill, `isFiltered`, `outlinePad`, the filters Levels/Duotone/Tint/Outline/Grit/Cutout |
| Konva | `node_modules/konva/lib` | `Stage.toCanvas`, `Layer.draw`, `SceneCanvas`/`Canvas.setSize`, `SceneContext` (fill/stroke/shadow/opacity), `Node` transforms and `cache()`/filters, `Rect`, `Image`, `Text` (line wrapping, letter spacing, align, fill after stroke), `TextPath`, `Shape` with a scene function; filters Grayscale, Contrast, HSL |
| Model helpers | `src/model/` | `labelBox`, `starburst`, `arcPath` (`label.ts`), `tapeStrips` (`tape.ts`), `cropNeedsMirror` (`mirror.ts`) |
| Pixel effects | already in Rust | `crates/flyer-imaging`: grain, paper, folds, cut-out alpha, hidden mirrored faces, soft fill (each checked identical to the TypeScript) |
| Text widths | the canvas engine | bit-equal to the browser's measureText (N1 S5/S7) |
| Photo decoding | Skia's codecs | identical to the browser's ImageBitmaps (N1: 74/74) |

The editor-only parts of Konva (events, hit canvases, drag, transformer, animation) are not ported.

## 3. How it is checked
1. **Call streams.** For each recorded flyer (`bench/tmp/n1/replay-*`), the renderer's calls are compared with the browser's trace: the first call that differs (name, canvas, any argument, bit for bit) is the bug to fix. Canvas ids are matched by creation order; `check` calls (CHECKS=1 hashes) are skipped. Calls on canvases that don't make the picture are left out (since R2): Konva's hit canvases (pointer events only, filled with random colours, so never the same twice; recognised by `imageSmoothingEnabled = false` right after their context is made) and the previous render's destroyed layer, whose queued draw clears its 0×0 canvases at the start of the next render. Bitmaps are named like the recorder does (`<w>x<h>-<fnv32 of the pixels>`), so image arguments compare too.
2. **Pixels.** The rendered pixels against the golden hashes (`bench/results/n1-golden.json`, `n1-stability.mjs s10`): 166 flyers (60 BRAILLE batch + 102 coverage at 1080 px, comunicados included since 2026-12-25, 4 print).
3. Unit tests for the ported helpers (labels, tape, Konva text wrapping) against values from the TypeScript.

Inputs: `n1-replay.mjs` also writes each flyer's document (`flyer-XX.doc.json`) and the photos and logos it uses (`assets/<asset id>`), so every recorded flyer can be drawn from its document.

## 4. Stages
| Stage | What | Done when |
|---|---|---|
| **R0** | Crate made; the N1 canvas engine moved into it as a library (`flyer_render::canvas`), the replayer is `flyer-render-replay`; `npm run skia` builds it into `target/skia-src` | S10 still 156/156 with the moved replayer |
| **R1** ✅ | Inputs and checks: documents and assets written next to the traces; `flyer-render` program (document → pixels, and `--against <trace>`: the first differing call) | runs on every recorded flyer and names the first difference |
| **R2** ✅ | Konva core: stage, layer, scene canvases, transforms, opacity, background rect, plain photos (crop, no filters), the export canvas and the clean-up | first flyers with only these call-identical |
| **R3** ✅ | Text: Konva text layout, stroke/fill order, shadows, the buffer canvas for shadowed/see-through outlined text, labels (box, pill, starburst: `Konva.Shape` with a scene function), text on an arc | all text calls identical |
| **R4** ✅ | Photos: mirrored 3×3 crops, soft fill, tape (`Konva.Shape`), the filter cache and all filters | all image calls identical |
| **R5** | All 166 recorded flyers identical from their documents; time per flyer against WebView2 | 166/166; timings in `bench/results/` |
| **R6** | The API N3 uses: `render(doc, assets, width) → pixels`, without the call log; PNG/JPEG output | same pixels as R5 |

## 5. Open questions
- **File bytes.** Exports and thumbnails are encoded by Chromium (PNG, JPEG quality 0.85). Same pixels in a different encoder give different bytes. The PNG pixels decode the same; JPEG bytes and pixels would differ. Decide before N3: match Chromium's JPEG encoder (libjpeg-turbo settings) or accept new thumbnail bytes (only the gallery uses them).
- **SVG logos** are drawn from an `<img>` on the page. Skia's SVG module must give the same pixels; not tested yet.
- **Speed.** The call log is for checking; the API in R6 runs the calls directly.

## 6. Status
- **2026-12-24, R0:** crate made. `crates/flyer-skia-probe/src/bin/replay.rs` → `crates/flyer-render/src/bin/replay.rs` (the canvas engine split out into `src/canvas.rs`); `crates/flyer-skia-probe/skia-patches/` → `crates/flyer-render/skia-patches/`. Both crates build into `target/skia-src` (`npm run skia`). **Check: S10 156/156** (browser and Skia) with the moved replayer.
- **2026-12-24, R1 started:** `n1-replay.mjs` writes each flyer's document and assets (`DOCS=1` for only those); all 156 recorded flyers have them now (60 + 92 + 4 documents; 32 + 33 + 5 assets, about 29 MB, git-ignored). Next: the `flyer-render` program and the call-stream check.
- **2026-12-25, R1 done.** New in the crate:
  - `calls.rs`: the call-stream check. It skips `check` calls, matches canvases and gradients by order of first use, compares numbers bit for bit (-0 = 0, since JSON can't hold -0) and measureText widths too. 3 unit tests.
  - `inputs.rs`: reads `flyer-XX.doc.json` and decodes the assets like `createImageBitmap`, naming each like the recorder (`<w>x<h>-<fnv32>`).
  - `render.rs`: the `Renderer` the port draws through. It logs each call in the trace format and runs it on the canvas engine; `measure_text` returns the engine's width.
  - `scene.rs`: where the port of `draw.ts` and Konva goes. Empty for now.
  - `flyer-render` program: one flyer (`<doc.json> <fonts> <out.rgba> [--against <trace>]`), or `--check <fonts> <dirs>…` for every recorded flyer.
  - `canvas.rs`: `Ctx::add_bitmap_rgba` (the replayer's PNG path uses it too), `measure`, `size`.
  - `npm run skia -- --test` runs the crate's unit tests on the same Skia build.

  **Check (`bench/results/2026-12-25-arm64-render-r1-check.json`):** all 166 recorded flyers have complete inputs. 290 assets decode; every bitmap a trace draws is one of its decoded assets, and no asset goes undrawn. Each trace replayed with **only** the decoded assets (no recorded bitmap files) gives the browser's pixels: 166/166. So a document plus its assets is all a render needs. The renderer itself makes no calls yet, so all 166 differ at call 0 (the browser's first `canvas`), as expected before R2. The full check takes about 18 min (6.4 s per flyer, mostly the second replay). S10 still 166/166 (browser and Skia) with the replayer's new bitmap path.
- **2026-12-25, R2 done.** Every recorded flyer has text, and Konva measures text while it builds the nodes, before anything is drawn, so no flyer of the old sets can match past its first text element before R3. R2 is therefore checked on a new set, `SET=core` in `n1-replay.mjs` (`bench/tmp/n1/replay-core-1080`, 11 flyers recorded in WebView2). These keep only a batch flyer's photos, stripped of filters, mirrored crops, soft fill and tape: background only, one photo, all photos, rotated + see-through, two overlapping, a hidden photo and a missing asset, 9:16, a light background with a 90° photo, and 320 and 333 px exports.
  - New in the crate: `konva.rs`, the Konva core ported call for call: `Transform` (cos/sin from `libm`, fdlibm; replaced in R3 by correctly rounded ones, see below), `SceneCanvas` (made, sized, cleared, released), `Rect` and `Image` drawing (`Shape.drawScene` without a buffer), `Layer.drawScene`.
  - `scene.rs`: `draw.ts` as `renderThumbnail` runs it. Stage and layer set-up, `stage.add`'s first draw, the nodes, `layer.draw()`, `stage.toCanvas` (result canvas + the layer's own export canvas), then the clean-up of `drawWith` and `drawDoc` and the release after `toDataURL`. Text, labels, filters, mirrored crops, soft fill and tape stop the render with their name (`unported`).
  - The device pixel ratio (1.5 on this PC, the layer canvas's) is a constant for now (`konva::DEVICE_PIXEL_RATIO`).
  - `flyer-render --check --quick` skips the inputs replay: the 166 flyers take 15 s instead of 18 min.

  **Check (`bench/results/2026-12-25-arm64-render-r2-check.json`):** the core set is 11/11 call-identical and 11/11 pixel-identical, drawn from the documents. On the 166 recorded flyers, every call the renderer makes before it stops is the browser's (13 set-up calls). Each then stops at a named part: filters 104, mirrored crops 25, text 37. Next: R3, text.
- **2026-12-25, R3 done** (user: "continue with flyer-render R3"). Done in two halves: R3a Konva `Text`, R3b labels and text on an arc. The core set grew to 31 flyers (`SET=core`): after the 11 photo-only ones, 16 batch flyers with their photos made plain (every 4th at 320 px), so their text is drawn as the generator lays it out, and four made for this stage: labels (box, pill, a starburst rotated −8°, a full-width label), text on an arc (bends 0.6, −0.4 and 1 with center, left and right alignment), rotated and see-through text, and a pill label at 320 px.
  - `text.rs`: Konva `Text` for what `textAttrs` sets: `_setTextData` (word wrap, measuring on Konva's dummy canvas in the browser's order, probe for probe), `_sceneFunc` (per-letter drawing with letter spacing), the drawing rect and stroke-then-fill.
  - `konva.rs`: the buffer canvas (`_prepareIsolationCanvas`, `_drawDeviceBuffer`) for outlined text that is shadowed or see-through, shadows (`_applyShadow`), a generic filled-path shape for labels.
  - `label.rs`: `labelAttrs`: `labelBox` measured with the app's `measureText` canvas (`src/lib/measure.ts`) through `textBox` and `wrapCount`, the box/pill corners (`arcTo`) and the starburst.
  - `textpath.rs`: Konva `TextPath` with `arcPath`'s curve: the curve's length (20-point Legendre-Gauss), `t2length`, glyph start and end points, angles, the drawing rect.
  - `js.rs`: JavaScript's number printing, whitespace trimming and grapheme splitting.
  - `jsmath.rs`: **`Math.sin`, `Math.cos` and `Math.atan2` correctly rounded.** V8 now takes these from LLVM libc, which rounds them correctly (`src/base/ieee754.cc`), so fdlibm (the `libm` crate, and Node) is now and then one unit off. Found on the starburst: `sin(2.0943951023931957)` is 0.8660254037844385 in WebView2 159, 0.8660254037844386 in fdlibm. A correctly rounded value is unique, so computing it any exact way gives the browser's bits: big-integer fixed point, with twice the bits whenever the error interval doesn't round to one double. Unit tests check the browser's values and agreement with fdlibm to within one unit over about 17,000 arguments.
  - Engine fixes found by the new flyers (`canvas.rs`, so the replayer has them too): `arcTo` with Blink's rules (labels), `textBaseline = "middle"` from the font's OS/2 metrics like Blink (text on an arc), `fontBoundingBoxAscent/Descent` (Konva's text height). The tracked matrix is kept in float32 like Blink's (`getTransform` returns float32 values; a 320 px batch flyer differed at a `setTransform` before).

  **Check (`bench/results/2026-12-25-arm64-render-r3-check.json`):** the core set is 31/31 call-identical and 31/31 pixel-identical, drawn from the documents. On the 166 recorded flyers, 27 are now complete and identical (24 batch flyers at 1080 px and 3 coverage flyers); the other 139 stop at R4 parts (filters 114, mirrored crops 25), and none differs before its stop. S10 still 166/166 (browser and Skia) with the engine fixes. Next: R4 (filters, mirrored crops, soft fill, tape).
- **2026-12-25, R4 done** (user: "continue"). `photo.rs`, with the app's pixel kernels from `crates/flyer-imaging` where the TypeScript and that Rust code are the same arithmetic:
  - mirrored 3×3 crops (`renderMirrored3x3Canvas`: the flipped tiles, the seam shading, hidden face copies with `mirror_faces`), soft fill (`renderSoftFill` + `soft_fill`), tape (`tapeStrips` with its seeded `rngFrom`, a shadowed `Konva.Shape`);
  - Konva's node cache (`Node.cache`: the scene and filter canvases, the node drawn into its cache, `_getCachedSceneCanvas`, `_drawCachedSceneCanvas`, the release in `drawWith`);
  - every filter `imageFilters` uses: Konva's Grayscale, Contrast and HSL, and the app's Levels, Grit (grain from flyer-imaging; paper from flyer-imaging; folds ported here, because flyer-imaging's uses the platform's `exp`), Duotone, Tint, Outline (Float32Array maths kept as f32) and Cutout (`cutout_alpha`, the code the app runs as WASM, with the mask read through its own canvas like `maskPixels`).
  - `jsmath.rs` gains correctly rounded `Math.exp` (folds) and `Math.pow` (HSL's 2^saturation, the levels gamma).
  - **New check: the pixels written back.** Each `getImageData` already carried the browser's pixel hash; now each `putImageData` buffer is also compared byte for byte with the browser's (`firstPutDifference` in `--check`), so a filter that differs is named where it differs, not only in the final picture.
  - **Engine fix:** `imageSmoothingQuality = "high"` shrinking now uses linear filtering between linear mipmap levels, as Chromium does (cubic only when enlarging). Found by the new soft-fill flyers: their 1440 → 160 px copy read different pixels. The replayer had the same gap but hid it by writing back the browser's pixels.
  - The core set has 5 more flyers (36): soft fill, folds, paper + folds, and soft fill and paper + folds at 320 px. No recorded flyer had soft fill or those finishes.

  **Check (`bench/results/2026-12-25-arm64-render-r4-check.json`):** **all 166 recorded flyers and all 36 core flyers are call-identical and pixel-identical, drawn from their documents**, and every `putImageData` buffer equals the browser's. S10 still 166/166 with the sampling fix. That is R5's first goal; R5 is left with the time per flyer against WebView2 (the check, which also logs and compares every call, takes about 0.7 s a flyer). Next: R5 timings, then R6 (the API N3 uses, without the call log).
- **2026-12-25, comunicados in the coverage set:** 10 added at the end of `buildCoverSet` (flyers 92–101), so the old numbers and hashes stay. First recording 101/102: a group with a shadow **and** an opacity below 1 (a comunicado's slide number: opacity 0.7 + text shadow) was 181 bytes off by 1 level; Blink applies the global alpha to the image inside the DropShadow layer, Skia's filter-on-paint applies it after. The replayer now draws it that way (`canvas.rs` `draw_with_shadow`; the old way stays as `N1_SHADOW_MODE=filter-paint`). After the fix every recorded flyer is identical (60 + 102 + 4) and S10 passes on the 156 old hashes; golden file now 166. Also: `.gitattributes` keeps `*.diff` LF (a CRLF checkout of `skia-patches/` made `npm run skia` refuse to build).
