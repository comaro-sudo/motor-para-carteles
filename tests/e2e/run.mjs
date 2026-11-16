/**
 * End-to-end test runner.
 *   node tests/e2e/run.mjs generator   → web build in headless Edge (default)
 *   node tests/e2e/run.mjs braille     → real show from reference/test-shows/braille (skipped if absent)
 *   node tests/e2e/run.mjs desktop     → the release exe (build it first: npx tauri build --no-bundle)
 * Builds the web app, serves it with `vite preview` on :4173, runs the test, stops everything.
 */
import { spawn, execSync } from 'node:child_process';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT } from './lib.mjs';

const name = process.argv[2] ?? 'generator';
const file = path.join(ROOT, 'tests/e2e', `${name}.e2e.mjs`);

const waitFor = async (url, ms = 30000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`${url} did not start`);
};

let server;
let code = 1;
try {
  if (name !== 'desktop') {
    console.log('building…');
    execSync('npm run build', { cwd: ROOT, stdio: 'ignore' });
    const vite = path.join(ROOT, 'node_modules/vite/bin/vite.js');
    server = spawn(process.execPath, [vite, 'preview', '--port', '4173', '--strictPort'], { cwd: ROOT, stdio: 'ignore' });
    await waitFor('http://localhost:4173');
  }
  const mod = await import(pathToFileURL(file).href);
  code = (await mod.default()) ? 1 : 0;
} catch (e) {
  console.error(e);
} finally {
  // Kill the whole process tree (vite may spawn children).
  if (server?.pid) {
    try {
      execSync(`taskkill /pid ${server.pid} /T /F`, { stdio: 'ignore' });
    } catch {
      /* already gone */
    }
  }
}
console.log(code ? 'E2E FAILED' : 'E2E PASSED');
process.exit(code);
