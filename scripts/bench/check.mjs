/**
 * `--check` for the Rust/TS A/B switches (docs/plans/performance/rust-ab-round-2-plan.md §4,
 * rust-ui-port-plan.md §3). Re-runs the A/B benchmarks inside the release exe and decides each switch by
 * the user's rule (2026-12-15):
 *   - the Rust path wins only if its output is IDENTICAL to the TS/web path, and
 *   - it is repeatably faster: runs interleaved (A, B, A, B…), every B run faster than A's best run,
 *     and the median gain at least 5%.
 * Compares each verdict with the default in src/lib/rustAb.ts. Also checks that the app's memory after the first
 * batch hasn't grown over 20% (docs/plans/performance/memory-plan.md). Exits 1 if any default is not the winner or
 * the memory grew. Writes bench/results/<date>-<arch>-check.json.
 *
 *   npx tauri build --no-bundle
 *   node scripts/bench/check.mjs            # RUNS=n interleaved rounds (default 5, as the rule asks; face ids never fewer),
 *                                           # after one warm-up round that doesn't count
 *   ONLY=memory node scripts/bench/check.mjs   just the memory check (about 1.5 minutes), no results file
 * Needs an idle PC with the app closed (timings).
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const RUNS = Number(process.env.RUNS) || 5;
const tmp = path.join(ROOT, 'bench/tmp');
fs.mkdirSync(tmp, { recursive: true });

/** The rule: identical, every B run under A's best, median gain ≥ 5%. */
export function verdict(timesA, timesB, identical) {
  const med = (v) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)];
  const gain = 1 - med(timesB) / med(timesA);
  const repeatable = Math.max(...timesB) < Math.min(...timesA);
  const rustWins = identical && repeatable && gain >= 0.05;
  const why = !identical ? 'outputs differ' : !repeatable ? 'not repeatably faster' : gain < 0.05 ? `gain ${(gain * 100).toFixed(1)}% < 5%` : `identical, ${(1 / (1 - gain)).toFixed(2)}× faster`;
  return { rustWins, identical, gain: +gain.toFixed(3), medA: med(timesA), medB: med(timesB), why };
}

const run = (script, env) => {
  execFileSync(process.execPath, [path.join(ROOT, 'scripts/bench', script)], { cwd: ROOT, env: { ...process.env, ...env }, stdio: 'inherit' });
};
const read = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, 'bench/results', f), 'utf8'));

/** After the first batch on BRAILLE: median of 4 runs, 2026-12-19 (1994–2211 MB). Change it only with the user's OK. */
const FIRST_BATCH_MB = 2175;
function memoryCheck() {
  run('memory-report.mjs', { BENCH_OUT: '../tmp/check-memory.json' });
  const mb = read('../tmp/check-memory.json').find((r) => r.name === 'first batch').totalMb;
  const growth = mb / FIRST_BATCH_MB - 1;
  return { firstBatchMb: mb, baselineMb: FIRST_BATCH_MB, growth: +growth.toFixed(3), ok: growth <= 0.2 };
}
const memoryLine = (m) => `${m.ok ? '' : '✗ '}memory after the first batch: ${m.firstBatchMb} MB, ${m.growth < 0 ? '' : '+'}${(m.growth * 100).toFixed(1)}% on ${m.baselineMb} MB (limit +20%)`;
if (process.env.ONLY === 'memory') {
  const m = memoryCheck();
  console.log(`\n${memoryLine(m)}`);
  process.exit(m.ok ? 0 : 1);
}

// 1. Face fingerprints: interleaved inside the script.
run('bench-face-ids.mjs', { RUNS: String(Math.max(5, RUNS)), BENCH_OUT: '../tmp/check-face-ids.json' });
const fid = read('../tmp/check-face-ids.json');

// 2. The u0b tracks (PDF, faces, masks, text, inpaint): one A then B per invocation, RUNS invocations,
// after a warm-up one: the first is slow for both sides (cold disk and GPU caches) and says nothing about either.
run('u0b-native-identity.mjs', { BENCH_OUT: '../tmp/check-u0b-warmup.json' });
const u0b = [];
for (let i = 0; i < RUNS; i++) {
  run('u0b-native-identity.mjs', { BENCH_OUT: `../tmp/check-u0b-${i}.json` });
  u0b.push(read(`../tmp/check-u0b-${i}.json`));
}
// 3. Renderer identity (thumbnails/export): identity only; speed matters only once identical (U1).
run('u0-render-identity.mjs', { BENCH_OUT: '../tmp/check-u0-render.json' });
const render = read('../tmp/check-u0-render.json').summary;
// 4. Memory.
const memory = memoryCheck();

