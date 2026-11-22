# Plan: Image Clean-up (photos) and Transparent Logos

**Status: M1 core built 2026-11-21** (see "M1 as built" below and done.md); M2/M3 planned. Requested 2026-11-15; plan refreshed 2026-11-21. Tasks are mirrored in `todo.md` → "Image clean-up".

## M3 AI pack as built (2026-11-22)
- **Find text (AI)** in Clean…: PP-OCRv4 detector (4.7 MB, Apache-2.0) at ≤ 960 px, DB map → boxes (`model/imaging/textBoxes.ts`, kernel grown 0.8 × its height). Adds the boxes as marks for review: it also finds graffiti and shirt prints (seen on BRAILLE), so nothing is filled automatically.
- **Preview AI fill**: MI-GAN pipeline v2 (28 MB, MIT) on the full image; marks grown by 0.6% of the short side (inpainting continues any edge left on the mask border); only masked pixels change; up to 45% of the image (patch fill: 30%). Same preview → Apply → Revert flow; recorded as `edits.fills[].method = 'ai'`.
- Runs in one lazy worker (`lib/aiWorker.ts`), CPU/WASM: ≈ 0.8 s to find text, ≈ 2.9 s to fill an 800 × 600 image (e2e, this PC). Models load on first click and stay loaded; bundled (offline), +33 MB in `public/models/`.
- Not done: textured logo backgrounds (todo.md).

## M2 manual tools as built (2026-11-22)
- Show details → Clean… on a photo or band logo opens the before/after slider and box/brush masks. Existing Instagram count boxes are preselected. "Mark story UI" / "Mark post UI" supply editable starting regions; "Suggest tags" finds dark rectangular text-tag candidates for review. These suggestions never alter pixels automatically.
- Preview patch fill searches nearby exemplar patches in a worker (up to 900 px), then composites only masked regions into full-size pixels. It rejects masks above 30% of the image. Intended for small texture repairs, not reconstruction of faces or lettering.
- Preview repair from duplicate aligns a selected donor with normalized luminance correlation (initial scale 0.8…1.2, translation ±12%, refined locally), ignores masks during alignment, tone-matches surrounding pixels, and feathers patch edges. Correlation under 0.8 or an uncovered donor region produces an error instead of a repair.
- Preview gradient logo key estimates a bilinear background from corner patches and removes it with partial alpha and edge decontamination. Check the preview when artwork touches corners or the background is textured.
- Apply preview creates a PNG, retains its source through `derivedFrom`, and supports Revert after saving/reopening. No schema bump; optional metadata is documented in `file-format.md`.
- "Suggest screenshot UI" matches post/story header/footer bands only when both show flat fields with small contrasting marks; an uncertain match asks for manual guides. These are review-only suggestions, as with tags. Labelled real-screenshot regression cases and broader tuning of suggestions/repair quality remain follow-ups. The remainder of this file is the original design proposal; these notes describe what actually ships.

## M1 as built (2026-11-21)
The real screenshots in `reference/flyers/` turned out to be Instagram **profile-grid** captures, so M1 targets what they show instead of the post/story templates of step 2:
- **Flat strips at the edges** (`flatEdgeCrop`): only screen-made strips (near-pure white page or black letterbox, very even, ending at a sharp edge). Skies, walls and dark floors are never cut (unit-tested with a gradient like the fixtures).
- **Instagram grid hover overlay** (`hoverOverlay` + `undarken`): the tile is darkened to 70% with white ♥/💬 counts in the middle; nothing else is brighter than ~70%. The darkening is undone exactly; the counts box is stored in `edits.overlays` for the M2 fill-in. Run over the 146 reference screenshots: 14 hover tiles found, all correct; 9 edge strips cut (flyer margins).
- **Transparent logo** (`borderColour` + `keyFlatBackground`): flat background keyed in Lab; edge pixels get partial alpha relative to the nearby logo colour, then decontaminated; trimmed + 2% padding; PNG. `Tint` uses the real alpha (`key: 'alpha'`). The BRAILLE logo (white on black) is now transparent.
- **Near-duplicates** (`dHash` with a 1% dead zone + similar shape + brightness-grid correlation ≥ 0.93): the weaker copy (smaller, B&W, softer) is set to "not used" once, with a "dup of #n" badge. Hash alone gave false matches on simple drawings.
- **Automatic, with Revert** (user decision): cleaned copies are new assets with `derivedFrom` + `edits`; originals stay in the project (saved too) and the "cleaned" badge's ↺ swaps back. Folder import now imports screenshots that can be cleaned and skips the rest.
- Not done in M1 (moved to M2): post/story layout templates, the screenshot test-set JSON, the before/after slider, the counts fill-in.

