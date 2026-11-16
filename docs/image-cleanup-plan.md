# Plan: Image Clean-up (photos) and Transparent Logos

**Status: planned, not built** (requested 2026-11-15). Tasks are mirrored in `todo.md` → "Image clean-up".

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
