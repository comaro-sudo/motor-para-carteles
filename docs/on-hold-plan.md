# Plan: the on-hold items

Status: **planned 2026-11-22, not started.** Each item has a trigger (when it becomes worth doing), the approach, the steps, the tests, and what "done" means. Order below = the order I would pick them up if triggered.

| Item | Trigger | Size |
|---|---|---|
| 1. Faster face detection | **Already close to triggered**: see the 2026-11-22 measurement | ~1 day |
| 2. Second face model | Users keep using "Mark faces…" on photos the detector missed | ~1 day |
| 3. CMYK PDF | A print shop rejects the RGB PDF | 2–3 days |
| 4. Plastic-wrap texture | The user asks for it after seeing samples | ½ day for samples, ½ day to ship |

---

## 1. Faster face detection — **done 2026-11-22**
**Result.** Step 0 showed the masks were *not* the cause: faces took 4.7–5.2 s with masks off too. The detector itself takes ~60 ms per photo (measured alone, warm); the 2.7 s "slowest photo" was the BRAILLE logo (`481227572…`), uploaded right after the photos and waiting behind the dialog's work on the main thread. Fix: the detector (unchanged, `faceDetect.ts`) runs in a pool of 1–3 workers (`faces.ts`, `faceWorker.ts`), and imports run `FACE_WORKERS + 1` photos at once (`mapLimit`, order kept). **Wall clock for the 25-photo upload: 4.9 s / 4.7 s → 3.0 s.** A separate pool instead of the subject pool: faces must run even when masks are off. The plan below is kept for the record.

**Where things stand.** UltraFace-320 runs on the main thread, WASM, 1 thread (`src/lib/faces.ts`), once per photo at import. Details and the two options: `face-threads-plan.md`.

**New measurements (2026-11-22, BRAILLE e2e, two runs):** 27 photos import in 13.5 s / 6.1 s, of which **faces take 9.3 s / 5.1 s** (slowest photo 2.9 s both times). On 2026-11-21 it was 2.3 s for 26 photos. The likely cause is contention: since subject masks went on by default, the mask workers start on the same photos at the same moment (`prefetchSubjects`) and compete for the CPU (WASM fallback workers) or the main thread (bitmap decoding). **Not yet verified.** Faces are now the largest part of import.

**Step 0 — find the cause first (1–2 h).** Run the BRAILLE import with `NO_SUBJECT=1` and compare the `faces` time in the e2e log. If it falls back to ~2–3 s, contention is the cause and step 1 should also schedule the two jobs, not only move faces off the main thread.

