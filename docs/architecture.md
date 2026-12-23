# Architecture

How the code is organised and how data flows. For *why* (product decisions) see `plan.md`; for the file format see `file-format.md`; for the generator see `generator.md`.

## Big picture

```
┌──────────────────────────── Tauri window (WebView2) ─────────────────────────────┐
│ React UI                                                                         │
│   Toolbar ─ Gallery (view = gallery)  /  LayerPanel · FlyerStage · Inspector     │
│   ShowDialog (event info + photo pool)                                           │
│        │                                                                         │
│   lib/actions.ts  ← every command (generate, open, save, export, edit…)          │
│        │                                                                         │
│   store/projectStore  (show, assets meta, variants, thumbs, view)                │
│   store/docStore      (the ONE flyer open in the editor + undo/redo)             │
│   lib/assets.ts       (image pixels as Blobs + object URLs, import, analysis)    │
│        │                                                                         │
│   model/*  pure TypeScript, no DOM: types, generator, templates, layout text,    │
│            file format, colours, font pairs  ← unit-tested with Vitest           │
│        │                                                                         │
│   canvas/  Konva: FlyerStage (interactive), render.ts (offscreen), attrs.ts      │
└────────┼─────────────────────────────────────────────────────────────────────────┘
         │ invoke() IPC (lib/backend.ts)
┌────────┴──────────── Rust (src-tauri) ───────────────────────────────────────────┐
│ fonts.rs  scan C:\Windows\Fonts + per-user fonts, serve font bytes by id          │
│ files.rs  dialogs, project save/open, <name>.assets/ folder, export folder        │
└──────────────────────────────────────────────────────────────────────────────────┘
```

## Folders

