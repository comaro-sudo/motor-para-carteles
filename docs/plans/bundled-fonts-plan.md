# Plan: Additional Bundled OFL Fonts (Cross-Platform Parity)

Status: **done (2026-12-13).** Shared requirement of `desktop-ports-plan.md` (Linux, macOS) and `android-port-plan.md`.

## Problem
Flyer Engine currently ships only 3 OFL font families (`Bebas Neue`, `Archivo Black`, `Zilla Slab`). The remaining font pairings in `src/model/fontPairs.ts` (`impact-arial`, `grotesk`, `serif`, `mono`, and the shared `note` face for band cities) depend on Windows system fonts (`Impact`, `Bahnschrift`, `Georgia`, `Consolas`, `Segoe UI`), which are absent on most Linux distros and Android.

## Fonts to Bundle (all SIL Open Font License 1.1, from `github.com/google/fonts`)
| Family | Files | Role in `fontPairs.ts` |
|---|---|---|
| **Anton** | `Anton-Regular.ttf` | Heavy condensed display (`impact-arial` / `condensed` fallback) |
| **Oswald** | `Oswald-Bold.ttf` | Condensed display & meta (`condensed` fallback) |
| **Barlow Condensed** | `BarlowCondensed-Bold.ttf`, `BarlowCondensed-Regular.ttf` | Condensed meta & grotesk secondary |
| **Space Grotesk** | `SpaceGrotesk-Bold.ttf`, `SpaceGrotesk-Regular.ttf` | Modern grotesk display & meta (`grotesk` pair) |
| **Playfair Display** | `PlayfairDisplay-Regular.ttf`, `PlayfairDisplay-Bold.ttf` | Editorial serif (`serif` pair) |
| **JetBrains Mono** | `JetBrainsMono-Regular.ttf`, `JetBrainsMono-Bold.ttf` | Technical / punk mono (`mono` pair) |
| **Inter** | `Inter-Regular.ttf`, `Inter-Bold.ttf` | Clean sans for `meta` and shared `note` face (band cities) |

## Integration Rules
1. Every font ships with its `*-OFL.txt` licence in `public/fonts/` and is registered in `public/fonts/fonts.json` (which automatically adds it to `AboutDialog.tsx`, `lib/fonts.ts`, and Rust `thumbs.rs` bundled font loading).
2. Add the new families as cross-platform candidates in `src/model/fontPairs.ts` so every pair (`condensed`, `impact-arial`, `heavy`, `grotesk`, `serif`, `serif-bold`, `mono`) and `note` resolves cleanly on Linux, macOS, Android, and browser-only mode without changing Windows' existing Windows-font choices where Windows fonts are already first (or keeping `generator.test.ts` 100% green).
3. Total added size: ~1.5–2 MB uncompressed (~1 MB inside installers).

## Verification
- `public/fonts/fonts.json` lists every `.ttf` and `*-OFL.txt` file; all files exist on disk.
- `npx vitest run` (all 299+ tests pass, including `fontPairs` resolution with bundled-only families).
- `cargo test --lib` (`thumbs.rs` loads bundled fonts cleanly).
