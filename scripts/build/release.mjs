// Builds the Windows installers into release/ (docs/plans/platform/installer-plan.md §9, §10):
//   Flyer-Engine_<version>_x64-setup.exe    Intel/AMD 64-bit (also runs on ARM PCs under emulation)
//   Flyer-Engine_<version>_arm64-setup.exe  Windows on ARM, native
// Each downloads WebView2 while installing, only if Windows lacks it. After installing, the app works
// fully offline. (No fully-offline installer: user decision 2026-11-17. No 32-bit: 2026-11-17.)
// Usage: npm run release            (both)
//        npm run release -- x64     (one: x64 or arm64)
import { execSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const conf = JSON.parse(fs.readFileSync(path.join(root, 'src-tauri/tauri.conf.json'), 'utf8'));
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const version = conf.version;
if (pkg.version !== version) {
  console.error(`Version mismatch: package.json ${pkg.version} vs tauri.conf.json ${version}. Keep them in sync.`);
  process.exit(1);
}
const outDir = path.join(root, 'release');
fs.mkdirSync(outDir, { recursive: true });

const ALL = [
  { arch: 'x64', target: 'x86_64-pc-windows-msvc' },
  { arch: 'arm64', target: 'aarch64-pc-windows-msvc' },
];
const wanted = process.argv.slice(2);
const builds = wanted.length ? ALL.filter((b) => wanted.includes(b.arch)) : ALL;
if (!builds.length) {
  console.error(`Unknown target(s) ${wanted.join(', ')}; use x64 and/or arm64.`);
  process.exit(1);
}

const sha256 = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const mode = { type: 'embedBootstrapper', silent: true };
const made = [];

for (const b of builds) {
  console.log(`\n== ${b.arch} (${b.target}, WebView2: ${mode.type})`);
  const override = path.join(outDir, `.tauri-${b.arch}.json`);
  // Native AI (src-tauri/src/ai.rs) runs u2netp on the GPU through DirectML. `ort` copies this target's
  // DirectML.dll next to the exe when it compiles; the installer must ship it beside flyer-engine.exe
  // (without it, ai.rs falls back to the CPU). Compile first so the DLL exists before bundling.
  execSync(`cargo build --release --target ${b.target} --manifest-path src-tauri/Cargo.toml`, { cwd: root, stdio: 'inherit' });
  const dml = `target/${b.target}/release/DirectML.dll`;
  if (!fs.existsSync(path.join(root, 'src-tauri', dml))) throw new Error(`${dml} missing after cargo build (ort's DirectML download)`);
  fs.writeFileSync(override, JSON.stringify({ bundle: { windows: { webviewInstallMode: mode }, resources: { [dml]: 'DirectML.dll' } } }));
  try {
    execSync(`npx tauri build --target ${b.target} --bundles nsis --config "${override}"`, { cwd: root, stdio: 'inherit' });
  } finally {
    fs.rmSync(override, { force: true });
  }
  const nsisDir = path.join(root, 'src-tauri/target', b.target, 'release/bundle/nsis');
  const built = fs.readdirSync(nsisDir).find((f) => f.endsWith('-setup.exe') && f.includes(version));
  if (!built) throw new Error(`no installer for ${version} in ${nsisDir}`);
  const dest = path.join(outDir, `Flyer-Engine_${version}_${b.arch}-setup.exe`);
  fs.copyFileSync(path.join(nsisDir, built), dest);
  const mb = (fs.statSync(dest).size / 1e6).toFixed(1);
  const hash = sha256(dest);
  made.push({ file: path.basename(dest), mb, hash });
  console.log(`→ ${path.relative(root, dest)}  ${mb} MB  sha256 ${hash}`);
}

// Which one to download (installer-plan.md §10 step 7).
const readme = `Flyer Engine ${version} for Windows 10/11 (64-bit)

Which installer?
- Windows on Intel or AMD (most PCs): Flyer-Engine_${version}_x64-setup.exe
- Windows on ARM (Snapdragon, e.g. Surface Pro X / Copilot+ PCs): Flyer-Engine_${version}_arm64-setup.exe
- Not sure: x64. It also runs on ARM PCs (more slowly).

Settings > System > About > "System type" says "x64-based processor" or "ARM-based processor".

The installer may download Microsoft Edge WebView2 if Windows doesn't have it (needs internet once).
After installing, Flyer Engine works fully offline.
Windows may warn "unknown publisher" (the app isn't code-signed yet): More info > Run anyway.

SHA-256:
${fs
  .readdirSync(outDir)
  .filter((f) => f.endsWith('-setup.exe') && f.includes(version))
  .map((f) => `  ${sha256(path.join(outDir, f))}  ${f}`)
  .join('\n')}
`;
fs.writeFileSync(path.join(outDir, 'README.txt'), readme);
console.log(`\n${made.length} installer(s) built; release/README.txt written.`);
