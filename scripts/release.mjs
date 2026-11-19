// Builds the Windows x64 installer into release/ (docs/installer-plan.md §9):
//   Flyer-Engine_<version>_x64-setup.exe  downloads WebView2 while installing, only if Windows lacks it.
// After installing, the app works fully offline. (No fully-offline installer: user decision 2026-11-17.)
// Usage: npm run release
import { execSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const conf = JSON.parse(fs.readFileSync(path.join(root, 'src-tauri/tauri.conf.json'), 'utf8'));
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const version = conf.version;
if (pkg.version !== version) {
  console.error(`Version mismatch: package.json ${pkg.version} vs tauri.conf.json ${version}. Keep them in sync.`);
  process.exit(1);
}
const TARGET = 'x86_64-pc-windows-msvc';
const nsisDir = path.join(root, 'src-tauri/target', TARGET, 'release/bundle/nsis');
const outDir = path.join(root, 'release');
fs.mkdirSync(outDir, { recursive: true });

const variants = [{ suffix: 'x64-setup', mode: { type: 'embedBootstrapper', silent: true } }];

const sha256 = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

for (const v of variants) {
  console.log(`\n== ${v.suffix} (WebView2: ${v.mode.type})`);
  const override = path.join(outDir, `.tauri-${v.suffix}.json`);
  fs.writeFileSync(override, JSON.stringify({ bundle: { windows: { webviewInstallMode: v.mode } } }));
  try {
    execSync(`npx tauri build --target ${TARGET} --bundles nsis --config "${override}"`, { cwd: root, stdio: 'inherit' });
  } finally {
    fs.rmSync(override, { force: true });
  }
  const built = fs.readdirSync(nsisDir).find((f) => f.endsWith('-setup.exe') && f.includes(version));
  if (!built) throw new Error(`no installer for ${version} in ${nsisDir}`);
  const dest = path.join(outDir, `Flyer-Engine_${version}_${v.suffix}.exe`);
  fs.copyFileSync(path.join(nsisDir, built), dest);
  const mb = (fs.statSync(dest).size / 1e6).toFixed(1);
  console.log(`→ ${path.relative(root, dest)}  ${mb} MB  sha256 ${sha256(dest)}`);
}
