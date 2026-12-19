# Plan: bring the app's memory down (about 3 GB after a BRAILLE batch)

Status: **measured, free fixes built 2026-12-15 (§5b). The user accepted the 2.4–2.5 GB peak (2026-12-18), so the tight mode (§7) is not built.** The user asked to plan this after R0 of `rust-ab-round-2-plan.md`. There, the release exe used about 3.1 GB (the exe plus all its WebView2 processes) after importing BRAILLE (36 photos) and building the first batch (about 345 flyers). It stayed about the same after export.

Rule for every change here: **no slower.** `scripts/bench/bench-session.mjs` must not get more than 5% slower on any step, and flyers stay identical.

## 1. Where the memory probably is (to be measured, §2)

| Suspect | Where | Rough size on BRAILLE | Why it stays |
|---|---|---:|---|
| **Decoded full-size photos** | `images` map in `src/lib/assets.ts` (one `HTMLImageElement` per photo, kept for the whole session) | 36 × about 10–20 MB decoded ≈ **0.4–0.7 GB** | Never released; needed only by the editor, the Konva fallback, analysis and fingerprints |
| **Mirrored crops** | `mirror3x3Cache` in `src/canvas/attrs.ts` (a canvas per photo × size × crop) | Unknown, grows with every mirrored flyer drawn by Konva | No limit; lives as long as the photo's image |
| **Web workers with ONNX Runtime** | Face workers (1–3, `faces.ts`), subject, AI, repair workers | Each holds its own WASM heap (often 100–300 MB) plus models (UltraFace, YuNet, SFace ≈ 11 MB) | WASM heaps grow and never shrink; the workers live forever. On the desktop most inference is native, so some of these may be idle |
| **The original files** | `blobs` map (`assets.ts`) | About 36 × 1–3 MB ≈ 0.1 GB | Needed (save, export, re-decode) |
| **Thumbnails** | Store `thumbs` (data URLs) + the `<img>` decodes in the gallery | About 345 × 30 KB + decoded 320 px images ≈ 0.1–0.2 GB | Shown in the gallery |
| **Rust thumbnail cache** | `thumbs.rs` `assets` (720 px RGBA per photo) | 36 × about 2.7 MB ≈ 0.1 GB | Kept for later batches |
| **Native ONNX sessions** | `ai.rs` (u2netp on DirectML, UltraFace, OCR/inpaint when used) | 0.1–0.3 GB, plus GPU memory | Kept after first use |
| **WebView2 itself** | Browser, renderer, GPU and utility processes | 0.3–0.5 GB base | — |

## 2. Measure first
Extend `scripts/bench/bench-session.mjs` with a memory report at each checkpoint:
- **Checkpoints:** after start, after import, after the first batch, after fingerprints, after export, and after 30 s idle plus a forced GC.
- **Per process:**
  - the Rust exe;
  - each WebView2 process by type (browser, renderer, GPU, utility), from the process tree plus its command line.
- **Inside the page,** through the DevTools protocol:
  - JS heap of the page and of **each worker** (`Runtime.getHeapUsage` on every target);
  - DOM/canvas counts (`Memory.getDOMCounters`);
  - the sizes of the app's own maps (`blobs`, `images`, `mirror3x3Cache` entries, `thumbs`), read through `window.__flyer`.
- **Rust side:** the bytes in `thumbs.rs` caches, and which ONNX sessions are loaded (a small debug command).
- **Output:** a table in this plan and `bench/results/<date>-<arch>-memory.json`.

Then rank §1 by measured size and fix the biggest first.

## 3. Fixes, cheapest first (each measured before/after, kept only if it saves ≥ 100 MB and passes the no-slower rule)
- **M1. Don't keep every full-size photo decoded.** Keep the `Blob`s, and decode on demand into a small LRU (e.g. the 6 most recent), so the editor and export stay quick. Analysis and fingerprints already run at import or in the background, then let go.
- **M2. Limit the mirrored-crop cache.** An LRU per session (e.g. 24 canvases), or no cache for gallery-size renders (native thumbnails already draw those).
- **M3. Close idle workers.** Shut down face/subject/AI workers 30 s after their queue empties, and start them again when needed. On the desktop:
  - don't start the face-fingerprint workers at all once R1 (native YuNet + SFace) is on;
  - don't start web ONNX workers for models that run natively.
