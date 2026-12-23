# Plan: find every band member, so flyers aren't dropped so easily

Status: **§2.5 built; on by default since 2026-12-15 (the user OK'd the preview). §2.1 in progress. The rest planned.**

§2.1 progress: the user checked 18 of 36 BRAILLE photos in the Faces dialog (2026-12-15). Those picks are the answer key in `member-counts.json`. Of their 53 member/other faces, 19 were drawn by hand, i.e. missed by the detector. The saved project is backed up in `reference/test-shows/braille/user-faces-2026-12-15/`. 2026-12-22: Claude counted the other 18 by eye at full size, so all 36 photos now have a count (90 members). On those 18 (47 members) the detector finds 42 (89%; face counts from the member-count sheets). Missed: both green drummer photos (face dark and turned, old 10, 11), the guitarist hidden by hair behind the singer (12, the only count changed, 1 → 2, and the one for the user to confirm), the IMPERIO guitarist looking up (20), and one punkis member on the metal wall (32). The pose model should be judged on these, plus old 1, 8, 19.

§2.5 as built:
- `softFaces` / `posterSoftFaces` / `setSoftFaces` in `mirror.ts`;
- `coveredBoxArea` in `faceLayout.ts`;
- the poster layout search (`poster.ts`) and `posterHidesUnseenMembers` (`generator.ts`);
- `SOFT=1` in the BRAILLE e2e.

Soft faces apply only to photos whose posters would otherwise be dropped: a first try on every photo moved text on 9 one-person posters (a guitar or drums in the outline) for nothing.

Preview: `output/soft-faces-before-after-1.png`. 6 posters that were held back are now kept (IMPERIO 191/192, punkis 3 233–236), with held-back flyers going from 48 to 42. Nothing else changed. Member-count sheets: `output/member-count-sheet-1/2.png`, with Claude's guesses in `reference/test-shows/braille/member-counts.json` (not yet confirmed).

The user said: "don't drop those that easily, plan a better way to detect faces". This was about BRAILLE 233–236 (punkis 3 posters), dropped because only 2 of 5 faces were found (`posterHidesUnseenMembers`).

Related:
- `on-hold-plan.md` §2: YuNet evaluated 2026-11-22, no gain on the 26 photos of that time.
- `edge-faces-plan.md`: faces at a mirrored edge.
- `band-faces-plan.md`: the user marks faces by hand.
- `design-rules.md` §4.

## 1. What fails today

| Photo | Members | Faces found | Why missed |
|---|---:|---:|---|
| punkis 3 | 5 | 2 | dim, a member **looking down** (no face visible), small faces in a busy frame |
| punkis 2 (collage) | 3+ | 2 | a face at the **edge** of a torn-paper cut-out |
| dependientes | 2 | 1 | the guitarist's **hair over his face** |
| punkis 4 (1), imperio (1/2), 6 others | 1–5 | 0 | stage light, motion, profile |
| IMPERIO-the 4 | 4 | 11 | the opposite problem: **crowd** faces counted as members |

- The detector is UltraFace RFB-320. It sees the whole photo at 320×240, with two downscales plus a contrast-stretched retry, at `MIN_SCORE = 0.75`.
- A face model can never find **a member whose face isn't visible** (looking down, back of the head, hair). For those we need **heads / people**, not faces.

## 2. The approach: three layers, cheapest first, all measured

### 2.1 Measure first: a member count per photo (ground truth)
- Label every BRAILLE photo (38) with its **member count**, plus head boxes where easy. Start from a contact sheet, and have the user confirm.
- Each step below gets a **recall** score (members found / members) and a **false-face** count on this set.
- Nothing ships without a clear gain and no new false faces on posters.
- Script: extend `face-models-2026-11-22/yunet_eval.py`, or a new `tests/e2e/faces-eval.e2e.mjs` that runs the app's own detector.

### 2.2 Layer 1: look closer with the same detector (no new model)
- **Tiles:** run UltraFace on overlapping 2×2 tiles (and 3×3 for photos over 2000 px), each scaled to 320×240, so small faces are 2–3× bigger. Merge with the full-photo pass (NMS).
- **Edge strips:** the same trick on the 4 edges (`edge-faces-plan.md` §2.1).
- Cost: about 5–9 detector runs per photo instead of 3, roughly +300–600 ms per photo in the worker pool (native ONNX on desktop is ~4× faster).
- Expected: small and edge faces (punkis 2's cut-out, punkis 3's back row).

### 2.3 Layer 2: a second face model only for hard photos
- **YuNet** (OpenCV Zoo, 0.3 MB, MIT, better on small, side and tilted faces). Run it only when layer 1 leaves the photo "unsure": the band outline has bodies with no face over them (`facelessShare ≥ 0.3`), or no face at all.
- Re-run the 2026-11-22 evaluation on today's 38 photos plus the tiles. Keep it only if recall rises without false faces.

### 2.4 Layer 3: people and heads, not faces (members looking down, hair, backs)
- A **multi-person pose model** gives, per person, nose, eyes, ears and shoulders even when the face isn't visible. Candidates tested 2026-12-22 (§2.4a): MoveNet MultiPose Lightning finds too few; **RTMO-s, 8-bit (10.5 MB)** finds 84 of 86 members.
- From the keypoints, each person gets a **head box** (from ears/eyes/nose; when looking down, from the shoulders up), tagged `analysis.heads`.
- Heads without a face over them count as **members whose face isn't visible**:
  - crops must keep them (like faces);
  - text must not cover them (like faces);
  - mirrors hide their copies.
- This is what would keep punkis 3's posters: the member looking down becomes a head box, the poster's text avoids it, and nothing is dropped.
- It also answers the crowd problem (IMPERIO): the **band** is the people at the front with big heads, while the crowd heads are small and behind. Paired with the Faces dialog.

#### 2.4a Test outside the app (2026-12-22)
Script and picture sheets: `reference/test-shows/braille/output/pose-heads-2026-12-22/` (`pose_eval.py`, `pose_tune.py`, `*-sheet-1/2.png`, `pose-eval.json`). All 36 BRAILLE photos, scored against `member-counts.json` (86 members without the IMPERIO crowd photo). CPU, onnxruntime 1.31 in Python, Windows ARM64.

| Model | File | Members found | Extra heads | Per photo (1 thread) | Memory |
|---|---|---|---|---|---|
| MoveNet MultiPose Lightning (Xenova ONNX, Apache-2.0) | 19 MB | 58/86 (67%) | 1 | 56 ms | — |
| MoveNet, 8-bit copy | 5 MB | 0 (broken) | — | 80 ms | — |
| RTMO-s body7 (OpenMMLab, Apache-2.0), score ≥ 0.5 | 40 MB | 84/86 (98%) | 5 | 0.8–1.0 s (4 threads 0.41–0.46 s) | +130 MB |
| **RTMO-s, 8-bit copy made here** (`quantize_dynamic`, QUInt8), score ≥ 0.3 | **10.5 MB** | **84/86 (98%)** | 5 | 0.31–0.58 s (4 threads 0.27–0.30 s) | +80 MB |

- Head box: from nose/eyes/ears (score ≥ 0.3), or above the shoulders when none show; duplicate heads (≥ 50% overlap) dropped.
- Every RTMO head box lands on a real head. The "extra heads" are real people who aren't members: the people behind the punkis bench (4) and the hat-covered punkis member the user didn't mark (1). The IMPERIO crowd gives 14 heads (crowd, as expected).
- Found where faces fail: old 1 and 8 (hair over the face), 10 (green drummer), 13 (head back), 19 (IMPERIO drummer in smoke), 20 (IMPERIO guitarist looking up), 32 (punkis metal wall), and the drummer **and** guitarist in old 7 (`braille-live-full-stage-purple`, the cut-drummer weak spot).
- Still missed: old 11 (green drummer close-up, barely lit) and the guitarist behind the singer in old 12.
- MoveNet is fast but misses a third of the members; MultiPose Lightning has no better ONNX copy.
- License to note: the weights are Apache-2.0, but body7 includes research-only datasets (AI Challenger, MPII, …). A COCO-only RTMO-s exists but has no ready ONNX file (would need an mmpose export).
- In the app it would run once per photo at import, like faces (results saved in the project). Estimate for 38 photos: about 12–20 s in one web worker, a few seconds spread over the worker pool, faster natively (Rust `ort`, A/B against the web path).

#### 2.4c Built into the app (user OK, 2026-12-22: "build in the 8-bit RTMO-s")
- **Model:** `public/models/rtmo-s-int8.onnx` (10.5 MB) + `rtmo-LICENSE.txt` (Apache-2.0, notes the 8-bit change); listed in About.
- **Finding heads:** `lib/pose.ts` + `lib/poseWorker.ts` (web: a pool of up to 2 CPU workers). Started with the subject masks when photos are added in Show details (`prefetchHeads`), awaited by `ensureHeads` in `actions.ts` before flyers are built, saved as `analysis.heads` (`docs/file-format.md`). Same setting as the masks ("Find the band"). `_mirrors` copies get the heads moved like their faces; when the user picks a photo's faces, the copies drop their heads.
- **Desktop native path:** `ai_rtmo` / `ai_release_pose` in `src-tauri/src/ai.rs`; the worker draws the input picture, so both paths start from the same pixels. Behind `rustAb.nativeHeads` (off until `scripts/bench/check.mjs` shows identical heads and ≥ 5% faster; `u0b-native-identity.mjs` compares every head box).
- **Which heads count:** `model/heads.ts` `extraHeads`: heads with no detected face over them (members, crowd, the user's "other" faces, edge faces), at least 60% of the main faces' median width (half the biggest head when no face was found). None on photos whose faces the user picked.
- **Where they're used** (only with the head switch on, `setHeads`, off until the user OKs the before/after flyers): `memberFaces` adds them, so crops keep them, mirrors hide their copies, the faceless-share and soft-face rules see fewer faceless members; text, tape, the lineup strip and the poster's face check use `facesWithHeads`.
- **Rule tuned on the app's own heads** (2026-12-22): heads are saved with their score; only sure ones (≥ 0.5) can be members (a railing behind punkis night jump scored 0.2–0.3 and became a "member"), and size is compared with the heads that have a face over them (≥ 40%), so a member further back stays and crowd heads don't.
- **Before/after on BRAILLE** (`output/heads-before-after-2026-12-22/sheet-1…10.png`, `heads_compare.py`; runs `heads-none` = no head search, `heads-off`, `heads-on`, each 36 photos; layouts compared, not pixels, since grain and mirror-blur seeds come from each import's new photo ids):
  - Heads found but switch off: **all 337 flyers unchanged** (none vs off).
  - Switch on: 50 flyers change and 10 are new (347 vs 337; 21 skipped instead of 27), all from 8 photos: the two full-stage photos (posters now show singer, drummer and guitarist; 4 new zoomed-in posters), photos with no face found (guitarist blue light and leg up, singer head back, IMPERIO drummer in smoke and guitarist fists up: logos and text move off the head; 6 new lineup strips), punkis night jump (small crop shifts). House and night layouts move by a few pixels.
  - To check with the user: the new lineup strip of the blue-light guitarist (only hair shows) and of the IMPERIO drummer (mirrored smoke); the zoomed-in full-stage-purple poster cuts the guitarist at the right edge.
  - Time: about 1.0–1.6 s per photo in each of 2 web workers. First 24 cards 28.3 s vs 18.5 s without the head search (generating waits for the heads). Photo import itself unchanged (9.8 s vs 8.5 s; heads start after it). The native path (A/B pending) should cut most of that wait.
- **Switched on** (user, 2026-12-22: "yes, switch on, drop the faceless lineup strips"). Members found only as heads count as "no face found" for the narrow-strip rule (`cropCutReason`), so the 6 new lineup strips of faceless photos are gone again. BRAILLE `heads-default-2026-12-22`: 341 flyers, identical to the heads-on run minus those 6.
- **Tests:** `src/model/__tests__/heads.test.ts`; Rust `pose_tensor_pads_and_swaps_channels`, `rtmo_runs_natively`; BRAILLE e2e checks every photo has heads (`HEADS=1` lets layouts use them) and writes `heads.json`.

### 2.4b Ask the user before anything is dropped (user, 2026-12-14)
- Before a photo or flyer is dropped for a face reason, the user is asked to mark the band members' faces (`band-faces-plan.md` §3.3b: a "Check faces" bar after the first batch, then the Faces dialog photo by photo).
- The automatic layers here mean fewer photos reach that question. The question is the backstop, so nothing is lost silently.

### 2.5 Until then: don't drop, avoid (replaces the current rule)
- Replace `posterHidesUnseenMembers` (drop the poster) with: the parts of the band outline that have no face over them (the `facelessShare` cells) count as **soft faces** in the poster's layout search.
- Text avoids them like faces, at lower priority. The poster is only dropped when no layout clears them, the same as a real face today.
- This could ship first and on its own (small, model-only). It keeps most punkis 3 posters with the lineup off the bottom member.

## 3. Order and size
1. **§2.5 soft faces, no more dropping:** about half a day. Before/after sheets on punkis 3 / IMPERIO.
2. **§2.1 labels and measurement:** about half a day; the user confirms the member counts.
3. **§2.2 tiles + edges:** about a day. Measure; ship if better.
4. **§2.4 pose / heads:** 2–3 days (model, worker, analysis field, crops/text/mirror wiring, migration-free optional field). Measure; ship if better.
5. **§2.3 YuNet:** only if 3–4 still leave clear misses.
6. Desktop: the new models also go through the native ONNX path (`src-tauri/src/ai.rs`, DirectML / CPU), like the other four.

Every step: preview sheets first, then wiring after the user's OK (the project's working rule).

## 4. Questions for the user
Answered 2026-12-14 ("recommended" for 1–3):
1. Start with **§2.5** (stop dropping; keep text off the faceless parts of the band) right away? **User: yes.**
2. Can you **confirm the member count per BRAILLE photo** from a contact sheet I make? **User: yes.**
3. Is the **pose model (heads)** OK to add? About 9 MB in the installer and ~100–200 ms per photo at import. It's the only way to "see" members looking down. **User: yes.**
4. **User (2026-12-18): mark crowd photos by hand for now; work it out later, "maybe detect instruments and who is carrying those".** An idea to test against the marked photos: people holding a guitar, bass, sticks or microphone are the band. It needs an object model that knows instruments (licence and size to check), and helps stage photos, not posed ones without instruments. The question was: should the IMPERIO-style crowd case (many small faces behind the band) also be handled by the pose step, i.e. members = the big people in front? Or leave that to the Faces dialog?
