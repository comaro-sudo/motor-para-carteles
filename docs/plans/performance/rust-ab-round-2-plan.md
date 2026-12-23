# Plan: Rust A/B, round 2 (what else to port, how to measure it, how to keep the fastest)

Status (2026-12-23): **R0 and R1 done (SFace native, identical, 4.75×); R3 measured: native pose not identical (4 of 39 photos), stays web (check 2026-12-23, `bench/results/2026-12-23-arm64-check.json`); R4 low value (native import analysis 36/38); R6 moot (native thumbnails off, render workers since 2026-12-18); R2, R5, R7 not started, each waits for its trigger (`todo.md` → Later).** Planned 2026-12-15; the user asked: "plan what can be ported to rust, plan A/B speed tests, plan to keep the fastest".

Round 1 (stages A–D, 2026-12-12/13) is in `rust-ab-plan.md`, `rust-ab-stage-b-onnx.md`, `rust-ab-stage-c-renderer.md` and `rust-ab-stage-d-plan.md`. This round covers what changed since then. The engine grew a face pipeline, mirror guards, soft faces and face learning, all in TypeScript, and more of that work is planned.

## 1. Where things stand

**Already decided by measurement (round 1), with switches in `src/lib/rustAb.ts`:**

| Switch | Default | Why |
|---|---|---|
| `wasm` (cut-out, patch fill) | on | 1.6–15× faster, pixel-identical |
| `wasmGrit` (grain, paper, folds) | off | WASM slower than V8 (0.60–0.74×) |
| `nativeImport` (decode, resize, analysis) | off | 0.65×: WebView2's GPU decode overlaps the face workers |
| `nativeMirror` (`_mirrors` images) | off | 0.26×. Mostly unused now: the virtual 3×3 mirror (`mirrorPad`) replaced the images |
| `nativeRgbPdf` | on | same speed, one PDF writer for RGB and CMYK |
| `nativeAi` (u2netp, UltraFace, OCR, inpaint) | on | 1.1–4.7× |
| `nativeThumbs` (gallery thumbnails) | on | 6.4× |
| `wasmClean` (logo keying) | on | 9–13× |
| `nativeExport` (full-size PNG export) | on | 4× |

**New since round 1 that still runs only in TypeScript / the webview:**
- **Face models:**
  - YuNet (5 face points, for lining faces up);
  - SFace int8 (face fingerprints, about 1 s per photo in background workers; 25 BRAILLE photos took about 24 s on a busy machine).

  Both run in `onnxruntime-web` only, not in `ai.rs`.
- **More face detection, planned and multiplying model runs:**
  - edge strips: +4 UltraFace runs per photo (`edge-faces-plan.md`);
  - tiles: +5–9 runs (`face-detection-plan.md` §2.2);
  - a pose model (§2.4).
- **Hiding mirrored faces** (`mirrorFaces`):
  - Rust in `flyer-imaging`, used by native thumbnails and export;
  - the Konva editor and the Konva fallback use the TS version. No WASM build.
- **Batch building (the generator) got heavier:**
  - the guarded 3×3 mirror search;
  - the joined/column lineup choice;
  - soft faces (the poster tries more layouts);
  - face-reason checks per flyer.

  The last build-time measurement (about 2.2 s for 802 flyers) is from before all of this.

## 2. Candidates, ranked

~~Rule for building a new port: only where a felt wait could get at least 2× faster.~~ Replaced 2026-12-15 by the user's standing rule (§4): every computing function is ported and A/B'd; the table below is the order.

