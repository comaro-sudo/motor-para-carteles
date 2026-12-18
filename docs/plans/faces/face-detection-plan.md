# Plan: find every band member, so flyers aren't dropped so easily

Status: **§2.5 built; on by default since 2026-12-15 (the user OK'd the preview). §2.1 in progress. The rest planned.**

§2.1 progress: the user checked 18 of 36 BRAILLE photos in the Faces dialog (2026-12-15). Those picks are the answer key in `member-counts.json`. Of their 53 member/other faces, 19 were drawn by hand, i.e. missed by the detector. The saved project is backed up in `reference/test-shows/braille/user-faces-2026-12-15/`.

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
- A **multi-person pose model** gives, per person, nose, eyes, ears and shoulders even when the face isn't visible. Candidate: **MoveNet MultiPose Lightning** (Apache-2.0, ~9 MB, up to 6 people; licence and ONNX export to verify).
- From the keypoints, each person gets a **head box** (from ears/eyes/nose; when looking down, from the shoulders up), tagged `analysis.heads`.
- Heads without a face over them count as **members whose face isn't visible**:
  - crops must keep them (like faces);
  - text must not cover them (like faces);
  - mirrors hide their copies.
- This is what would keep punkis 3's posters: the member looking down becomes a head box, the poster's text avoids it, and nothing is dropped.
- It also answers the crowd problem (IMPERIO): the **band** is the people at the front with big heads, while the crowd heads are small and behind. Paired with the Faces dialog.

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
