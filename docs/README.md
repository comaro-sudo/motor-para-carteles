# Docs

| Where | What |
|---|---|
| `plan.md`, `spec-review.md` | The product plan and its decisions |
| `todo.md`, `done.md` | What's next, what's finished (move items from todo to done) |
| `architecture.md`, `architecture-spec.md` | Code structure and data flow |
| `generator.md`, `templates.md` | The flyer generator, recipes, every layout |
| `file-format.md` | The `.flyer` format and its migrations |
| `dev-guide.md` | Build, test, release, troubleshooting |
| `ab-results.md` | Helper scripts against their Rust ports: same output, timings, which one stayed |
| `make-new-flyers.md` | PowerShell commands to make a new batch of test flyers |
| `flyer-research.md` | What real flyers look like (140 studied) |
| `design-rules.md` | Learned visual & layout rules from real show reviews (event-name placement, text sizes, finishes) |
| `plans/` | One file per feature or port plan (`*-plan.md`): planned, built, on hold or rejected, with the user's answers. By topic: |
| `plans/faces/` | Finding band members' faces: detection, the Faces dialog, learning from picks, edge faces, subject masks |
| `plans/mirror/` | The 3×3 mirror, its guards, hiding mirrored faces, horizontal mirrors |
| `plans/flyers/` | What gets generated: batches, photo pool, lineups, logos, set times, running order, comunicados (band statements), 9:16, grit, clean-up, fonts |
| `plans/performance/` | Rust ports and A/B tests (identical outputs, keep the fastest), photo-analysis parity, memory |
| `plans/platform/` | Android, macOS/Linux, installer, CI/release, CMYK print profile, full native UI (`native-ui-plan.md`), its renderer (`flyer-render-plan.md`) |
| `plans/on-hold-plan.md` | Ideas parked with their triggers |
| `reviews/` | Dated reviews of real show batches (e.g. BRAILLE 2026-12-13) |
| `handoffs/` | Finished handoffs between agents/sessions (history) |
| `handoff-*.md` (here) | The current handoff, if any; move it to `handoffs/` once its work is done |

Outside `docs/`:
- `scripts/bench/`: speed + identical-output A/B benchmarks; results in `bench/results/`.
- `crates/flyer-tools/`: wasm build, release, reference repos, desktop shortcut (Rust).
- `crates/flyer-sheets/`: contact and before/after sheets (Rust, `npm run sheet`).
- `crates/flyer-model/`: the model in Rust (Rust UI U3, phase 1), native and WebAssembly (`rust-ui-port-plan.md` §4g).
- `crates/flyer-gallery-native/`: Rust UI U4 prototype, the gallery in egui without a webview (`rust-ui-port-plan.md` §4f).
- `crates/flyer-render/`: the native renderer: the N1 Skia canvas engine (set up like Chromium's), the canvas-trace replayer, and the flyer drawing being ported from Konva (`plans/platform/flyer-render-plan.md`). Skia patches in `skia-patches/`; built with `npm run skia`.
- `crates/flyer-skia-probe/`: native UI stage N1's first experiment, the scene probe and the decode check (`plans/platform/native-ui-plan.md` §6).

The root `CLAUDE.md` lists which doc to read for what.