## Update 2026-11-21: what exists now, and the next step in detail
**Built since this plan was written** (use these; don't redo them):
- `analysis.quality` (sharpness, blown, crushed, mean, levels) feeds generator weights and the gallery's "Best first". This covers the "quality score → ranking" part of M1.
- Faces (UltraFace), stored in `analysis.faces`. Detection must skip overlay boxes, and overlay boxes must never be cropped through a face.
- Folder import **skips** files named like screenshots (`isScreenshotFileName`) and `_mirrors` files. After M1, screenshots are **imported and cleaned** instead of skipped. Keep the skip as a fallback when cleaning fails.
- Logo: `analysis.background` / `content`, the `Tint` filter, and `looksLikeLogo` (asks "use as band logo?" when no `logo.*` file).
- Planned elsewhere: the white-logo outline (`logo-outline-plan.md`). It works on whatever alpha the logo has, and a real transparent logo makes it cleaner.

**A new real example:** the Punkis Instagram story (`insta-stories-viewer.org_Instagram_punkis…_exported_400.jpg`) has a burned-in story caption, "Tranquilidad - PUNKIS", at the bottom, and blurred passers-by. Today the crops avoid the caption by luck (it sits below the band). It goes into the test set as a "story caption" case (the bottom-band template).

User decision 2026-11-21: safe fixes (edge crop of screenshots, transparent flat-background logo, duplicate grouping) **apply automatically on import**, with a badge and **Revert**; originals are always kept.

**M1, step by step** (no ML; each step ends with a check):
1. **Test set.** Collect the screenshots under `reference/test-shows/*/source/` plus the hand-cleaned versions in `reference/test-shows/braille/clean/` (git-ignored). Write a JSON with the true overlay boxes per image. The BRAILLE originals and the Punkis story are the start.
2. **Layout templates as data** (`src/model/imaging/uiLayouts.json`): Instagram web post, app post, story (progress bars at the top, reply field at the bottom, caption band). Each lists bands and boxes as fractions of the image, plus the colour/shape tests that must pass (dark semi-transparent rounded rects, white UI text, circular arrows, pagination dots).
3. **Detector** (`src/model/imaging/detect.ts`, pure, on a 320 px greyscale + colour copy): score each template; for the best match, refine each box by searching for its edges (row/column gradient profiles). Output `analysis.overlays: { box: Crop; kind; confidence }[]`. Unit tests on synthetic images (photo + drawn bubbles), plus the test set (IoU ≥ 0.7 against the truth).
4. **Edge crop fix** (the default when every overlay touches an edge): the largest rectangle without overlays that keeps every face and the photo's aspect within 25%. It is stored as a new asset version (`derivedFrom`, `edits.crop`); the original is kept. Check: SSIM against the hand-cleaned BRAILLE files ≥ 0.9.
5. **Transparent logo** (flat background): Lab colour key with softness, edge decontamination (`C = (C_obs − (1 − α)·BG) / α`), trim to content + 2% padding, saved as a PNG asset version. `Tint` then uses the real alpha instead of the luminance key. Check: on black, white and mid-grey test boards, no halo pixels (|ΔE| < 5 from the board in a 2-px ring); the BRAILLE logo comes out transparent and trimmed.
6. **Duplicate grouping:** dHash + histogram correlation; groups shown as "Duplicate of #n". Keep the best copy (largest, colour, no overlays). Check: the BRAILLE B&W/colour pair is found; no false pairs in the 26 photos.
7. **UI:** badges in Show details (`UI overlay`, `Duplicate of #n`, `Logo: transparent`), a before/after slider, Revert. "Clean all" applies only the safe fixes (edge crops, duplicates, flat-logo keying).
8. **Folder import:** screenshots get imported and cleaned; if no template matches with confidence, they are skipped with a note (as today).

**Moved to later milestones (unchanged):** interior tags and stickers, repair from twin, patch inpainting, brush, gradient/textured logo backgrounds (M2); ML models (M3, shared with `subject-detection-plan.md`).

**Data model:** as in "Data model changes" below. All fields optional, so no schema bump is needed (only additive fields, as with `mirrorId`). Update `file-format.md` when built.

## Why

Band photo pools are messy in practice. The first real test show (`reference/test-shows/braille/`) had:
- **Instagram screenshots** with UI on top: comment bubbles ("Add a thought…", "Drop an emoji…"), avatar rows, carousel arrows, pagination dots, a username tag ("braille.metal") and a story caption ("CHARRO NEGRO MTY 10 OCTUBRE")
- **A near-duplicate:** a B&W edit of a photo that was also in the pool in colour
- **A weak photo:** a drummer surrounded by birthday clutter
- **The band logo as a JPEG:** white lettering on a black square with ~60% empty space

I cleaned those four screenshots by hand for the test. Crop away edge overlays; rebuild the one interior tag from the colour twin by aligning it (correlation 0.97) and matching tones. **This plan turns that manual work into engine features.**

The engine already does part of the logo work at render time. On import it detects the background type and the content box (`analysis.background`, `analysis.content`). Templates trim the logo to that box, and the `Tint` filter cuts its shape out of the background and recolours it to one colour. That works for one-colour logos on flat backgrounds. It does **not** produce a real transparent file, keep a multi-colour logo's colours, remove halo edges, or handle textured backgrounds.

## Goals

1. **Clean photos:** detect and remove app UI overlays, stickers and tags. Spot duplicates and weak photos and suggest which to drop.
2. **Transparent logos:** turn any logo image into a trimmed, transparent PNG with clean edges, keeping its colours (or recolouring to one colour when the layout wants that), and optionally a vector version.
3. **Never destroy the original:** every fix makes a new version of the image that can be reverted, and nothing is auto-applied without a before/after preview.
4. **Offline and local**, like the rest of the app. Machine learning is optional, as a downloadable "AI pack".

## How it works for the user

**In the Show details dialog**, each imported image gets checked, and thumbnails get small badges:
- `UI overlay`: screenshot junk detected → **Auto-clean** (one click), shows before/after
- `Duplicate of #3`: a near-identical photo is already in the pool → keep one, or use the clean one to repair the other
- `Low quality`: blurry, very dark, tiny or cluttered → kept but ranked lower by the generator (a tooltip says why)

Clicking a badge opens a **Clean panel**:
- a before/after slider
- the detected regions drawn as boxes (add or remove boxes by hand)
- a **brush** to paint over leftover junk
- **Revert**

**Band logo slot:** the logo shows on a checkerboard plus a dark and a light preview. A **Remove background** switch is on by default for flat backgrounds. Options: *keep colours* / *one colour* (the generator decides per flyer) and *edge softness*.

**Bulk:** "Clean all" applies every safe automatic fix (crops, duplicate grouping), and lists the ones that need review (interior fills).

## Detection

| What | Method (v1, no ML) | Later (ML) |
|---|---|---|
| **Screenshot / app UI** | File name (`Screenshot…`), typical sizes (750×1000, 1000×1000, phone ratios). **Layout templates** for Instagram web post view, Instagram app post, and story: the bottom band with avatar circles and grey rounded bubbles; circular arrows at mid-left/right edges; pagination dots; story progress bars and reply field. Template matching on edges plus colour checks (semi-transparent dark rounded rects, white UI text). | Small UI/text detector (ONNX) trained or fine-tuned on screenshot overlays |
| **Tags / captions / stickers inside the photo** | Rounded rectangles of near-uniform colour with high-contrast small text (local contrast + connected components + rectangularity) | Text detector (e.g. DBNet-class, ~3–5 MB ONNX) |
| **Near-duplicates** (crops, B&W edits, re-saves) | Perceptual hash (dHash/pHash on greyscale) + histogram correlation; groups with a "best copy" pick (largest, colour, no overlays) | Embedding similarity |
| **Weak photos** | Sharpness (variance of Laplacian), exposure (clipped shadows/highlights), resolution, clutter (edge density in the centre); feeds the generator's photo ranking | Face/person detection: subject size and position, "is the band in it" |

Results are stored in `Asset.analysis` (`overlays[]`, `dupGroup`, `quality`), computed once in a **Web Worker** at import.

## Photo fixes

1. **Crop away edge overlays** (default when overlays touch an edge). Lossless apart from the lost area. This is how three of the four BRAILLE screenshots were fixed.
2. **Repair from twin:** when a duplicate without the overlay exists, align it (phase correlation over scale + offset, then refine) and tone-match it (quantile mapping fitted on a ring around the hole). Paste with a feathered mask and matched grain. Proven by hand on BRAILLE (correlation 0.97, seamless).
3. **Inpaint** small interior regions:
   - **v1:** patch-based fill (PatchMatch-style exemplar search) in the worker. Good for texture: walls, shirts, sky.
   - **v2 (AI pack):** MI-GAN or a similar small inpainting model via `onnxruntime-web` (WebGPU, falling back to WASM). Check model licences before bundling.
4. **Brush:** the user paints a mask, then option 2 (if a twin exists) or option 3 runs.

## Transparent logos

1. **Classify the background:** already transparent / flat colour (border pixels uniform) / gradient / textured or photo.
2. **Flat background (most logos):**
   - colour-key in Lab space: alpha = smoothstep of the distance from the background colour, with a tunable softness
   - **decontaminate edges** so there's no black or white halo: C = (C_obs − (1 − α)·BG) / α
   - keep the logo's own colours
3. **Gradient background:** fit a smooth background surface (low-order polynomial over the border/background pixels), then key against it.
4. **Textured/photo background:** segmentation model (BiRefNet/IS-Net-class via ONNX, as in rembg). Shared with Phase 4 person cutouts ("text behind the subject").
5. **Trim** to the content box plus padding. Save as a new PNG asset version ("logo · transparent").
6. **One-colour mode** for layouts: derive the mask from the new alpha. This replaces today's luminance key in `Tint`, giving cleaner edges and support for colourful logos.
7. **Optional vector:** trace single-colour logos to SVG for crisp print sizes, with a permissively licensed tracer (e.g. imagetracerjs). **Avoid** GPL potrace in the bundle.

## Data model changes

```ts
Asset {
  …,
  derivedFrom?: string;            // original asset id (for revert / re-run)
  edits?: {                        // how this version was made (re-runnable)
    crop?: Crop;
    fills?: { box: Crop; method: 'twin' | 'patch' | 'ai'; twinId?: string }[];
    key?: { mode: 'flat' | 'gradient' | 'segment'; bg?: string; softness: number };
  };
  analysis: { …, overlays?: Crop[]; dupGroup?: string; quality?: { sharp: number; exposure: number; score: number } };
}
```

- The show info points at the **cleaned** version; the original stays in the assets folder until it's no longer used.
- Schema bump 4 → 5 (additive; old files just lack the fields).

## Where the code goes

- `src/lib/imaging/` (new):
  - `worker.ts` (Web Worker entry)
  - `detect.ts` (overlays, duplicates, quality)
  - `inpaint.ts` (patch fill, twin repair)
  - `logoKey.ts` (keying, decontamination, trim)
  - `onnx.ts` (optional models)
- Pure maths (alignment, quantile mapping, keying formulas, hashes) in `src/model/imaging/`, so it can be unit-tested without a browser.
- `src/components/CleanPanel.tsx`, plus badges in `ShowDialog.tsx`.
- Models: optional download into the app data folder, loaded on demand. **Decision needed** at milestone 3: bundle in the installer vs first-use download (spec-review 2.3 favours in-process ONNX over a Python sidecar).

## Testing

- **Unit:** synthetic images (photo + drawn bubbles/arrows/tags; logos on flat, gradient and textured backgrounds). Check that detected boxes overlap the truth (IoU), that edges are clean after keying (no halo pixels above a threshold), and that duplicate grouping and alignment recover a known offset and scale.
- **End-to-end:** the BRAILLE screenshots. Auto-clean must match the hand-cleaned `reference/test-shows/braille/clean/` within an SSIM threshold, and the logo must come out transparent with correct trimming.
- **Visual review:** a contact sheet of before/after for every test show in `reference/test-shows/*/output/`.

## Milestones

| | Scope | ML |
|---|---|---|
| **M1** | Screenshot detection (Instagram web, app, story layouts) + crop fix; flat-background logo keying with edge decontamination + trim + transparent PNG asset; duplicate grouping; quality score feeding generator photo ranking; badges + before/after + revert | none |
| **M2** | Interior tag/sticker detection; repair from twin; patch inpainting; brush; gradient logo backgrounds; one-colour mode from alpha | none |
| **M3** | AI pack: inpainting model, text detector, segmentation for textured logo backgrounds and person cutouts (shared with Phase 4) | ONNX (WebGPU/WASM) |

## Risks

- **False positives** could crop or fill real content. Mitigation: always preview, always reversible, and conservative auto-apply (only edge crops and duplicate grouping).
- **App UI keeps changing.** Mitigation: layout templates are data (JSON), easy to update, and the brush is the fallback.
- **Model size and licences.** Mitigation: an optional pack, with a licence check recorded in `spec-review.md` §4 before bundling anything.
- **Speed on big pools** (30+ photos): worker + downscaled analysis copies, with heavy fixes only on demand.
