# Plan: Pick the band's real faces in the interface

Status: **built 2026-12-14 (core): the Faces dialog, members vs other faces, and "ask before dropping" (§3.3b).** Learning from the user's picks: `face-learning-plan.md`.

**What was built:**
- `src/components/FacesDialog.tsx`:
  - the dialog: whole photo; green members / grey dashed others; click to switch; drag to add; hover ✕ to remove; All / None; queue with Previous / Skip / Save-and-next; why the flyers were held back;
  - `HeldBackBar`: "N photos may be missing band members (M flyers held back). Check their faces?" with Check faces / Skip them, then a "Check faces (N)" chip.
- **Entry points:** gallery card → photo menu → "Band faces…"; editor Inspector → "Band faces…"; the bar.
- **Model:**
  - `PhotoAnalysis.otherFaces`;
  - `memberFaces` trusts `facesManual`;
  - `cropCutReason` / `faceDropReason` give the reason; the guessing rules are off for photos the user checked;
  - mirrors also hide copies of `otherFaces`.
- **Batch:** the first batch holds face-related drops in `heldBack` (runtime). `setFaces(id, members, others)` rebuilds them; "Generate more" drops them as before.
- **Tests:**
  - unit tests in `mirrorGuards.test.ts` (manual faces);
  - the BRAILLE e2e: 48 flyers of 13 photos held back, bar → dialog with the reason → Save brought the 4 flyers of the first photo back.
  - Screenshot: `output/faces-dialog-2026-12-14.png`.
- **Built 2026-12-14 (second pass):**
  - **"Check faces" tag** (§3.3): `facesUnsure(asset)` in `mirror.ts` gives a reason. The reasons:
    - more than 6 faces (a crowd?);
    - faces taken for a poster or the crowd;
    - face sizes more than 4× apart;
    - most of the band faceless;
    - a band outline with no face.

    Photos the user checked are never tagged. The gallery shows "Check faces (N)" once there's no held-back bar, covering tagged and held-back photos together, and the dialog says "Worth checking: <reason>". BRAILLE: 13 of 36 photos tagged (IMPERIO's crowd, punkis 3, dependientes, the photos with no face found, two with mixed face sizes). punkis 2 isn't tagged: its missed member is at the edge, outside the band outline (`edge-faces-plan.md`).
  - **Held-back flyers saved in the `.flyer`** (`ProjectFile.heldBack`, optional) and restored on open, so the bar comes back. The BRAILLE e2e checks 48 held = 48 in the file. The user asked that "the user should be able to select the real faces of the band members on the interface". This came up while previewing `mirror-guards-plan.md`: in BRAILLE the IMPERIO photo's face list includes the whole crowd, and wall posters and collages produce faces that aren't band members.

## 1. Why

Every photo decision in the engine depends on which faces belong to band members:
- crops aim at them (`coverCrop`);
- `cutsFaces` skips a flyer when a member is cut off;
- the 3×3 mirror decides whether to mirror and checks for copies (`mirror-guards-plan.md`);
- text avoids covering them (`faceLayout.ts`);
- the cut-out and subject checks use them.

UltraFace finds faces, not band members. `memberFaces` (`mirror.ts`) guesses which ones are members from the subject mask and "a row of similar faces". That fails on:
- crowd and stage photos (IMPERIO: about 15 crowd faces counted as members);
- band members in front of a busy wall (213 Quintas: the mask missed two of the four members);
- collages and posters (punkis 1: faces cut out of photos);
- members the detector missed (a tilted head, hair over the face, as with the dependientes guitarist).

The user knows the band, so the user's choice should win.

## 2. What exists today