- **M4. Smaller Rust thumbnail cache.** Cache at the size thumbnails need (about 480 px instead of 720), or keep the cached photos compressed and decode per batch.
- **M5. Native ONNX sessions.** Drop the sessions of rarely used models (OCR, inpaint) after use. Keep UltraFace, u2netp and the new face models, which every import needs.
- **M6. Gallery thumbnails.** Store them as `Blob` URLs instead of base64 data URLs (about 25% smaller, and no big strings in the store).

## 4. Keeping it down
- `bench-session.mjs` records RAM at every checkpoint (§2), and the `--check` mode of `rust-ab-round-2-plan.md` §4 also fails when memory after the first batch grows over 20% against the last saved result.
- **Target:** under about 1.5 GB after the BRAILLE first batch, set once §2 shows what's fixed and what's WebView2's own.

## 5. Order
1. §2 measurement (½ day).
2. The biggest one or two of M1–M6 by measured size (½–1 day each). Re-measure after each.
3. Add the memory gate to `--check`.

## 5b. Measured (2026-12-15, §2) and the free fixes

**Tool:** `node scripts/bench/memory-report.mjs` (release exe, BRAILLE). It reports private memory per process kind, JS heaps of the page and each worker, and the app's caches; `FLAGS='{…}'` compares switch settings. Raw data in `bench/results/2026-12-15-arm64-memory.json` and `bench/tmp/`.

**Before the fixes:**

| Checkpoint | Total | GPU process | Renderer | Rust exe | Decoded photos | Mirror canvases |
|---|---:|---:|---:|---:|---:|---:|
| Start | 0.27 GB | 0.15 | 0.05 | 0.01 | – | – |
| Folder imported | 2.2–2.3 GB | 1.2–1.4 | 0.86 | 0.01 | – | – |
| First batch | 2.4–2.5 GB | 1.46–1.54 | 0.8 | 0.06 | 374 MB | 27 = 100 MB |
| Idle 30 s + GC | 1.5–1.8 GB | 0.74–1.0 | 0.63 | 0.06 | 374 MB | 100 MB |

**Findings:**
- The **web workers** hold most of it: three face workers plus the WebGPU mask worker, each with ONNX Runtime and its models. They never closed. Their JS heaps are small (under 25 MB); the weight is WebAssembly memory (in the renderer) and the mask worker's GPU buffers (in the GPU process).
- Masks in Rust (`nativeMasks`) don't help: GPU −0.4 GB, but the Rust exe +0.7 GB (DirectML).
- The mirror cache (100 MB) and the thumbnails (35 MB of strings) are small.
- Decoded photos (374 MB) are only the third biggest.

**Free fixes (no output change, no speed cost), built:**
- **M3, idle workers close** after 20 s with nothing to do (`faces.ts`, `subject.ts`); they restart on the next job.
- **Canvases freed right after use** (`releaseCanvas` in `canvas2d.ts`):
  - the import's full-size analysis canvas and resize canvas;
  - Konva's layer and filter canvases after each render (`draw.ts`);
  - the rendered canvas after encoding (`render.ts`).

  Chromium otherwise keeps their memory until garbage collection.

**After:**

| Checkpoint | Before | After |
|---|---:|---:|
| Folder imported | 2.2–2.3 GB | 2.55 GB |
| First batch | 2.4–2.5 GB | 2.43 GB |
| **Idle 30 s** | 1.5–1.8 GB | **0.67 GB** (GPU process 0.22, renderer 0.31, no workers) |

