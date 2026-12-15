# Handoff 2026-12-13 (later): faster patch fill, DirectML in installers, docs, then commit

For Gemini. Read `CLAUDE.md` first. Supersedes `docs/handoff-2026-12-13-rust-ab-and-ai.md` (move that one to `docs/handoffs/` when you commit). Everything is **uncommitted** on top of `7bef308`. **Never add a `Co-Authored-By: Claude` (or any Claude) trailer** to commits.

## Goal & Current Status
User decisions (2026-12-13): **keep** the Rust folder import (`src-tauri/src/imaging.rs`, off by default) for future A/B; **ship `DirectML.dll`** in the installers; **commit first**, Stage C (Rust thumbnail renderer) after; **commit now: yes** (no Claude trailer). Then the user asked to "update all md files" and to work on `docs/plans/performance/rust-ab-plan.md` while the installer builds.

Done (verified unless marked):
1. **DirectML in installers (code done, NOT yet verified):** `scripts/build/release.mjs` now runs `cargo build --release --target <triple>` first, checks `src-tauri/target/<triple>/release/DirectML.dll` exists, and adds it to the per-arch override as a bundle resource (`{ "target/<triple>/release/DirectML.dll": "DirectML.dll" }` → `$INSTDIR\DirectML.dll`). A test build `npm run release -- arm64` was started in the background (log: `%TEMP%\release-arm64.log`); it was still compiling when this was written.
2. **Track 5, faster patch fill (done, pixel-identical):** `src/model/imaging/repair.ts` `patchFill` rewritten with exact shortcuts: per-count min-heaps for the next hole pixel (ties = reading order, as before), a summed-area table to reject candidates touching the hole, early exit once a candidate's error passes the best, and a **hint** (previous best moved like the target, snapped to the 3-px grid) whose error **+ 1** bounds the search (integer errors, so the first of equal candidates still wins). Same in Rust: `crates/flyer-imaging/src/lib.rs` `patch_fill`; WASM rebuilt (`public/wasm/flyer_imaging.wasm`, 47.6 KB). Old version kept as test reference: `src/model/__tests__/patchFillReference.ts`. Tests: `src/model/__tests__/patchFill.test.ts` (7 cases incl. edges, two boxes, flat picture with many ties: identical pixels), `src/lib/imagingWasm.test.ts` (WASM = TS), crate `cargo test --release` 3/3 (patch checksum unchanged).
   - **Timing not clean yet:** measured while the installer compiled (machine loaded), before the hint: tag 9.5 s old → 7.1 s new TS → 2.3 s new WASM; 320 × 180 area 43.3 s → 17.0 s TS → 5.3 s WASM. Re-measure with the hint on a quiet machine: `BENCH=1 npx vitest run src/model/__tests__/imaging.perf.test.ts src/lib/imagingWasm.test.ts -t "loads|old vs new" --silent=false` (PowerShell: `$env:BENCH=1; …`).
3. **Docs updated:** `docs/dev-guide.md` (new commands, native-AI build note), `docs/architecture.md` (new modules, crate, docs layout), `docs/plans/platform/installer-plan.md` (DirectML row + licence to-do), `README.md` (links), `docs/README.md`, `docs/plans/performance/rust-ab-plan.md` (status per track), `docs/done.md` (2026-12-13), `docs/todo.md` (open items), `CLAUDE.md` (gitignored; rows for rust-ab plans and docs index). The three 2026-12-12 handoffs moved to `docs/handoffs/` (links fixed).
4. Memory: no-Claude-trailer preference saved.

Checks so far: `npx tsc --noEmit` clean; `npx vitest run`: 298 passed + 1 timeout (`faceLayout.test.ts` property test, 6.4 s > 5 s while the machine was loaded; passes 16/16 alone).

## Key Decisions & Constraints
- Patch fill must stay pixel-identical to `patchFillReference` (TS) and to the crate checksum (`same_pixels_as_typescript`, patch `b8aa3c4d`). Any hint choice is fine (it only bounds the search); correctness relies on integer errors and the "+ 1".
- Don't delete user files in `reference/test-shows/braille/output/`. `public/wasm/flyer_imaging.wasm` is tracked.
- Windows ARM64, PowerShell 5.1 (no `&&`).

## Modified & Relevant Files (this step)
- `scripts/build/release.mjs` (DirectML), `src/model/imaging/repair.ts` (patchFill), `crates/flyer-imaging/src/lib.rs` (patch_fill), `public/wasm/flyer_imaging.wasm`, `src/model/__tests__/patchFill.test.ts` (new), `src/model/__tests__/patchFillReference.ts` (new), `src/model/__tests__/imaging.perf.test.ts` (old-vs-new timings), docs listed above. Plus everything from `docs/handoff-2026-12-13-rust-ab-and-ai.md` and `docs/handoffs/handoff-2026-12-12-analysis-parity.md` (all uncommitted).

## Open Issues / Blockers
- Installer build result unknown: confirm `DirectML.dll` is in the installer. No 7-Zip on this PC; check `src-tauri/target/aarch64-pc-windows-msvc/release/nsis/arm64/installer.nsi` (or the bundle folder) for `DirectML.dll`, and that the installer grew by ~5–8 MB vs the previous `release/Flyer-Engine_*_arm64-setup.exe`. If tauri-build complains the resource is missing, the pre-`cargo build` step in `release.mjs` should have handled it; check the log.
- DirectML redistribution licence text not yet added (`public/licenses/` + About).
- `faceLayout.test.ts` property test can exceed Vitest's 5 s default under load (consider a per-test timeout).

## Immediate Next Steps
1. When `%TEMP%\release-arm64.log` ends with `exit 0`: verify DirectML is packaged (above). If it failed, fix `release.mjs` and rebuild one arch.
2. Re-time the patch fill on a quiet machine (command above); record old vs new (TS and WASM) in `docs/plans/performance/rust-ab-plan.md` (Track 5 row → done) and `docs/done.md`.
3. Run `npm run test:e2e:features` (exercises patch fill through the repair worker / WASM) and, if anything in it changed, `npm run test:e2e`.
4. Commit (user said yes; **no Claude trailer**). The changes from three sessions are interleaved inside files (`src-tauri/src/lib.rs`, `Cargo.toml`, `actions.ts`, `assets.ts`, `ShowDialog.tsx`…), so split by file groups and say so in the messages, e.g.: (a) docs restructure + docs updates + plans + handoffs; (b) shared Rust pixel crate, WASM kernels, faster patch fill, browser shrink, analysis parity (crate, `imagingWasm*`, `repair.ts`, `palette.ts`, `clean.ts`, `assets.ts`, `imaging.rs`, tests); (c) native AI + desktop wiring + DirectML packaging (`ai.rs`, `lib.rs`, `Cargo.*`, `ai.ts`, `faces.ts`, `faceDetect.ts`, `subject.ts`, `backend.ts`, `rustAb.ts`, `main.tsx`, `release.mjs`, `bench-rust-ab.mjs`); (d) second colour versions + fingerprints UI (`generator.ts`, `types.ts`, `Gallery.tsx`, `ShowDialog.tsx`, `actions.ts`, `ties.test.ts`, e2e files). Run `npx tsc --noEmit -p .` and `npx vitest run` on the final tree before the first commit; mention in the messages that intermediate commits weren't built separately.
5. Move `docs/handoff-2026-12-13-rust-ab-and-ai.md` and this file to `docs/handoffs/` once committed; tell the user, and ask before starting Stage C (`docs/plans/performance/rust-ab-stage-c-renderer.md`).