| Piece | Where | Limit |
|---|---|---|
| Editor "Mark faces…" toggle | `Inspector.tsx:91`, `FlyerStage.tsx:209-260` | Works on one flyer and only shows what is **inside that flyer's crop**, so a member who is already cut off (the case that matters) can't be marked |
| Drag a box to add, ✕ to remove | same | The only choices are a face or not a face. There's no "a face, but not a member" (crowd or poster) |
| `actions.setFaces` → `facesManual: true`, rebuilds every flyer | `actions.ts:596` | Fine as is; reuse it |
| `memberFaces` | `mirror.ts:31` | **Still filters hand-marked faces with the mask**, so it can override the user |

## 3. What to build

### 3.1 Data: members and other faces (`src/model/types.ts`, optional fields, no migration)
- `PhotoAnalysis.faces` keeps its meaning: the faces the engine treats as people, biggest first.
- New: `PhotoAnalysis.otherFaces?: Crop[]` for faces that are **not band members** (crowd, posters, album art). The user moves faces here.
- `facesManual: true` (already exists) now also means "these are exactly the members".
- `memberFaces(faces, a)`: when `a.analysis.facesManual` is set, return `faces` unchanged with no mask filter. Otherwise keep today's guess.
- Text placement ignores `otherFaces` (user, 2026-12-13: "crowd faces don't matter"). Only the mirror guard reads them.
- Old `.flyer` files open as before. Record it in `file-format.md` (an optional field, like `facesManual` on 2026-11-22).

### 3.2 A "Band faces" view of the whole photo (new, the main piece)
- Where: the **photo pool / Photos panel** (`Gallery.tsx`, one row per photo). Add a "Faces…" button on each photo, and the same button in the editor Inspector next to "Mark faces…".
- It opens a dialog with the **whole original photo** (not a flyer crop) and every face box drawn on it:
  - **green** = band member, **grey** = other face (crowd or poster);
  - **click a box** to switch it between member and other;
  - **drag** on an empty area to add a missed member (the same drag rule as today: at least 12 px);
  - **✕** removes a box that isn't a face at all;
  - **"All members" / "None are members"** buttons for quick fixes;
  - a hint line, e.g. "4 band members · 11 other faces".
- **Save** calls `setFaces(assetId, members, others)`, an extension of today's action. It marks the photo `facesManual`, refreshes its `_mirrors` companions if an old project has them, and rebuilds every untouched flyer, as today.
- Starred or edited flyers are not re-laid out (same rule as now), but the hint tells the user they can regenerate them.
- In the editor, the existing "Mark faces" overlay stays for quick fixes. It just gets the same click-to-toggle on its boxes.

### 3.3 Point the user at photos that need a check
- After import, mark a photo "**check faces**" (a small badge in the Photos panel) when the guess is unsure:
  - more than 6 faces (a crowd);
  - `memberFaces` dropped some faces (posters, or the mask missed members);
  - faces that differ a lot in size (more than 4×);
  - the subject mask exists but no face is inside it;
  - no face at all on a photo that has a large subject (missed or turned heads).
- No pop-up and no forced step. The batch runs anyway, and the badge disappears once the user saves the Faces dialog (`facesManual`).
- Pure function `facesUnsure(asset): string | undefined` (returns the reason) in `src/model/faceLayout.ts`, with unit tests.

### 3.3b Ask before dropping (user, 2026-12-14: "ask the user to select band member faces before dropping photos or flyers")
Since 2026-12-23 (`holdBackFor` in `model/mirror.ts`): faceless lineup strips of a photo the engine is sure about (heads found, or nobody) are dropped without asking, and the questions know about heads and the crowd rule (`face-detection-plan.md` §2.4f).

The engine never silently drops a photo or flyer for a face reason that the user could fix by marking faces.
1. **Which drops count.** Every rule that skips a photo × layout, or a whole poster, because of faces:
   - a member would be cut (`cropCutsFaces`);
   - no face in a narrow strip;
   - most of the band faceless (`facelessShare`);
   - a poster over unseen members (`posterHidesUnseenMembers`);
   - a close-up without its mouth;
   - a zoomed-in extra covering a face (`extraCoversFace`).

   The first batch collects these as **pending drops per photo** instead of discarding them (the recipes are kept, not built).