| # | Candidate | What moves to Rust | Expected gain | Effort | Switch |
|---|---|---|---|---|---|
| **R0** | **Measure first** | Nothing. Time every stage of a BRAILLE session, from import to first batch to export (§3), to find where the seconds go now | Tells us which of R1–R7 matter | ½ day | — |
| **R1** | **YuNet + SFace native** | Add both models to `ai.rs` (CPU, DirectML if it helps). Alignment (`similarity2d`) stays TS or moves along | SFace backfill: about 3–5× (UltraFace gained 1.1×, the bigger models 2.6–4.7×) | 1 day | `nativeFaceIds` |
| **R2** | **Batched detector runs** (edge strips, tiles) | One IPC call per photo runs all strips/tiles as a batch in Rust, instead of 5–13 separate web inferences | Grows with the number of runs; likely 2–4× on that step | ½ day on top of the feature | `nativeFaceBatch` |
| **R3** | **Pose model** (when §2.4 is built) | Built on both paths from the start (shared pre/post-processing in TS, inference in ORT web vs `ort`) | Like u2netp: 2–4× | +½ day over a web-only build | joins `nativeAi` |
| **R4** | **Whole photo import in Rust, v2** | Decode once in Rust, then run analysis + all face models there, with no pixels crossing IPC | Unknown. It lost (0.65×) when only decode/resize moved. With 3–4 models per photo now, keeping pixels in Rust may win | 1–2 days; needs `analysis-parity-plan.md` | `nativeImport` (re-test) |
| **R5** | **Generator hot spots** | First profile the batch build. If one pure function dominates, try in this order: (a) a better algorithm in TS; (b) the batch split across web workers; (c) that function in WASM. A full Rust generator stays parked (`rust-someday-plan.md`) | Unknown until R0 | ½–2 days | `generatorWorkers` / `wasmLayout` |
| **R6** | **Fewer Konva fallbacks in native thumbnails/export** | Teach `thumbs.rs` what still falls back (arc text, tape, SVG logos…). Count the fallbacks on BRAILLE first | Each fallback costs a Konva render (about 50 ms per thumbnail) | ½–1 day | inside `nativeThumbs` / `nativeExport` |
| **R7** | **`mirrorFaces` in WASM** for the editor and the Konva fallback | Export the existing Rust kernel to WASM | Probably small: it runs per editor redraw on a few face boxes. Build only if R0 shows it over 50 ms per redraw | 2 h | `wasmMirrorFaces` |

**Never port:** the React UI, the Zustand stores, the interactive Konva editor, and the small model logic. That covers face labels, the member model fit (milliseconds), the geometry helpers and the text copy. Two copies of those would cost more than they save.

## 3. The A/B speed tests

Extend the existing harness (`src/lib/rustAb.ts` + `scripts/bench/bench-rust-ab.mjs`, inside the release `flyer-engine.exe`). Every track runs A (TypeScript / webview) and B (Rust / WASM) on the same app binary and the same data.

**Workloads (BRAILLE, 36 photos):**

| Workload | What's timed |
|---|---|
| W1 Import | Folder import to "all photos analysed", including subject masks and faces |
| W2 Fingerprints | `backfillFaceIds` on all photos (R1) |
| W3 First batch | Show submit → first 24 cards, and → all cards (generator + thumbnails, split) |
| W4 Generate more | One "Generate more" batch |
| W5 Export | 24 starred flyers → PNGs on disk |
| W6 Editor | Open a mirrored poster, drag a text block: redraw time (R7) |
| W7 Detector batch | Edge strips + tiles on all photos (R2, once built) |

**How each run is done:**
- On a **quiet machine**. Round-1 numbers taken while the PC was busy, such as the joined-lineup timing while a game was being decompiled, are marked and re-taken.
- Median of 5 runs, with a cold first run recorded separately.
- Also recorded: peak RAM (webview + Rust process) and installer size change.
- Windows ARM64 (this PC). Windows x64 too when a machine is available, since a winner on one may lose on the other.

**Parity gate:** a path can only win if its output matches, **identically wherever the output is stored or decides something** (user, 2026-12-15).
- Pixels: identical FNV checksums.
- Face boxes: IoU ≥ 0.98, and the same count.
- Landmarks: within 1 px.
- Fingerprints: cosine ≥ 0.999 against the web path, and the same people grouped on BRAILLE.
- Masks: mean difference under 0.02.
- Flyers: the same recipes and the same elements.

**Output:**
- The md tables in this file, as in round 1.
- A machine-readable `bench/results/<date>-<arch>.json`: per track, time A, time B, RAM, parity, machine, quiet yes/no.

## 4. Keeping the fastest

**Standing rule (user, 2026-12-15): "always port functions to rust, a/b the two, keep the fastest one if both have the same outputs".** This replaces the "only build a port if it could be ≥ 2× on a felt wait" rule in §2:
- Every computing function gets a Rust version (native or WASM) behind a switch, and is A/B'd.
- The faster path is the default when its outputs are identical.
- The UI, the stores and the Konva editor are out of scope.