**Step 1 — faces in the worker pool (option A of `face-threads-plan.md`, updated).** Since 2026-11-21 there is a worker pool for u2netp (`lib/subject.ts`, `subjectWorker.ts`: WebGPU first, else 2–4 CPU workers). Reuse it instead of building a second pool:
- Each subject worker also loads UltraFace (1.2 MB, plain WASM session, CPU even when masks use WebGPU, since GPU set-up costs more than this model's work).
- One job per photo returns `{ faces, grid, mask }`: the bitmap is decoded once, and faces and mask never compete for the same photo.
- `faces.ts` keeps its three passes (direct, stepped downscale, contrast-stretch retry), moved into the worker unchanged.
- Import: photos go to the pool concurrently (limit = pool size); asset order stays the file order.
- Remove the outdated `public/ort/` mention in `face-threads-plan.md` (the runtime is bundled by Vite since 2026-11-22).

**Tests.** Unit: unchanged face results on the fixtures (same boxes within rounding, pool vs old path). E2E: BRAILLE import log before/after; desktop e2e "face detection works" still passes; offline guard green.

**Done when** BRAILLE faces take ≤ 3 s with masks on, and every existing face test passes.

---

## 2. Second face model — **evaluated 2026-11-22, not adopted**
**Result.** YuNet (2023mar, 0.23 MB, MIT) on the 26 BRAILLE photos vs the UltraFace faces saved in `braille.flyer` (script and sheets in `reference/test-shows/braille/output/face-models-2026-11-22/`): at score 0.6, UltraFace 48 faces, YuNet 47, **0 faces only YuNet found**. At 0.4: 3 YuNet-only boxes — 2 real but tiny (singer and drummer in a wide stage shot, below the size the layouts care about) and 1 false (a pink-lit shirt). Faces neither found are really hidden (hood, hair, backs). Nothing to gain on this show; revisit with a show whose photos the detector visibly misses, using the same script. The plan below is kept for that.

**Why.** UltraFace misses faces in dim light, profiles, and faces half covered by hands or a microphone. "Mark faces…" (editor) is the manual fix. A missed face is the one case where text can cover a face.

**Trigger.** Hand-marked faces keep showing up. Count them locally: `analysis.facesManual` is already saved per photo, so the BRAILLE log can print "n photos with hand-marked faces".

**Candidates (licence first):**
| Model | Size | Licence | Notes |
|---|---|---|---|
| **YuNet** (OpenCV Zoo, 2023mar) | 0.3 MB | MIT | Good on small and side faces; fast. **First choice.** |
| BlazeFace short/full range (MediaPipe) | 0.2–1 MB | Apache-2.0 | Tuned for selfies; weaker on stage photos |
| SCRFD / RetinaFace (InsightFace) | 1–17 MB | Non-commercial weights | **Ruled out** |

**Approach.** Run the second model only where it can help:
- photos where UltraFace finds **no** face but the subject mask shows people (`analysis.subject` has a confident blob), and
- photos where UltraFace's faces cover less of the subject than expected (one face for a 4-person blob).

Merge with non-maximum suppression (IoU 0.4); keep `memberFaces` filtering (wall posters) on the merged list. Never replace hand-marked faces (`facesManual`).

**Steps.** Make a "hard faces" fixture set (10–15 BRAILLE/reference photos with known faces: dim, profile, mic in front) with expected boxes. Measure recall of UltraFace alone and with YuNet as the second pass. Ship only if recall improves clearly with no new false faces on posters.

**Tests.** The new fixture set as a unit/e2e benchmark; the random-faces property test stays green; BRAILLE "0 flyers cover a face".

---

## 3. CMYK PDF — **built 2026-11-22**
**As built.** Editor → Export PDF ▾ → "CMYK PDF" / "Print profile…" (desktop only). `src-tauri/src/print.rs`: the flyer PNG (300 dpi) → LittleCMS (`lcms2` crate, MIT; relative colorimetric + black-point compensation) → PDF/X-1a:2003 (PDF 1.4, DeviceCMYK image, Flate; the profile embedded as `OutputIntent`; TrimBox/BleedBox; crop marks in K only; Info with `GTS_PDFXVersion`, `Trapped /False`; document ID). Profile: the user's `.icc`/`.icm` (checked to be CMYK, copied into the app's config folder, only its name crosses IPC), else **Windows' own `RSWOP.icm`** (US Web Coated SWOP, on every Windows; nothing bundled). The ECI FOGRA39 profile was not bundled: its download needs the terms accepted in a browser. The export reports the total ink (99.5th percentile) and warns above 320%. Tests: Rust (white = no ink, black within SWOP's limit, red = M+Y, transparent = paper, RGB profiles rejected, PDF/X keys and xref offsets, A5 trim 148 × 210 mm); desktop e2e (real export via `FLYER_E2E_SAVE_DIR`); opened in PyMuPDF (DeviceCMYK image, OutputIntents, boxes). **Not done:** a formal PDF/X-1a check in Acrobat Preflight (not available here) — worth one check by the print shop. The plan below is kept for the record.

**Today.** "Export PDF" writes RGB at 300 dpi with TrimBox/BleedBox and crop marks (`model/pdf.ts`). Most shops' RIPs convert RGB themselves; the export message says so.