| Path | What |
|---|---|
| `src/model/` | **Pure logic, no DOM.** `types.ts` (data model), `doc.ts` (factories, file parse/serialize, migrations), `generator.ts` (plan + build variants), `templates/` (layouts), `showLayout.ts` (text formatting, merge), `fontPairs.ts`, `color.ts`, `presets.ts`, `photoMetrics.ts` (region brightness, photo weights, auto-levels, logo look), `gallery.ts` (gallery filters, twin cards, grouping, "best first" ranking). Thumbnails render in a background queue in `lib/actions.ts` (`refreshThumbs`, committed to the store every ~120 ms; each card subscribes only to its own thumbnail), `faceLayout.ts` (faces vs text blocks). Tests in `__tests__/`. |
| `src/store/` | Zustand stores: `projectStore.ts` (the project), `docStore.ts` (editor doc + undo), `uiStore.ts` (dialog state). |
| `src/lib/` | Browser-side services: `actions.ts` (commands), `assets.ts` (pixels, import + photo analysis), `backend.ts` (Tauri wrappers + browser fallbacks), `fonts.ts` (font list + FontFace loading), `measure.ts` (canvas text measuring), `imagingWasm.ts` (WASM pixel kernels: cut-out, patch fill), `rustAb.ts` (switches between the TS and Rust paths, `window.__flyer.ab`), `faces.ts` / `subject.ts` / `pose.ts` / `ai.ts` (ONNX in workers, or native on desktop; `pose.ts` finds members' heads with RTMO-s and instruments with D-FINE small in the same workers, `model/heads.ts` decides which heads count, `model/instruments.ts` who plays and which people are the crowd), `faceLearning.ts` (face labels learned on this PC, local storage; `model/faceLabels.ts` makes them; refits `model/memberModel.ts`, the learned member guess `memberFaces` uses once it beats the rules; known people per show via `model/faceIds.ts`), `faceIds.ts` (face fingerprints: YuNet points → aligned crop → SFace, in the face workers). UI: `components/FacesDialog.tsx` (Band faces dialog + the held-back bar). |
| `src/canvas/` | Konva: `FlyerStage.tsx` (editor stage, guides, transformer), `ElementNode.tsx` (one element), `attrs.ts` (element → Konva attrs, duotone filter), `render.ts` (offscreen render: thumbnails, PNG). |
| `src/components/` | React UI: `Toolbar`, `Gallery`, `ShowDialog`, `LayerPanel`, `Inspector`, `FontPicker`, `fields`. |
| `src-tauri/src/` | Rust: `lib.rs` (command registry), `fonts.rs`, `files.rs`, `print.rs` (CMYK PDF/X-1a and RGB PDF), `imaging.rs` (native folder import + analysis, `_mirrors`; off by default, kept for A/B), `ai.rs` (native ONNX: faces, subject masks, text finder, AI fill; DirectML GPU with CPU fallback). |
| `crates/flyer-imaging/` | Shared Rust pixel code, built natively for `src-tauri` and to WASM (`public/wasm/`): grain/paper/folds, cut-out alpha, patch fill, `mirror_faces` (hidden floor faces of the 3×3 mirror; same pixels as `src/model/effects/mirrorFaces.ts`, used by Konva in `canvas/attrs.ts` and by Rust `thumbs.rs`), and `browser_resize.rs` (Edge's `drawImage` shrink, so Rust's photo analysis matches the browser's). Parity tests against TS and Edge output. |
| `tests/e2e/` | End-to-end tests (puppeteer-core + Edge), runner, fixtures. |
| `docs/` | All project docs: reference docs at the top, `plans/` (one per feature or port), `handoffs/` (finished), current handoff(s) at the top. Index: `docs/README.md`. |
| `reference/` | Study + test material (git-ignored contents): `repos/`, `flyers/`, `test-shows/`. |
| `scripts/bench/` | Benchmarks that drive the release exe. The other helpers are Rust tools: `crates/flyer-tools` (wasm build, installers, shortcut, study repos) `crates/flyer-sheets` (contact and before/after sheets) `crates/flyer-gallery-native` (U4 prototype: the gallery without a webview) and `crates/flyer-model` (U3: the model in Rust, phase 1, off) |

## Two views, two stores

- **Gallery** (`view = 'gallery'`) shows every variant as a thumbnail. The thumbnails come from `render.ts → renderThumbnail(doc)` and are kept in `projectStore.thumbs` (runtime only).
- **Editor** (`view = 'editor'`) edits one variant. `actions.openVariant(id)` copies the variant's `FlyerDoc` into `docStore`. `actions.backToGallery()` / `syncEditor()` copies it back and marks the variant `edited` if anything changed.
- `docStore` has the undo history; `projectStore` has none (generation is cheap to redo).

## Images (assets)

- **Metadata** (`Asset`: id, size, mime, analysis) lives in the doc/project.
- **Pixels** live in `lib/assets.ts` as `Blob`s with object URLs. Read them with `assetUrl(id)`, `getImage(id)` (decoded `HTMLImageElement`, cached) or `getBlob(id)`.
- **On import** (`importImageFile`), photos are downscaled to a 2560 px long side, re-encoded (JPEG, or PNG if the source was PNG), and analysed: average colour, dominant hues, and brightness per third in the centre band. Templates use that analysis instead of pixels.
- This keeps 30+ band photos out of the React state, the undo history and the JSON.

## Rendering

- `canvas/attrs.ts` turns an element into Konva attributes. **Both** the interactive `ElementNode` and the offscreen `render.ts` use it, so the editor, the thumbnails and the exported PNG are pixel-identical.
- Relative geometry (fractions of the artboard) becomes px here.
- Text `stretch` uses Konva `scaleX`, with the wrap width divided by the stretch.
- Image `crop` (fractions) uses Konva `crop` in source px.
- Filters (grayscale, contrast, duotone) need `node.cache()`. `ElementNode` re-caches when inputs change; `render.ts` caches after creating nodes.

## IPC and security

- The webview never sends file paths. Directories come from native dialogs opened in Rust; the webview only sends plain file names, which `files.rs::safe_name` validates.
- Fonts are served by numeric id from a list Rust built.
- The capability file only grants `core:default`. The CSP allows `blob:` and `data:` images and fonts.

## Adding things

- **New template:** see `generator.md` → "Adding a template".
- **New show field:**
  1. add it to `ShowInfo` (`types.ts`) and `emptyShow()` (`doc.ts`)
  2. add an input in `ShowDialog.tsx`
  3. use it in the templates (and `showForDensity` if it's optional info)
  4. bump the schema only if old files need converting
- **New Tauri command:**
  1. write a function in `files.rs` or `fonts.rs`
  2. register it in `lib.rs`
  3. add a wrapper in `lib/backend.ts` with a browser fallback