const col = (f) => u0b.map(f);
const switches = {
  nativeFaceIds: verdict(fid.times.web, fid.times.native, fid.output.differing === 0 && fid.output.missing === 0),
  nativeRgbPdf: verdict(col((r) => r.pdf.tsMs), col((r) => r.pdf.rsMs), u0b.every((r) => r.pdf.identical)),
  nativeFaces: verdict(col((r) => r.import.ms.importWeb), col((r) => r.import.ms.importNative), u0b.every((r) => r.import.facesIdentical === r.import.photos && r.import.candidatesIdentical === r.import.photos)),
  nativeMasks: verdict(col((r) => r.import.ms.masksWeb), col((r) => r.import.ms.masksNative), u0b.every((r) => r.import.masksIdentical === r.import.photos)),
  nativeHeads: verdict(col((r) => r.import.ms.headsWeb), col((r) => r.import.ms.headsNative), u0b.every((r) => r.import.headsIdentical === r.import.photos)),
  nativeInstruments: verdict(col((r) => r.import.ms.instrumentsWeb), col((r) => r.import.ms.instrumentsNative), u0b.every((r) => r.import.instrumentsIdentical === r.import.photos)),
  nativeText: verdict(col((r) => r.ai.text.ms.web), col((r) => r.ai.text.ms.native), u0b.every((r) => r.ai.text.identical === r.ai.text.photos)),
  nativeInpaint: verdict(col((r) => r.ai.inpaint.ms.web), col((r) => r.ai.inpaint.ms.native), u0b.every((r) => r.ai.inpaint.identical === r.ai.inpaint.crops)),
  // Not identical → off whatever the speed; if they ever become identical, time them with bench-session (W3/W5).
  nativeThumbs: { rustWins: false, identical: render.identical === render.compared, why: `${render.identical}/${render.compared} pixel-identical${render.identical === render.compared ? ' (identical now: time it before switching)' : ''}` },
  nativeExport: { rustWins: false, identical: render.identical === render.compared, why: `${render.identical}/${render.compared} pixel-identical` },
};

// Defaults in rustAb.ts.
const src = fs.readFileSync(path.join(ROOT, 'src/lib/rustAb.ts'), 'utf8');
const def = (k) => {
  const m = src.match(new RegExp(`^\\s*${k}:\\s*(true|false)`, 'm'));
  return m ? m[1] === 'true' : undefined;
};
/** Exceptions the user made to the identical-output rule. */
const ALLOWED = { nativeMasks: 'user exception 2026-12-18 (2 of 39 masks differ by one level)' };
let bad = 0;
const rows = Object.entries(switches).map(([k, v]) => {
  const now = def(k);
  const ok = now === v.rustWins || k in ALLOWED;
  if (k in ALLOWED) v.why += ` · ${ALLOWED[k]}`;
  if (!ok) bad++;
  return { switch: k, default: now, shouldBe: v.rustWins, ok, ...v };
});
console.log('\nswitch            default  should be  why');
for (const r of rows) console.log(`${r.switch.padEnd(17)} ${String(r.default).padEnd(8)} ${String(r.shouldBe).padEnd(10)} ${r.ok ? '' : '✗ '}${r.why}`);
const file = path.join(ROOT, 'bench/results', `${new Date().toISOString().slice(0, 10)}-${os.arch()}-check.json`);
fs.writeFileSync(file, JSON.stringify({ machine: { arch: os.arch(), cpus: os.cpus().length }, runs: RUNS, warmup: 1, rows, memory }, null, 2));
console.log(`\n${memoryLine(memory)}`);
console.log(`\n${bad ? `${bad} default(s) not the winner` : 'every default is the winner'} · ${path.relative(ROOT, file)}`);
process.exit(bad || !memory.ok ? 1 : 0);
