# Plan: port the helper scripts to Rust

Status: **7 of 20 ported and switched on, 6 deleted, 2026-12-19** (user: yes, 2026-12-18; timings in `docs/ab-results.md`). Two tools, a subcommand per script: `crates/flyer-tools` (build and setup) and `crates/flyer-sheets` (picture sheets; apart, because it compiles two C libraries). Standalone, so they never add to the app's build.

## Rule (the user's global one)
Port it, run both versions on the same inputs (edge cases included) and compare exactly, then time both with several runs. Identical: keep the faster, delete the other, record it in `docs/ab-results.md`. Different: find out why first. The comparison stays an automated test: `crates/flyer-tools/tests/same_output.rs` checks the tool against the recorded results of the deleted originals.

## Order and state

| Script | Lines | State |
|---|---:|---|
| `build/copy-ort.mjs` | 9 | Deleted (user, 2026-12-19): the folder it removed is no longer made |
| `build/build-wasm.mjs` → `build-wasm` | 15 | Done: `npm run build:wasm` |
| `build/release.mjs` → `release` | 88 | Done: `npm run release`. Compared on fake projects; a full release is still to be run |
| `setup/make-shortcut.ps1`, `setup/clone-reference-repos.ps1` | 50 | Done: `npm run shortcut`, `npm run clone-repos` |
| `preview/`: `member-count-sheet.py`, `edge-faces-sheet.py`, `batch-before-after.py` | 177 | Done: `npm run sheet -- member-count`, `edge-faces`, `batch-compare`. Same pixels |
| `preview/mirror-preview.py`, `preview/mirror-face-styles.py` | 342 | Deleted (user, 2026-12-19): settled choices |
| `bench/*.mjs` (7) | 1,178 | Not started; recommended to leave as they are, see below |

## The benchmark scripts: leave them in JavaScript?
Looked at on 2026-12-19, for the user to decide. Recommended: yes.
- **Most of their code runs inside the app's page**, which stays JavaScript by the rule. What is left starts the app, clicks, waits and writes a JSON file.
- **They can't get faster.** Their time is the app's own work, which is what they measure.
- **They share `tests/e2e/lib.mjs`** (Puppeteer) with the end-to-end tests. A Rust version needs a second way to control the app, next to the one the tests keep.
- **There is no exact comparison.** Their output is timings, which change on every run.
- **Three were deleted** (user, 2026-12-19), their questions answered: `diag-face-ids.mjs`, `diag-worker-render.mjs`, `u1-worker-render.mjs`.
