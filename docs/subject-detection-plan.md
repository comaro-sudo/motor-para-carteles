# Plan: subject detection

Status: **planned 2026-11-21, not built.** User decision 2026-11-21: the installer may grow by **up to ~50 MB**, so prefer a model that finds people and instruments and can be reused for background removal. Still run the comparison spike first. TODO "Next up" item 6 (Phase 4).

## On by default, faster (2026-11-22, user: "on by default, do the 3 options together")
- **Web Workers** (`lib/subjectWorker.ts`, pool in `lib/subject.ts`): the first worker tries **WebGPU**; if it works it does every photo, otherwise 2–4 CPU workers (WASM, 1 thread each) share them. No COOP/COEP headers needed.
- **Starts early:** masks start in the background as soon as photos are added in Show details (folder or drop); Generate waits only for unfinished ones, so flyers stay deterministic.
- **Measured:** WebGPU ~160–175 ms per photo after a ~0.7 s warm-up, in headless Edge and in the desktop app (WebView2) on this PC (was ~2 s per photo on one CPU thread). BRAILLE (27 photos): whole batch 14.6 s (10.2 s without masks), first cards 7.6 s. The CPU fallback gives the same mask as the GPU (mean difference 0 on the test photo).
- The WebGPU-capable runtime (`ort-wasm-simd-threaded.asyncify.wasm`, 28.7 MB, ~7 MB compressed) is bundled by Vite next to the worker; the old `public/ort/` copy is gone (it shipped the faces runtime twice).
- Show details: "Find the band's shape" is ticked by default (`show.findSubject !== false`); `NO_SUBJECT=1` turns it off in the BRAILLE e2e.

## Result (2026-11-21)
**Spike** (Python, 27 BRAILLE photos): u2netp 4.6 MB, ~100 ms/photo; silueta 44 MB, ~240 ms, not better (lost the drummer); MODNet 26 MB, ~200 ms, people only (no instruments) and it also picks the faces on wall posters. **Chosen: u2netp** (Apache-2.0): people + instruments, smallest, fastest. No model separates wall posters from the band (they are salient too), so problem 2 is **not** solved by the mask.

**In the app** (WASM, 1 thread) u2netp takes **~2 s per photo** (52.6 s for 27 photos), far over the +5 s budget. So:
- it is **off by default**: Show details → "Find the band's shape in each photo"; when on, masks are made while generating (with progress), not at import, and stored in `analysis.subject` (24 × 32 grid);
- it is used for **text placement**: among the first 6 face-safe poster layouts, the one whose text/logo covers clearly less of the band (< 70% of the first) wins. BRAILLE new photos: 8 of 16 posters changed; e.g. the logo moves from the members' bodies to the sky above them; 0 faces covered;
- the **clutter score** (busy background outside the mask) did not calibrate: textured backgrounds (city, walls) max it out just like the cluttered drummer shot. It exists (`clutterOf`) but is **not applied** to photo weights.

**Next:** faster inference (worker pool or threads: `face-threads-plan.md`; or WebGPU for this model only) would allow it on by default; a better clutter signal; poster-face filtering needs something other than saliency (e.g. faces inside a flat rectangle).

## Why (problems it would fix)
1. **Clutter:** a sharp photo full of posters and gear (the BRAILLE drummer shot) ranks as well as a clean band photo, and the lineup strip keeps picking it.
2. **Faces that aren't members:** faces printed on wall posters count as members, so the drummer photo switches to `_mirrors` for no reason (BRAILLE 323/325).
3. **Text placement:** text avoids faces but not bodies, guitars or the drum kit. "Text behind the subject" and cutout layouts need a subject mask.

## What to detect
A **subject mask**: which pixels are the band (people + their instruments) versus background. This is computed once per photo at import, like faces, and stored small: a 48×64 grid of 0–1 coverage (the same idea as the brightness grid), so `.flyer` files stay small and the model stays pure.

## Model options (all run offline, in the app, like UltraFace)
| Option | Size | Speed (CPU, per photo) | Notes |
|---|---|---|---|
| Person segmentation, small (e.g. a MediaPipe-style selfie/person segmenter exported to ONNX) | ~0.5–3 MB | fast | People only, no instruments. Good for 1–3 |
| Salient-object detection (U²-Net small / IS-Net-small class) | ~5–45 MB | medium | "What stands out": people + instruments; also gives the cutout mask for Phase 4 |
| General background removal (the same model as the Phase 4 cutouts) | 40–180 MB | slow on CPU | Best masks; heavy. The GPU plan (todo §Performance step 3) applies here |

**Recommendation:** start with a **small salient-object model** (one model serves clutter, text placement and future cutouts). Check its licence before choosing (MIT/Apache only; record it in About, as for UltraFace). Keep the CPU/WASM path; consider WebGPU only for this heavy model, with CPU fallback (see `todo.md` §Performance).

## How each problem uses it
1. **Clutter score** = how much of the photo is subject versus busy background: subject coverage plus edge density outside the mask. It feeds `photoWeight` (generator choices) and `scoreVariant` ("Best first"). The lineup strip skips photos whose subject doesn't fill a wide strip.
2. **Member faces** = faces inside the subject mask. Poster faces (outside it, or much smaller and flat) are dropped before `facesFit` and the face-avoidance checks.
3. **Text placement:** templates treat the subject mask like faces but softer. Text prefers boxes with low subject coverage; it never covers faces, and avoids bodies when an equally good spot exists.

## Steps
1. **Spike** (no app changes): run 2–3 candidate models on the 26 BRAILLE photos with a Python script (reference only, git-ignored). Compare masks on contact sheets and time them. Pick one.
2. Integrate as `src/lib/subject.ts` (onnxruntime-web WASM, model in `public/models/`). Detection runs at import after faces. Store `analysis.subject` (grid). Assets imported before this get it computed on open (in the background, cached in the project on save).
3. Pure functions in `src/model/`: `clutterScore`, `memberFaces`, `subjectCoverage(rect)`. Unit tests with synthetic grids.
4. Wire into the generator (weights), the gallery (ranking), the `_mirrors` decision and the poster's text placement.
5. Check: the BRAILLE e2e shows the drummer shot ranked low, 323/325 no longer mirrored, 0 faces covered, and the import time increase logged (budget: < +5 s for 26 photos).

## Risks
- Model size grows the installer (today 7.7 MB). A 45 MB model is acceptable but should be justified by the spike.
- Stage lighting and dark photos make masks worse; dark stage photos should be in the spike set.
