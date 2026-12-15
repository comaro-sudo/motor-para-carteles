# Plan: the engine keeps learning from the faces the user picks

Status: **built (2026-12-14), steps 1–4.** All 4 questions were answered "yes" by the user. The engine learns from the Faces dialog: labels, a member guess, detector sensitivity, and the same people across a show's photos.
1. Recognise the same members across a show's photos with local face fingerprints (kept on this PC, per show): **yes**.
2. Learn across shows (member-guess weights and detector sensitivity; numbers only, no images or fingerprints), on by default with a Reset in About: **yes**.
3. Apply a learned guess automatically after 5 confirmations (pre-marked in the dialog before that): **yes**.
4. The BRAILLE photos the user marks become the first training examples: **yes**.

**Step 1 built (2026-12-14): every Faces-dialog save is recorded as labelled examples.**
- `src/model/faceLabels.ts` (pure): `labelFaces(asset, detected, members, others)` gives every box its label, where it came from, the engine's own guess and some simple facts.
  - Labels: member / other / notFace.
  - Source: detected / drawn.
  - Facts (`FaceFeatures`): `relSize`, `inMask`, `cx`, `cy`, `edge`, `faceCount`.
- The project keeps `analysis.detectedFaces` (the detector's boxes, from the first change) and `analysis.faceLabels`.
- This PC keeps a learned list: `src/lib/faceLearning.ts`, local storage key `flyer-engine.face-labels`, one entry per photo (by `analysis.hash`), at most 2000 photos. That's the same place brand kits live, instead of the `learned/faces.json` file first planned. It's still local, with box numbers only.
- About → "What the engine has learned" shows the counts (faces, members, other faces, removed boxes, missed faces, corrected guesses) and a **Reset** button.
- Tests: `faceLabels.test.ts`, plus the BRAILLE e2e ("face choices recorded for learning").
**Step 2 built (2026-12-14): the learned member guess, switched on by itself once it's better.**
- `src/model/memberModel.ts` (pure): a logistic regression over 7 inputs from `FaceFeatures`, trained by plain gradient descent (deterministic).
  - `fitMemberModel` checks it photo by photo: each photo is predicted by a model trained on the other photos, and compared with the built-in rules' guess on the same faces.
  - `active` only with ≥ **5 photos** and ≥ **30 faces**, and when it beats the rules by ≥ 2 points.
- `memberFaces` uses it when active; the user's own picks (`facesManual`) still always win. The Faces dialog's pre-marked guess comes from `memberFaces`, so learned guesses show up there too.
- `lib/faceLearning.ts` refits it at start-up and after every save or Reset.
- About shows its status: "still using the built-in rules (now N photos)", or its score vs the rules.
- Q3 ("automatic after 5 confirmations") is covered by the activation rule. The guess takes over only after enough checked photos, and only if it beat the rules on them.
- Tests: `memberModel.test.ts`. With 8 synthetic shows (band in front, crowd behind) the rules score 40% and the learned guess > 90%; it switches on and keeps only the band, stays off with < 5 photos, and manual faces win.
- **It needs real labels:** nothing changes for BRAILLE until the user checks 5+ photos in "Band faces…".
**Step 3 built (2026-12-14): detector sensitivity learned from the user's corrections.**
- The detector passes now keep every candidate down to a score of **0.5** (same model runs). Faces are those at the threshold (0.75 by default; the stricter retry pass keeps its +0.05).
  - `lib/faceDetect.ts` `detectFacesAndCandidates` + native path, the worker and `faces.ts` `detectFacesFull`.
  - The near misses are stored as `analysis.faceCandidates`.
- **Verified unchanged:** BRAILLE detects exactly the same faces on all 38 photos as before; 92 candidates kept.
- Labels carry the detector's score (`FaceLabel.score`): a drawn face with a score was a near miss; a removed box with a high score was a false face.
- `fitFaceThreshold` (pure, `memberModel.ts`) picks the threshold in 0.6–0.85 that makes the fewest mistakes on the user's corrected photos. It moves only after **5 corrections** and only when strictly better.
  - `lib/faceLearning.ts` refits it with the member guess; **new imports** use it (`learnedFaceThreshold`).
  - About shows it.
- **Promising on BRAILLE:** the near misses include two of punkis 3's three missing members (the one looking down at 0.74, the middle one at 0.67) and the dark guitarist's face (758964596, 0.62). IMPERIO's near misses are small crowd faces. Once the user draws such faces in, the learned threshold drops to about 0.65.
- Not built: the "switch on tiled / edge passes" part (needs `face-detection-plan.md` §2.2 first). Photos already imported keep their faces; the new threshold applies to photos added afterwards.
- Tests: `memberModel.test.ts` (near misses lower it, removed sure boxes raise it, needs evidence).
**Step 4: feasibility test done (2026-12-14), not built yet.**
- **Licence and size:** SFace (OpenCV Zoo) is **Apache-2.0**.
  - Full model 38.7 MB; int8 9.9 MB (zoo accuracy 99.40% vs 99.32%).
  - The block-quantized int8bq file needs its weights fed as inputs, so it can't be used as is.
  - An open opencv_zoo issue (#189) questions the plain int8 file. It worked here.
- **Test:** every detected face in the 38 BRAILLE photos (76 faces). Crops were simple squares around the UltraFace box, **not aligned** (UltraFace gives no eye/mouth points), then fingerprinted and grouped with average linkage at similarity 0.45. Scratch script; contact sheets were looked at.
- **Result: it works for most people.**
  - The four WhatsApp members are each found across all 3 photos.
  - The curly-haired Punkis member across 5 photos; the red-haired member; the glasses member across the punkis 4 photos.
  - Mistakes: one or two mixed groups (different people with glasses, different singers under stage light), a non-face group (a hand, the "PUNKIS" beanie), and a crowd face joining a member.
  - int8 performs about the same as full size; slightly more "glasses" mix-ups.
- **Note:** BRAILLE has photos of **several bands**, so recognition works per person (member identities), not per band.
- **Better accuracy needs alignment.** A face detector that also gives the 5 eye/nose/mouth points (YuNet, MIT, 0.3 MB, already evaluated 2026-11-22 as a detector) would let each crop be lined up before fingerprinting. That should remove most look-alike mix-ups.
- **User (2026-12-14): the small int8 SFace (9.9 MB) + YuNet alignment** (recommended).
- **Aligned test (2026-12-14):**
  - For each UltraFace box, a 2.5× square region goes to YuNet (`face_detection_yunet_2023mar.onnx`, 0.23 MB, MIT; input 1×3×640×640 BGR; outputs cls/obj/bbox/kps at strides 8/16/32).
  - Score = √(cls·obj) > 0.5; the detection nearest the centre gives 5 points.
  - A least-squares similarity transform (Umeyama) lines them up with the ArcFace 112×112 template, then SFace int8 fingerprints the crop.
  - The decoding and alignment were written with plain numpy (no OpenCV install), as the prototype for the TypeScript version.
- **Result:** 74 of 76 faces aligned.
  - Different people now score much lower against each other (median similarity 0.14 instead of 0.27; 90th percentile 0.28 instead of 0.43), while the same person still scores high (top 1%: 0.56).
  - Groups at 0.45 are clean for nearly every member: each WhatsApp member separately, the curly-haired, dark-haired, glasses and red-haired Punkis members across 3–5 photos each, and the long-haired band across 3 photos.
  - Left: one group of magenta stage-lit faces (lighting, not people), one pair that is probably two different men with caps and glasses, one non-face pair.
  - Good enough for guesses the user confirms.
**Step 4 built (2026-12-14): the same people recognised across a show's photos.**
- **Models:** `public/models/face_detection_yunet_2023mar.onnx` (MIT) and `face_recognition_sface_2021dec_int8.onnx` (Apache-2.0), with licences in `public/models/` and About. About +10 MB in the installer.
- **`src/lib/faceIds.ts` `computeFaceIds`:**
  - **one YuNet run on the whole photo** (letterboxed to 640) gives each face's 5 points, by the nose falling inside the face box;
  - a close-up YuNet run (2.5× square) only for faces too small in that view (< 48 px); otherwise a plain square crop;
  - a 2-D least-squares similarity transform (`similarity2d`) lines the face up with the 112×112 template on a canvas, then SFace gives 128 numbers.
  - Per-face YuNet runs at import first made import ~5× slower (faces 110 s summed); the whole-photo pass plus background running fixed that.
- **When:** in the face workers (`faceWorker.ts` fingerprint job, `faces.ts` `fingerprintFaces`), in the background after the first batch (`actions.backfillFaceIds`), so import and the first flyers are as fast as before. Faces drawn by hand get theirs on save (`ensureFaceIds`); older projects get theirs when the Faces dialog opens.
- **Stored** per photo as `analysis.faceIds` (`{ box, id }[]`, int8 base64, 172 characters each), in the project only.
- **`src/model/faceIds.ts` (pure):**
  - `knownPeople` = the faces the user labelled in checked photos;
  - `identityGuess` = the best match ≥ 0.45 from another photo;
  - `memberFaces` applies matches by itself once `auto` is on: after 5 kept pre-marked guesses, counted in local storage (`flyer-engine.face-id-kept`), reset with About → Reset.
- **Faces dialog:** on an unchecked photo, a face that looks like someone marked elsewhere comes pre-marked the same way, labelled "= …<photo>". Keeping it counts towards the 5.
- **Tests:**
  - `faceIds.test.ts` (round trip, same / different person, known people, guesses never from their own photo, `memberFaces` only when auto);
  - the BRAILLE e2e: all 25 photos with faces fingerprinted in about 25 s in the background, **all 12 WhatsApp faces matched to the same person in another photo**.
  - Screenshot: `output/faces-dialog-same-people-2026-12-14.png`. After the user checks one WhatsApp photo, the next one shows all 4 members pre-marked.
- **Not yet:** the desktop's native ONNX path for these two models (the web workers work in the desktop app too); fingerprints for the near-miss candidates.

**Original build notes:**
  - `public/models/` (+ licences in About): YuNet + SFace int8.
  - A worker computes one fingerprint per face at import (and for older projects when the Faces dialog opens), stored per photo as `analysis.faceIds` (128 numbers, quantised to int8 and base64 in the `.flyer`; local only).
  - In the Faces dialog, faces matching a member the user marked elsewhere in the show come pre-marked green ("same person as in <photo>"), and faces matching a marked "other" come pre-marked grey.
  - In the engine (`memberFaces`), these matches apply automatically once the user has kept 5 such pre-marked guesses (Q3).
  - Desktop: the same models through the native ONNX path later; the web worker works everywhere first.

The user said: "the engine should keep learning from the user, what faces he/she selects. plan that".

Builds on the Faces dialog (built 2026-12-14, `band-faces-plan.md`) and `face-detection-plan.md`.

## 1. What the user's picks tell us
Every save in the Faces dialog (or "Mark faces…") is a labelled example:

| User action | What it teaches |
|---|---|
| A detected face left **green** | the detector + member guess were right |
| A detected face switched to **grey** (other) | this kind of face is crowd / poster, so the member guess was wrong |
| A grey guess switched to **green** | a member the guess threw out (e.g. a member further back) |
| A box **drawn** by hand | a face the detector **missed** (and where: edge, small, dark, profile, looking down) |
| A box **removed** (✕) | a false face (pattern, poster, a knee) |

Today these only fix that one photo. The plan makes them improve the next photos and the next shows.

## 2. Three things to learn, cheapest first
### 2.1 Same show: recognise the members (biggest win)
- After the user marks the members in 1–2 photos, the engine knows **who the band is**.
- A small face-recognition model turns each face into a fingerprint (an embedding, 128 numbers). In the other photos of the show, faces that match a marked member are members; faces that match nobody are crowd.
- Candidate: **SFace** (OpenCV Zoo, Apache-2.0, ~37 MB; or its int8 version, ~10 MB). Licence and ONNX size to verify. InsightFace / ArcFace weights are non-commercial, so they're ruled out.
- When it matters: IMPERIO-style crowd photos, and posters / collages where the same 4–5 people appear.
- Kept **local and per show** (in the `.flyer`, as `analysis.faceIds`): fingerprints never leave the PC, and they're deleted with the project.

### 2.2 Every show: a better "member or other" guess
- Today `memberFaces` uses fixed rules: in the band outline, size 0.5–2× of a member, same height, 15% size floor.
- Replace the fixed numbers with a **small scored model** (logistic regression, a few weights) on simple facts about each face:
  - size vs the biggest face;
  - share inside the band outline;
  - height in the photo;
  - sharpness around it;
  - distance to the nearest member;
  - the detector's score.
- It starts with the current rules as its weights. Every saved Faces dialog adds labelled faces, and the weights are refitted (milliseconds).
- It replaces the rules **only when it beats them** on the labelled faces held out for checking. The user can reset it.
- Stored in the app data folder (`learned/faces.json`): numbers about boxes only, **no images, no fingerprints**.

### 2.3 Every show: tune the detector to the user's photos
- Faces the user draws are compared with what the detector almost found (its raw candidates under `MIN_SCORE` 0.75):
  - if drawn faces keep matching candidates at 0.6–0.75, lower the bar a little (never under 0.6);
  - if removed boxes keep scoring 0.75–0.8, raise it.
- Drawn faces in a pattern (mostly at edges, mostly small) switch on the tiled / edge passes (`face-detection-plan.md` §2.2) for every photo.
- Stored in `learned/faces.json`, and visible in About → "What the engine has learned" with a **Reset** button.

## 3. How it shows up for the user
- **Pre-marked, not silent:** in the Faces dialog, learned guesses come already set, with a small "learned" mark ("matches Punkis' singer"). The user confirms with Save. Only after a guess has been confirmed several times in a row (e.g. 5) is it applied without asking.
- **Fewer questions:** with 2.1 and 2.2, "ask before dropping" (§3.3b) shows up for fewer photos as the show goes on.
- **"Teach from this photo":** saving a photo whose faces the engine guessed wrong offers "Apply to the other photos of this show?", which re-checks them with the new knowledge.

## 4. Measuring
- The BRAILLE member counts (`face-detection-plan.md` §2.1) plus the user's saved Faces dialogs are the test set.
- Each step reports: members found, crowd/poster faces wrongly kept, faces still missed, and how many flyers are held back / dropped.
- A step ships only if all of these improve.

## 5. Order and size
1. **Log the labels:** each Faces dialog save records the before/after box lists, kept in the project (`analysis.faceLabels`) and in `learned/faces.json`. About half a day.
2. **2.2 member guess model:** 1 day, plus a preview on BRAILLE.
3. **2.3 detector tuning:** half a day, after a few shows' worth of labels.
4. **2.1 member recognition (SFace):** 2–3 days (model, worker, native ONNX path, dialog marks), plus a preview.
5. Docs: `design-rules.md`, `file-format.md` (new optional fields), About dialog licences.

## 6. Questions for the user
1. **Recognise the same members across photos** (face fingerprints, kept only on this PC, per show)? Recommended: **yes**. It's the biggest win and stays local.
2. Should learning **across shows** (the member-guess weights and detector sensitivity, no images or fingerprints) be on by default, with a Reset in About? Recommended: **yes**.
3. Apply learned guesses **automatically after 5 confirmations**, or **always ask** (pre-marked in the dialog)? Recommended: **auto after 5**.
4. Should the BRAILLE photos you mark become the first training examples?
