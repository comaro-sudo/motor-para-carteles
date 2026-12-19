# Plan: port the helper scripts to Rust

Status: **4 of 20 ported and switched on, 2026-12-19** (user: yes, 2026-12-18; timings in `docs/ab-results.md`). One tool, `crates/flyer-tools`, a subcommand per script. Standalone, so it never adds to the app's build.

## Rule (the user's global one)
Port it, run both versions on the same inputs (edge cases included) and compare exactly, then time both with several runs. Identical: keep the faster, delete the other, record it in `docs/ab-results.md`. Different: find out why first. The comparison stays an automated test: `crates/flyer-tools/tests/same_output.rs` checks the tool against the recorded results of the deleted originals.

## Order and state

| Script | Lines | State |
|---|---:|---|
| `build/copy-ort.mjs` | 9 | Ported, same result, but slower through `npm` (103 against 82 ms): the original stays |
| `build/build-wasm.mjs` → `build-wasm` | 15 | Done: `npm run build:wasm` |
| `build/release.mjs` → `release` | 88 | Done: `npm run release`. Compared on fake projects; a full release is still to be run |
| `setup/make-shortcut.ps1`, `setup/clone-reference-repos.ps1` | 50 | Done: `npm run shortcut`, `npm run clone-repos` |
| `preview/*.py` (5 sheets) | 519 | Hard to make identical, see below |
| `bench/*.mjs` (10) | about 1,300 | Mostly code that runs inside the app's page, which stays JavaScript |

## What to watch
- **`npm run build` runs `copy-ort.mjs` first.** The folder it removes hasn't been made since 2026-11-21, so deleting the step may be better than porting it. To decide with the user.
- **The picture sheets** use Pillow's text, resizing and JPEG reading. Rust versions of those differ in single pixels, so identical sheets need the same underlying C libraries. They are only looked at by a person.
- **`mirror-preview.py` and `mirror-face-styles.py`** were made for choices that are settled. To decide with the user: delete instead of porting?