In practice, still ordered by where the time goes (R0), so the biggest waits come first.


1. **The default is the measured winner, per platform.**
   - `rustAb.ts` gets its defaults from a small table keyed by OS + CPU arch (ARM64 today, x64 when measured).
   - Whichever path wins, flyers come out identical (the parity gate), so switching never changes what the user gets.
2. **Switching rule for paths that already exist on both sides:**
   - switch the default on a **repeatable gain of ≥ 5%** with parity (interleaved runs, every B run faster than A's best, re-confirmed; user 2026-12-15, `rust-ui-port-plan.md` §3; replaces the earlier fixed 1.2×);
   - below that, keep the current default, so a 5% noise swing never flips it.

   (The stricter ≥ 2× rule is for deciding whether to *build* a port, §2.)
3. **A check, not memory.** `node scripts/bench/bench-rust-ab.mjs --check` re-runs the tracks and fails when a default is no longer the winner by the rule above. It's run:
   - before a release;
   - after any change to a measured path (a new model, a new template feature, a new imaging kernel);
   - when the WebView2 or `ort` version changes.
4. **Losers stay switchable, within reason.**
   - A losing path stays behind its switch (the user kept Phase 2 this way on 2026-12-13) while it costs nothing to maintain.
   - If it loses **two rounds in a row and** would need work to keep up with new features, propose deleting it, and the user decides.
   - Candidate today: `nativeMirror`, since `_mirrors` images are mostly replaced by the virtual mirror.
5. **GPU or CPU at runtime.** For the ONNX models only, the app may pick DirectML or CPU per machine. It already falls back to CPU when DirectML fails. A short first-run calibration (a few inferences each, cached) would also pick the faster one on machines where DirectML is slower. Both give the same results within the parity gate. Question 3.
6. **New features are born measurable.** A new heavy step (an image kernel, a model) gets its switch and a bench workload when it's built. The tile and pose detection are the next ones (R2, R3).

## 4b. R0 results (2026-12-15)

**Setup:**
- Release exe rebuilt the same day (soft faces on), Windows ARM64.
- `node scripts/bench/bench-session.mjs`, median of 3 fresh launches; raw data in `bench/results/2026-12-15-arm64-session.json`.
- **The PC must be really idle, with no other copy of the app open.** A first set of runs, made while the user's own copy of the app was open, was much slower: thumbnails 9.6 s, export 2.3 s. That looked like regressions, and it wasn't. Those numbers are discarded.

| Step | Median | Note |
|---|---:|---|
| App start | 3.1 s | |
| W1 folder → show dialog ready | **13.3 s** | Per-photo sums across workers: faces 11.4–12.2 s, decode 4.7–5.0 s, resize 3.9–4.1 s, analysis 2.0 s |
| W3 submit → first 24 cards | 3.0 s | |
| W3 submit → all ~345 cards | **8.1 s** | Build 1.9 s, thumbnails 5.5 s (about 16 ms each; Stage C measured 7.9 ms in a bare call) |
| W2 face fingerprints, after the batch | **18.3 s** (15.5–18.3) | 26 photos |
| W4 Generate more (12) | 0.6 s | Fine |
| W5 export 24 full-size PNGs | 0.6 s | 0 Konva fallbacks (Stage D: 0.39 s) |
| RAM (app + webview) | about 3.1 GB | |

**What this says:**
1. **Faces are the biggest cost.** They take 11–12 s of worker time during import, and then fingerprints add 15–18 s after the batch: the longest wait in the session. R1 (YuNet + SFace native) comes first.
2. **Thumbnails** (5.5 s for about 345) are the second wait. About 2× the Stage C per-thumbnail time, probably batch overhead (uploads, IPC, the mirror and face-hiding steps). Worth a per-step profile, but no regression.
3. **Export and the generator are fine** (0.6 s; 1.9 s for about 345 flyers). R5 drops down.
4. **RAM of about 3 GB is high.** Check what holds it (full-size bitmaps, the thumbnail cache, the ONNX sessions).

## 4c. R1 results (2026-12-15): SFace native, identical output, 4.75×

**User rule (2026-12-15): "they also have to have the same outputs".** A/B means speed **and** identical results, not just close ones. The parity gate in §3 is tightened accordingly: identical bytes wherever the output is stored (fingerprints, pixels, recipes).

**Benchmark:**
- `node scripts/bench/bench-face-ids.mjs`, inside the release exe.
- 27 BRAILLE photos with faces, 85 faces, the app's own order (one photo after another).
- Median of 3 runs; raw data in `bench/results/2026-12-15-arm64-face-ids.json`.

| Try | Web (YuNet + SFace in a face worker) | Native | Speed | Same fingerprints |
|---|---:|---:|---:|---|
| 1. YuNet + SFace both native (main thread prepares pixels) | 26.4 s | 7.8 s | 3.39× | **7 of 85** (rest: cosine ≥ 0.992, int8 off by ≤ 4) → not allowed |
| 2. **YuNet + alignment in the worker, SFace native** | 29.1 s | **6.1 s** | **4.75×** | **85 of 85, byte for byte** → kept, `nativeFaceIds: true` |

**Why try 1 differed** (`diag-face-ids.mjs`, since deleted, each step on identical input):
- **Canvas:** the same in a worker and on the main thread (85/85).
- **SFace:** native = web exactly (float difference 0, 85/85).
- **YuNet:** native differs from web in the last digits, at most 6e-6 on the raw outputs and 7e-5 px on the face points. That moves the alignment by a hair, which changes the 112×112 crop.
  - It doesn't depend on threads or graph optimization: all 8 combinations of 1/12 threads × optimization 0–3 give the same native numbers.
  - The cause is ORT's different CPU kernels (native NEON vs WebAssembly), which no setting can make identical.

**Session after R1** (`bench-session.mjs`, median of 3; the session JSON now holds these runs, and the R0 numbers are the table in §4b):

| Step | R0 | After R1 |
|---|---:|---:|
| W2 fingerprints, waiting after the batch | 18.3 s | **0.35 s** (done in the background while the batch builds) |
| W1 folder ready | 13.3 s | 13.4 s |
| W3 all cards | 8.1 s | 9.2 s |
| W5 export 24 | 0.6 s | 0.7 s |
| RAM | 3.1 GB | 3.3 GB |

W3 and RAM moved a little. The background fingerprinting now overlaps the batch, and one copy of SFace runs in Rust next to the face workers. Neither W3 nor RAM is a fingerprint step; it's re-checked in the memory work.

So YuNet (one run per photo) stays on the web path, and SFace (one run per face, most of the time) runs in Rust on exactly the worker's pixels.
- `ai_yunet` stays in `ai.rs` for diagnosis. It's unused by the app.
- **Code:** `alignedFaces` / `computeFaceIds` (`faceIds.ts`), the `align` worker job (`faceWorker.ts`), `fingerprintFaces` (`faces.ts`), and `ai_sface` / `ai_yunet` (`ai.rs`).

## 5. Order (updated after R0)
1. R1: YuNet + SFace native.
2. Profile the thumbnail batch per step (`thumbs.rs` + IPC).
3. R4: re-test native import (the face models dominate it).
4. Look into the RAM.
5. R6, R2/R3, R7 as before. R5 only if a later run shows the build growing.

## 5a. Order as first planned
1. **R0:** time a full BRAILLE session (W1–W6) on a quiet machine. Update this plan with where the time goes.
2. **R1:** YuNet + SFace native (clear, cheap, measured the same way as Stage B).
3. **R6:** count and remove Konva fallbacks.
4. **R5**, if R0 shows the batch build is a felt wait.
5. **R4:** re-test full native import once R1 is in (the models are the reason it might win now).
6. **R2 / R3:** together with the tiles/edge and pose features (`face-detection-plan.md`, `edge-faces-plan.md`).
7. **R7:** only if W6 shows a slow redraw.
8. The `--check` mode and per-platform defaults (§4) come with R0, so every later step is decided by them.

## 6. Questions for the user (answered 2026-12-15)
1. **Quiet machine:** **User: "now".** R0 is run on 2026-12-15.
2. **An x64 PC:** **User: not right now.** ARM64 only; the per-platform table has one row for now.
3. **GPU/CPU calibration at first run (§4.5):** **User: not yet.** DirectML with a CPU fallback, as today.
4. **Deleting losers (§4.4):** **User: OK.** Propose removal after two lost rounds; the user decides each time.
