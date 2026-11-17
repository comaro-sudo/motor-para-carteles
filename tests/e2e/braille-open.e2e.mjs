/** Opens the saved BRAILLE project (written by braille.e2e.mjs) and edits card 8 — the "edit it myself" path. */
import fs from 'node:fs';
import path from 'node:path';
import { check, failed, openBrowser, ROOT } from './lib.mjs';

const FILE = path.join(ROOT, 'reference/test-shows/braille/output/braille.flyer');

export default async function () {
  if (!fs.existsSync(FILE)) {
    console.log(`SKIP ${FILE} not found (run npm run test:e2e:braille first)`);
    return 0;
  }
  const { browser, page, errors } = await openBrowser({ lang: 'es-MX' });
  await page.waitForSelector('input[name=headliner]');
  await page.focus('input[name=headliner]');
  await page.keyboard.press('Escape'); // close the "New show" dialog
  page.on('dialog', (d) => d.accept());
  const [chooser] = await Promise.all([page.waitForFileChooser(), page.evaluate(() => void window.__flyer.actions.open())]);
  await chooser.accept([FILE]);
  await page.waitForFunction(() => document.querySelectorAll('.card').length > 0 && document.querySelectorAll('.card img').length === document.querySelectorAll('.card').length, { timeout: 300000 });
  check('project opens with all its flyers', true, `${await page.$$eval('.card', (c) => c.length)} cards`);
  const id = await page.evaluate(() => window.__flyer.useProject.getState().variants[7].id);
  await page.click(`.card[data-variant="${id}"] .thumb-btn`);
  await page.waitForSelector('.canvas-area');
  const layers = await page.$$eval('.layers li .lname', (l) => l.map((x) => x.textContent));
  check('card 8 opens in the editor with its layers', layers.length >= 5, JSON.stringify(layers));
  await page.screenshot({ path: path.join(ROOT, 'reference/test-shows/braille/output/_card08-in-editor.png') });
  check('no page errors', errors.length === 0, errors.join(' | '));
  await browser.close();
  return failed();
}
