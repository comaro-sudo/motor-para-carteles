# Skia m159 patches for N1

The N1 experiment (`docs/plans/platform/native-ui-plan.md` §6) builds Skia from source so it draws like the Skia inside WebView2 159. These diffs are the changes made to the sources.

| Diff | Applies to | What it changes |
|---|---|---|
| `skia-m159.diff` | rust-skia's Skia fork, tag `m159.1` (commit `be6e1e7c0e0aa59be3cc8fd280ea479ce2c3f000`) | `SkUserConfig.h`: Chromium's Windows defines. `gn/skia/BUILD.gn`: `/clang:-ffp-contract=off` and `-fno-math-errno`, like Chromium. `SkShaper_harfbuzz.cpp`: HarfBuzz positions truncated like Blink. Run widths and glyph x positions use an exact sum that is rounded to float once, like Blink's `InlineLayoutUnit`. `third_party/libjpeg-turbo/BUILD.gn`: the NEON SIMD decoder on Windows ARM64 too, like Chromium (twice as fast on a 5 MP photo, same bytes: checked on all 202 recorded flyers, 2026-12-25). |
| `harfbuzz.diff` | `third_party/externals/harfbuzz` (commit `316e8022228475d7cf35c2b08f6acd5ebf93da57`) | `INVALID = __builtin_nanf ("")`, because clang 23 rejects the UCRT `NAN` macro in a constexpr |

To build: `npm run skia` (`crates/flyer-tools/src/skia.rs`). It needs LLVM (`winget install LLVM.LLVM`), Ninja (`winget install Ninja-build.Ninja`), Python 3 and git, and skips each step that is already done:

1. Clones rust-skia's Skia at `m159.1` into `skia-m159` next to the project (or `--skia-dir`, or `FLYER_SKIA_DIR`) and syncs its third-party libraries (`tools/git-sync-deps`, no emsdk). Both are checked against the pinned commits above.
2. Applies the two diffs, or confirms they are applied.
3. If a build already exists, runs ninja on every Skia library in it, because cargo does not see changes inside the Skia tree, and relinks when anything was rebuilt.
4. Builds `crates/flyer-skia-probe` into `target/skia-src` (or `--target-dir`).

After editing a diff here: `npm run skia -- --reset` puts the patched files back to the pinned commit and patches again. After changing the Skia tree by hand, save its diff here (`git diff > skia-m159.diff` in the tree). `npm run skia -- --check` only checks the tools, the tree and the patches.
