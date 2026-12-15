// Builds crates/flyer-imaging to public/wasm/flyer_imaging.wasm (no wasm-pack needed).
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const crate = path.join(root, 'crates/flyer-imaging');
const outDir = path.join(root, 'public/wasm');
execSync('cargo build --release --target wasm32-unknown-unknown', { cwd: crate, stdio: 'inherit' });
fs.mkdirSync(outDir, { recursive: true });
const src = path.join(crate, 'target/wasm32-unknown-unknown/release/flyer_imaging.wasm');
const dest = path.join(outDir, 'flyer_imaging.wasm');
fs.copyFileSync(src, dest);
console.log(`Built ${dest} (${(fs.statSync(dest).size / 1024).toFixed(1)} KB)`);