2. **The question, once per batch.** When the first batch is ready and some photos have pending drops, a non-blocking bar above the gallery says: "3 photos may be missing band members (12 flyers held back). Check their faces?" with **Check faces** / **Skip them**.
   - **Check faces** opens the Faces dialog (§3.2), one photo after another (‹ › and a counter, e.g. "1 of 3"). The photo shows why it was held back ("a member may be cut off in the lineup strip", "most of the band has no face found"), and the faces found, with members / others.
   - The user clicks the missing faces in, or marks crowd faces as "other", and saves. The engine **rebuilds that photo's held-back flyers with the user's faces** (`facesManual`), so the face rules then use the right members.
   - Flyers that now pass are added to the gallery next to their photo's other flyers; the ones that still fail are dropped then.
   - **Skip them** drops the held-back flyers, as today. The photos keep a "check faces" tag (§3.3) to do it later; doing it later regenerates that photo's held-back flyers.
3. **Never asked twice.** A photo the user saved in the Faces dialog (`facesManual`) is trusted. Its flyers are dropped without asking only if they still cut a marked member.
4. **Generate more / More like this.** Pending drops there just mark the photo with the tag (no bar every time); the next "Check faces" includes them.
5. **Test runs.** The BRAILLE e2e answers "Skip them", or marks faces from a fixture when one is added, so runs stay unattended.

### 3.4 Engine changes (small)
- `memberFaces`: return the user's faces when `facesManual` is set (3.1).
- Mirror guards (`mirror-guards-plan.md`): members drive "must fit"; copies of **both** members and other faces count as visible copies, so no upside-down crowd (question 2).
- `coverCrop`'s face group and `cutsFaces` use members only (no change once `memberFaces` is right).
- No Rust change: `src-tauri/src/imaging.rs` only detects faces; the choice lives in the model.

## 4. Tests
- `src/model/__tests__/faceLayout.test.ts` and `mirror.test.ts`:
  - `memberFaces` returns exactly the hand-picked members when `facesManual` is set, even outside the mask;
  - otherwise it behaves as today;
  - `facesUnsure` gives a reason for a crowd, a poster face, a missed member, and nothing for a clean band photo;
  - moving faces between members and others changes `cutsFaces` and the mirror decision.
- E2E (`npm run test:e2e`): import BRAILLE, open Faces on the IMPERIO photo, mark 4 members, save, check that the "check faces" badge is gone and that the photo's flyers were rebuilt.
- BRAILLE look (`npm run test:e2e:braille`): mark IMPERIO, 213 Quintas and punkis 1 by hand, then compare their flyers before and after.

## 5. Size
- Model: about 120 lines plus tests.
- Faces dialog: about 250 lines (React and Konva; reuse `FlyerStage`'s box drawing).
- Badge: about 40 lines.
- Docs: `file-format.md`, `architecture.md`, `done.md`.

## 6. Questions for the user (all answered 2026-12-13)
1. **Where the Faces dialog lives:** the Photos panel, plus a button in the editor (recommended). **User: recommended.**
2. **Mirrored copies of crowd faces:** the mirror refuses to show upside-down copies of crowd faces too, not only band members. **User: yes.**
3. **Text and crowd faces:** **User: "crowd faces don't matter".** Text ignores `otherFaces`; only band members are avoided. `otherFaces` is used only by the mirror guard (answer 2).
4. **The "check faces" badge after import** (§3.3): **User: yes, show the tag.**
   - What it is: after import, the engine marks a few photos in the Photos panel with a small "check faces" tag, for photos where its member guess looks shaky:
     - a crowd (more than 6 faces);
     - faces it threw out as posters;
     - very different face sizes;
     - a band outline with no face in it.
   - It's only a reminder of which photos to open in the Faces dialog first. Nothing pops up, nothing is blocked, and the tag goes away once you save that photo's faces.
   - Without it, you'd only find a wrong face list when a flyer looks wrong.