**Why it is not trivial.** A browser canvas is RGB only, so the conversion has to happen in Rust. And "CMYK" only means something together with a profile (the shop's press and paper).

**Approach (Rust side, `src-tauri/src/print.rs`):**
1. The webview renders the flyer PNG at 300 dpi (as now) and sends the bytes plus the chosen profile *name* (never a path; the profile file is picked through a Rust dialog and remembered by name).
2. Colour conversion with **LittleCMS** (`lcms2` crate, MIT): sRGB → the output profile, relative colorimetric intent with black-point compensation.
3. Profile: **ask the user for their shop's `.icc`** ("Print profile…" in Settings). Offer a free default: ECI **ISO Coated v2 (FOGRA39)** for Europe and Latin America; the ECI profiles may be redistributed. GRACoL/SWOP (US) profiles come from the shop or Idealliance and are not bundled.
4. PDF/X-1a output from `pdf.ts`'s writer, extended: DeviceCMYK image (JPEG CMYK or Flate), an `OutputIntent` with the ICC profile embedded, `GTS_PDFXVersion (PDF/X-1a:2003)`, document ID, trapped key, no transparency (the flyer is one flattened image).
5. Ink limit: check total area coverage (TAC) against the profile's limit (e.g. 300–330%) and report it.

**Known limits.** The text is part of the image, so small black text becomes 4-colour black (rich black), which can show colour fringes if plates misregister. The fix would be vector text: a much bigger job, only if a shop complains.

**Tests.** Rust unit tests: known sRGB colours → CMYK within ΔE 2 of LittleCMS's own `transicc` output; PDF structure (OutputIntent present, boxes, X-1a keys). Manual check: open in Acrobat Preflight ("PDF/X-1a compliance"), or send it to the shop that asked. The ARM64 build of `lcms2` (C code via `cc`) must be checked with `npm run release`.

---

## 4. Plastic-wrap texture — **rejected by the user 2026-11-22** ("didn't like any wrap", all three strengths); the effect code was removed, the samples stay in the output folder
Samples: `reference/test-shows/braille/output/wrap-samples-2026-11-22/` (4 flyers × original / light / medium / strong; `WRAP=1 node tests/e2e/run.mjs grit-samples`). Effect: `wrap()` in `model/effects/experimental.ts` (not in the app). First try (blobby wrinkles + refraction) was dropped before showing: the refraction tore letter edges. The kept version: long thin creases along a seeded diagonal, bright edge / soft shadow per crease, one broad sheen band, no refraction. If wanted: steps 3 below.

**What.** The shiny, wrinkled cellophane look over a flyer, as on some punk and hardcore posters. Low value until the user wants it, so: **samples first**, like the grit finishes (the user picks or rejects).

**Approach (procedural, no image files, fits the Finish system):**
- A height field from ridged noise (3–4 octaves, seeded like the other finishes).
- Normals from the height field; one light direction. A specular highlight map (thin bright creases) plus a soft shading map.
- Blend over the **whole flyer** (not only the photo): screen for highlights at 15–30%, multiply for shading at 5–10%, plus a 1–2 px refraction offset along the creases.
- Where: a flyer-level `finish` would need a top layer in `render.ts` after all elements (today finishes are per photo). Keep it as a separate `overlay` on the doc, so per-photo grain still works.
- Cost: one full-size pass; expect about the paper + folds cost (~+300 ms per export, +100 ms per thumbnail; see the WebGL2 note in `grit-effects-plan.md`).

**Steps.** 1) A samples script like `grit-samples.e2e.mjs`: 4 BRAILLE flyers × 2–3 strengths into `output/wrap-samples-<date>/`. 2) User decision. 3) If yes: Inspector "Overlay: plastic wrap", ◐ Variations entry, unit test for determinism (same seed, same pixels), and the samples check in the e2e.
