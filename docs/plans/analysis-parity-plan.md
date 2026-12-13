# Plan: one photo analysis, identical in TypeScript and Rust

Status: **planned 2026-12-12, no code yet.** Asked by the user after the check in `rust-port-plan.md` ("Checked after phases 1, 2 and 4"): "plan how to make the Rust analysis match TypeScript exactly, with a test like phase 1's". Prerequisite for committing phase 2 (native folder import).

## Why they differ today (root cause)
The analysis (`analyze`, `gridAndQuality`, `shapeOf`, `hashOf` in `src/lib/assets.ts`) has three layers, and only the last one is our code:
1. **Decoding** the JPEG/PNG: the browser (WebView2/Edge, libjpeg-turbo) vs the `image` crate in Rust. Small differences (±1–2 per channel, chroma upsampling).
2. **Shrinking** to 48 × 48, 160 × 160, ~160 px long side and 9 × 8: the TS code calls `ctx.drawImage` on an OffscreenCanvas, so the **browser's own resampler** does it (the 48/160 px ones at the default smoothing quality, the 9 × 8 hash at `'high'`). That resampler is implementation-defined and can change with an Edge update. Rust uses `FilterType::Triangle`, which smooths much more: hence Rust sharpness at 10–35 % of TS (the Laplacian is very sensitive to aliasing vs smoothing), grid/levels differences, the dHash bits and the content boxes.
3. **The formulas** (palette buckets, thirds, Laplacian, grid, percentiles, rounding): portable, but must keep JS number semantics to be bit-identical (f64 maths, `Float32Array` stores, `Math.round` ties up, stable sorts).

So "match TypeScript exactly" can't mean matching today's TS: today's TS doesn't fully define its own result. Layer 2 has to become our code on both sides.

## The browser's method in Rust (done 2026-12-12)
Asked by the user: "write the shrinking method of the browser in Rust". `crates/flyer-imaging/src/browser_resize.rs`, reverse-engineered from Edge 159 (Windows ARM64) by drawing known images with the app's exact `drawImage` calls (probe + model fitting in Python, then Rust):
- **Default smoothing** (used by `analyze`, `gridAndQuality`, `shapeOf`): bilinear at pixel centres, no mipmaps. Exact except on .5 rounding ties: never more than 1 level off, ~99.4 % of values identical (97–100 % per case).
- **`'high'`** (only `hashOf`, the 9 × 8 dHash): Skia mipmap chain (2-tap / 1-2-1, truncated per level), level `floor(log2(scale))`, then bilinear. Within 1–3 levels, not exact.
- Test: `cargo test` in `crates/flyer-imaging` compares against Edge's saved output (`tests/fixtures/edge159-drawimage.txt`, 10 cases).

**Effect on the 38 BRAILLE photos** (Rust decode + Rust analysis using these functions, vs the browser's TS import; scratch build, not wired into `src-tauri`): sharpness within 0.06 % median / 0.7 % max (was 77–90 % off), grid ≤ 0.01, levels ≤ 0.004, content box identical on all 38 (8 were very different), background identical. Left: **palette order** swaps on 2 photos where two colour buckets are nearly tied (JPEG decoding ±1 decides; only one decoder everywhere fixes it), and the **dHash** differs by up to 11 bits on a few photos (the `'high'` model isn't exact and the dead zone of 3 levels amplifies small errors).

The two leftovers have their own plan: `hash-and-palette-ties-plan.md` (reliable-bit fingerprints; both colour versions for tied photos).

**What this means for the plan below:** emulating the browser is now an option instead of step 1 (no change to TS, no change to existing flyers): wire `draw_image_default`/`draw_image_high` into `src-tauri/src/imaging.rs` in place of `FilterType::Triangle` and the desktop folder import matches the browser on everything except near-tied palettes and some dHash bits. Its weakness stays: it copies one Edge version's behaviour and an update can change it, and it can't be made bit-exact (float tie rounding inside Skia). Step 1 (our own resampler on both sides) remains the way to an exact, version-proof match.

