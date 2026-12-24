# Skia m159 patches for N1

The N1 experiment (`docs/plans/platform/native-ui-plan.md` §6) builds Skia from source so it draws like the Skia inside WebView2 159. These diffs are the changes made to the sources.

| Diff | Applies to | What it changes |
|---|---|---|
| `skia-m159.diff` | rust-skia's Skia fork, tag `m159.1` (commit `be6e1e7c0e0aa59be3cc8fd280ea479ce2c3f000`) | `SkUserConfig.h`: Chromium's Windows defines. `gn/skia/BUILD.gn`: `/clang:-ffp-contract=off` and `-fno-math-errno`, like Chromium. `SkShaper_harfbuzz.cpp`: HarfBuzz positions truncated like Blink. Run widths and glyph x positions use an exact sum that is rounded to float once, like Blink's `InlineLayoutUnit`. |
| `harfbuzz.diff` | `third_party/externals/harfbuzz` (commit `316e8022228475d7cf35c2b08f6acd5ebf93da57`) | `INVALID = __builtin_nanf ("")`, because clang 23 rejects the UCRT `NAN` macro in a constexpr |

To rebuild:

1. Clone rust-skia's Skia at `m159.1` and run `GIT_SYNC_DEPS_SKIP_EMSDK=1 python tools/git-sync-deps`.
2. Apply the two diffs.
3. Point `SKIA_SOURCE_DIR` at the clone and build with LLVM and Ninja (command: the plan's "Building Skia m159 like Chromium").

Cargo does not see changes inside the Skia tree. After a patch, run ninja on targets `skia` and `skshaper` in the build's `out/skia` folder, then relink.
