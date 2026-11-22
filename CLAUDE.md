# CLAUDE.md

Flyer Engine (Motor para Carteles): a local Windows 11 desktop app (Tauri v2 + React + TypeScript + Konva) that generates gig flyers.

## Product in one line
**Main workflow:** the user enters the event info once, adds many photos of the main band, and the engine generates a batch of different flyers (template × photo × style) to star, tweak and export. The canvas editor is for finishing touches. Details: `docs/plan.md` → "Main workflow".

## Read first
| Need | Doc |
|---|---|
| Status, what's next | `docs/todo.md`, `docs/done.md` |
| Plan and decisions | `docs/plan.md`, `docs/spec-review.md` |
| Code structure and data flow | `docs/architecture.md` |
| Generator, recipes, adding a template | `docs/generator.md`, `docs/templates.md` |
| `.flyer` format and migrations | `docs/file-format.md` |
| Build, test, release, troubleshooting | `docs/dev-guide.md` |
| What real flyers look like (140 studied) | `docs/flyer-research.md` |
| Planned photo clean-up + transparent logos | `docs/image-cleanup-plan.md` |
| Installer, offline on fresh W10/W11, x64 + ARM64 | `docs/installer-plan.md` |
| Planned: logo outline, batch size/speed, photo pool + low-res, subject detection | `docs/logo-outline-plan.md`, `docs/batch-plan.md`, `docs/photo-pool-plan.md`, `docs/subject-detection-plan.md` |
| Grit effects (grain; halftone/dither removed), faster face detection (on hold) | `docs/grit-effects-plan.md`, `docs/face-threads-plan.md` |
| Planned: optional Instagram Reels 9:16 format (off by default) | `docs/reels-format-plan.md` |
| On hold, with triggers: faster faces, second face model, CMYK PDF, plastic wrap | `docs/on-hold-plan.md` |

## Rules
- `src/model/` is pure (no DOM) and unit-tested. Keep layout and generation logic there.
- Templates must be deterministic: randomness only through `ctx.rng`, seeded by the recipe.
- Every generated layer needs a `bind`, so show edits can refresh it.
- Language/region decides only date order and printed words. **Info density (minimal vs full) is separate**: any venue can get a minimal flyer.
- Paths never cross the IPC boundary: Rust opens the dialogs, and the webview sends only plain file names (`safe_name`).
- `reference/` is git-ignored study material. Never import from it.
- Before finishing: `npm run build`, `npm test`, `npm run test:e2e`, `cd src-tauri; cargo test --lib`. For layout changes, also run `npm run test:e2e:braille` and look at `reference/test-shows/braille/output/`.
- Docs are in English in `docs/`. Move finished items from `todo.md` to `done.md`.
- Commit only when the user asks.
- When the user asks to "learn" `reference/flyers/`, review only the new screenshots (contact sheets via Pillow), then update `docs/flyer-research.md`, `todo.md` and `done.md`.