## The fix
### Step 1: a defined resampler, in pure code (TS first)
- New pure module `src/model/imaging/analysis.ts` (no DOM; per the `src/model/` rule): `analyzePixels(px: Pixels): PhotoAnalysis` plus `hashPixels`, taking the **full decoded RGBA pixels**.
- Shrinking by an exact **area average** (each output pixel = mean of the source area it covers, fractional edge coverage; colour weighted by alpha, alpha averaged; stored like a `Uint8ClampedArray`: clamp + round half to even). One function, `areaResize(px, w, h)`, used for all four sizes. Deterministic, documented, no browser involved. An area average is also the "right" filter for measuring (no aliasing), so sharpness becomes a real property of the photo, not of the resampler.
- The formulas move over unchanged (same constants, same rounding), reading from `areaResize` output instead of `getImageData`.
- `src/lib/assets.ts` then only decodes (`createImageBitmap`, EXIF orientation applied), reads the full pixels once (`getImageData` on a full-size OffscreenCanvas, in the existing worker so the UI doesn't stall) and calls `analyzePixels`. Cost to measure: one full-size `getImageData` (~48 MB transient for 12 MP) + one pass over it; expected tens of ms per photo, still far below face detection.
- **Effect:** new imports are analysed slightly differently than before (sharpness on a new scale, grid/levels/palette shifted a little). Saved projects keep their stored analysis and don't change. The fixed-seed BRAILLE regression set changes once; regenerate and review it (contact sheet) before accepting.

### Step 2: the same code in Rust, with JS semantics
- Move the analysis into the shared crate `crates/flyer-imaging` (`analysis.rs`: `area_resize`, `analyze_pixels`, `hash_pixels`), translated line by line like phase 1 (f64 maths, f32 where TS stores in `Float32Array`, `js_round`, `to_u8_clamped`, stable sorts, the same HSL/hex conversions as `model/color.ts`).
- `src-tauri` uses it as a path dependency (`flyer-imaging = { path = "../crates/flyer-imaging" }`); `src-tauri/src/imaging.rs` keeps decode, orientation, resize-for-storage, encoding, mirrors and the IPC commands, and calls `analyze_pixels` on the decoded image instead of its own `analyze_image` (which is deleted). Mirrors' analysis uses it too.
- The storage resize (≤ 2560 px, Catmull-Rom) doesn't feed the analysis and can stay as is; it only changes the stored pixels slightly, like any resampler.

### Step 3: the parity test (like phase 1)
- **Identical inputs → identical outputs, bit for bit.** A TS test (`src/model/__tests__/analysis.test.ts`) runs `analyzePixels` on a set of generated images and writes `tests/fixtures/analysis-parity.json` (input recipe + expected analysis). The Rust test in `crates/flyer-imaging` rebuilds the same images, runs `analyze_pixels`, and compares **every field exactly** (parsed as f64, `==`). The TS test fails if the fixture is stale, so the two can't drift silently. Cases:
  - photo-like noise + gradients (landscape, portrait, square, odd sizes like 1001 × 667, tiny 9 × 8 and 8 × 300);
  - flat logo on white, flat logo on black, a logo with transparency (alpha 0 / 40 / 200 edges);
  - a strongly coloured image (palette order and ties), a grey one (empty palette), a blown-out and a crushed one (blown, crushed, levels);
  - sizes where the area average has fractional edges (e.g. 1000 → 48, 1600 → 160).
- **Real photos, different decoders → same decisions.** A desktop-side check over the 38 BRAILLE images: the browser path (browser decode + TS `analyzePixels`) vs the Rust path (Rust decode + Rust `analyze_pixels`). With identical code, the only difference left is decoding (±1–2 levels), so expect: palette, background and content box identical; dHash within 0–2 bits; sharpness, grid, levels, thirds within ~1 %. The test asserts those tolerances, and that **the generator's choices are identical**: same `photoWeight` ranking order, same first-batch recipes for a fixed seed. Script: the comparison already used on 2026-12-12 (`rust-port-plan.md`), turned into `tests/e2e/analysis-parity.e2e.mjs` (needs the BRAILLE folder; skipped without it).

### Step 4 (only if step 3's real-photo check isn't good enough): one decoder everywhere
If decoder differences still flip a decision on real photos (e.g. a palette tie or a content edge), decode with the same code on both sides: build `flyer-imaging`'s decode + analysis to WebAssembly (the phase 1 build, `npm run build:wasm`) and use it in the browser path too. Then even real photos are bit-identical. Cost: WASM JPEG decoding is slower than the browser's native decoder (to measure; probably a few hundred ms per 12 MP photo) and the `.wasm` grows (the `image` crate's decoders, ~0.5–1 MB). Not planned unless step 3 shows the need.

## Order, effort, checks
1. Step 1 (TS resampler + pure analysis + worker): ~1 day. Unit tests; regenerate the BRAILLE set and review it with the user if flyers shifted visibly.
2. Step 2 (Rust port in the crate, wire `src-tauri`): ~1 day.
3. Step 3 (fixture parity test + BRAILLE decisions check): ~½ day.
4. Before finishing: `npm run build`, `npm test`, `npm run test:e2e`, `npm run test:e2e:braille` (+ look at the output), `cd src-tauri; cargo test --lib`, `cd crates/flyer-imaging; cargo test`, `npx tauri build --no-bundle` + `npm run test:e2e:desktop`.

## Alternative (cheaper, if the user prefers)
Keep the analysis in TypeScript only: on desktop, Rust decodes and shrinks for storage, the webview analyses the stored copy as it does for dropped photos. Same results everywhere today, but the analysis stays tied to the browser's resampler (it can shift with Edge updates) and the desktop import loses part of its speed-up.

## Questions for the user
1. OK that **new imports** get a slightly different analysis than before (saved projects unchanged; the BRAILLE regression set regenerated once and reviewed)?
2. Real photos: **same decisions within tolerance** (recommended; differences only from JPEG decoding), or **bit-identical even on real photos** (step 4: WASM decoder in the browser, slower import there)?
3. Or the cheaper alternative (analysis stays in TS on desktop too)?

## Found 2026-12-12 (later): GPU vs CPU source in Edge `drawImage`
After wiring the browser shrink into the Rust import and adding the tie rules (`hash-and-palette-ties-plan.md`), the 38 BRAILLE photos still had palette counts apart on some photos. Probing Edge showed the difference is **where the `drawImage` source lives**, not a JPEG/YUV draw path: drawing from a **GPU-backed canvas** (a 1:1 `OffscreenCanvas` without `willReadFrequently`) uses plain bilinear sampling and matches `browser_resize` (28 of 6,912 values off by 1 on WhatsApp 11.55.20), whereas drawing from a **CPU source** (a JPEG `ImageBitmap`, a `willReadFrequently` canvas, or a bitmap of it) samples differently in Edge (up to 3 levels on ~32 % of values; the 9 × 8 `'high'` hash sample is identical). Decoders agree closely (97.5 % identical, max 4 levels).

**Done (user OK 2026-12-12):** `src/lib/assets.ts` (`decodedPixels(bmp)`) draws the decoded bitmap 1:1 to a GPU-backed `OffscreenCanvas` and `analyze` shrinks from that, so browser and Rust shrink the same way. Saved projects keep their stored analysis and don't change.

