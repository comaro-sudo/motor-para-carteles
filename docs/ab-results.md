# A/B results: helper scripts

Original against Rust port: same output first, then speed; the faster one stays. The app's own functions are in `plans/performance/` and `bench/results/`.

## 2026-12-19: build and setup scripts

Windows on ARM64, charger in, runs alternating (old, Rust, old, Rust…) after one warm-up. Median (min–max) in ms. "Rust" is the command as used, through `cargo run` with the tool already compiled; `release` ran the exe directly.

| Script | Original | Rust | Runs | Same output? | Kept |
|---|---:|---:|---:|---|---|
| `build-wasm.mjs`, nothing to compile | 169 (156–198) | 153 (147–226) | 15 | Yes: module and printed line, after a real compile | Rust |
| `release.mjs`, its own work only (two 46 MB installers, build commands faked) | 741 (734–755) | 655 (651–683) | 12 | Yes: 10 cases, 4 good and 6 failing | Rust |
| `make-shortcut.ps1` | 312 (298–342) | 132 (127–145) | 15 | Yes, see below | Rust |
| `clone-reference-repos.ps1`, all repos there | 258 (249–579) | 91 (88–909) | 15 | Yes: cloned, skipped and failed repos | Rust |
| `copy-ort.mjs` | 82 (77–99) | 103 (96–122) | 15 | Yes: 4 cases | Original was faster; then deleted as not needed (user, 2026-12-19) |

- **Shortcuts:** Windows writes dates and leftover memory into each one, so two runs of the original differ too. Over 6 original runs, the Rust one differed only in those values.
- **Error text:** Node adds a stack trace and the tool doesn't. The message and the exit code are the same.
- **`release`:** its commands, files and messages were compared with stand-ins for `cargo` and `npx`. Then one full `npm run release` with the Rust tool (2026-12-19): both installers built in 16 min 46 s (not timed against the original).

The recorded results of the originals are in `crates/flyer-tools/tests/golden/`; `cargo test --release` there compares the tool with them.

## 2026-12-24: the Skia source build (`flyer-tools skia`)

Before this, the N1 Skia build was a hand-run one-line Bash script in the git-ignored `bench/tmp/n1/` (cargo build with the Skia env vars), plus ninja runs by hand after each patch. It was never part of the project, so there's no original to keep. The Rust command replaces it and adds the steps that were done by hand (clone, sync, pinned-commit checks, patches, the ninja rebuild).

- **Same output:** what counts is the replayer's pixels. Rebuilt in place by the command, and built from nothing into a separate tree (`--skia-dir C:\proyectos\skia-m159-fresh --target-dir target/skia-fresh`), the replayer matched the golden hashes of all 156 recorded flyers (`n1-stability.mjs s10`, and `N1_REPLAY=<fresh exe>` for the fresh one).
- **Time:** not raced; the build itself is the time (from nothing: 23 min on this PC, clone and sync included; in place after a tree change: 2 min).
- The in-place run also rebuilt `skparagraph`, which the hand-run ninja steps had missed after the patches (the replayer doesn't use it, so the golden pixels didn't change).

## 2026-12-19: picture sheets

Same PC and method, 6 runs each, real BRAILLE data. Python 3.12 with Pillow 12.3 against `crates/flyer-sheets` (through `cargo run`).

| Script | Original | Rust | Same output? | Kept |
|---|---:|---:|---|---|
| `member-count-sheet.py`, 38 photos | 1384 (1367–1441) | 966 (952–998) | Yes | Rust |
| `edge-faces-sheet.py`, all photos | 1656 (1626–1683) | 1308 (1277–1322) | Yes | Rust |
| `batch-before-after.py`, 332 against 340 flyers | 3535 (3518–3575) | 715 (710–722) | Yes, see below | Rust |

- **Same output** here means the same printed text and the same pixels: all 9 sheets, plus 21 hard cases that stay as a test (`crates/flyer-sheets/tests/golden/`). The PNG files themselves are packed differently (1% bigger).
- **`batch-before-after.py` ordered flyers of the same photo at random**, differently on every run. It got a fixed order before comparing.
- **How:** the Rust tool compiles in the libraries Pillow uses (libjpeg-turbo, FreeType) and repeats Pillow's rounding.