- **Speed** (`bench-session.mjs`, median of 3): every step within ±5% of before. First batch 19.5 s vs 19.7 s, thumbnails 6.7 s vs 7.0 s, import 8.5 s vs 8.3 s.
- **Left:** the **peak during import and the first batch (about 2.4–2.5 GB)**, when all workers are busy. The steady state is well under the 1.5 GB target. Options for the tight mode (§7) on PCs under 16 GB: fewer face workers (1 instead of 3), photos decoded on demand. Whether the peak needs it on an 8 GB laptop is the user's call.

## 5c. With the Rust outlines (2026-12-18)
`memory-report.mjs`, rebuilt exe, private memory:

| Checkpoint | Web outlines (§5b) | Rust outlines |
|---|---:|---:|
| Folder imported | 2.55 GB | 2.34 GB |
| First batch | 2.43 GB | **1.77 GB** |
| Idle 30 s | 0.67 GB | 0.76 GB |

The model's 0.7 GB in the exe is released after 20 s idle (683 → 66 MB), as intended. Speed, plugged in (2 runs; a third stopped with an error not looked into): first 24 flyers 13.5 → **3.4 s**, whole batch 19.5 → **9.3–9.7 s**. Folder import 8.5 → 9.4–10.0 s, with the extra face searches.

**Since 2026-12-18 thumbnails are drawn in 3 workers:** first batch 2.4–2.6 GB, idle 1.2 GB (`rust-ui-port-plan.md` §4e).

**Idle memory fixed, 2026-12-19.** Two leftovers in the page: the face fingerprints decoded photos into a cache kept for the whole session (about 300 MB for 29 photos), and the face search left its half-size copies to garbage collection. Both are now freed right after use. Release exe, 4 runs:

| Checkpoint | Total |
|---|---:|
| Folder ready | 2.16–2.53 GB |
| First batch | 1.99–2.21 GB |
| Idle 30 s | 0.61–1.16 GB (the graphics process is still giving memory back) |
| Idle 60 s | **0.58–0.61 GB** |

Found faces are the same for 38 of 38 photos, and all 88 fingerprints are identical. `PROBE=1` makes `memory-report.mjs` also measure after 60 s.

## 6. Questions for the user (answered 2026-12-15)
1. **Target:** **User: it must run on an 8 GB laptop.** On such a laptop, Windows and a browser already use about 3–4 GB, so the app should stay at **about 1.5 GB or less** for a BRAILLE-size show (36 photos, about 350 flyers).
2. **Trade-off** (the editor up to about 0.15 s slower the first time a photo opens): **User: OK, but not on a PC with great specs.** So the savings that cost speed only kick in when the machine needs them (§7).

## 7. Adapt to the machine (from answer 2)
- **Find the PC's RAM.**
  - At start, Rust reports the total and free physical memory (a small command; Windows `GlobalMemoryStatusEx`, or the `sysinfo` crate for the later macOS/Linux ports).
  - `navigator.deviceMemory` can't be used: WebView2 reports at most 8.
- **Two modes, chosen at start:**
  - **Plenty (16 GB or more):** keep today's speed-first behaviour, i.e. every photo decoded and caches unlimited. Only the free fixes apply: closing idle workers and not starting web models the desktop runs natively (M3), smaller thumbnail strings (M6), dropping rarely used ONNX sessions (M5). None of these slows anything.
  - **Tight (under 16 GB, e.g. the 8 GB laptop):** also M1 (decode on demand, LRU of about 6 photos), M2 (mirrored-crop LRU) and M4 (smaller Rust thumbnail cache). These trade up to about 0.15 s on first open for memory.
- **A safety net in both modes.** If free memory drops low during a session (checked between batches), switch to the tight caches on the fly.
- **Tests:**
  - `bench-session.mjs` runs in both modes (a `MEM_MODE=tight|plenty` override);
  - the "no slower" rule (§0) applies to *plenty* mode;
  - *tight* mode must meet the 1.5 GB target.

## 8. Next
- §2 measurement first, then the free fixes (M3, M5, M6) for every machine.
- Then the tight mode (M1, M2, M4), with before/after numbers in both modes.
