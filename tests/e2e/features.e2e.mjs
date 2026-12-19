import path from 'node:path';
import { check, clickButton, failed, fillShow, FIXTURES, openBrowser } from './lib.mjs';

export default async function () {
  const { browser, page, errors } = await openBrowser();
  try {
    check('9:16 off by default', !await page.$eval('[data-version=portrait916]', (el) => el.checked));
    await fillShow(page, { photos: [path.join(FIXTURES, 'band1.jpg')], headliner: 'TEST BAND', date: '2026-11-21', venue: 'Test venue' });
    await page.click('[data-testid=find-subject]');
    await page.select('[data-testid=date-style]', 'numeric');
    const count = await page.$eval('[data-testid=batch-count]', (el) => Number(el.textContent.replace(/\D/g, '')));
    await page.click('[data-version=portrait916]');
    check('9:16 doubles the live batch count', await page.$eval('[data-testid=batch-count]', (el) => Number(el.textContent.replace(/\D/g, ''))) === count * 2);
    await page.click('.show-dialog button[type=submit]');
    await page.waitForFunction(() => window.__flyer.useProject.getState().variants.length > 0 && !window.__flyer.useProject.getState().busy && document.querySelectorAll('.card img').length === document.querySelectorAll('.card').length);
    const generated = await page.evaluate(async () => {
      const { useProject, pngOf: renderPng } = window.__flyer;
      const p = useProject.getState(), tall = p.variants.filter((v) => v.doc.artboard.presetId === 'portrait-9x16');
      const png = await createImageBitmap(await renderPng(tall[0].doc));
      const dates = [...new Set(p.variants.flatMap((v) => v.doc.elements.filter((e) => e.bind === 'date').map((e) => e.text)))];
      return { tall: tall.length, total: p.variants.length, width: png.width, height: png.height, dates, dateStyle: p.show.dateStyle };
    });
    check('9:16 PNG is 1080×1920, one of each flyer in each format', generated.width === 1080 && generated.height === 1920 && generated.tall * 2 === generated.total, JSON.stringify(generated));
    check('numeric date style reaches all layouts', generated.dates.every((d) => d.startsWith('11/21/2026')) && generated.dateStyle.preset === 'numeric');
    await page.select('[data-facet=format]', 'portrait-9x16');
    check('gallery format filter', await page.$$eval('.card', (els) => els.length) === generated.tall);
    await page.click('[data-facet=reset]');
    await page.click('.card .thumb-btn');
    await page.waitForSelector('.stage-wrap');
    await page.evaluate(() => window.__flyer.useDoc.getState().addText({ text: 'EDIT ME', x: 0.2, y: 0.4, w: 0.5, fontSize: 0.06 }));
    await new Promise((r) => setTimeout(r, 300));
    const position = await page.evaluate(() => {
      const el = document.querySelector('.stage-wrap'), r = el.getBoundingClientRect(), d = window.__flyer.useDoc.getState();
      const ab = d.doc.artboard, z = Math.min((r.width - 80) / ab.width, (r.height - 80) / ab.height);
      return { x: r.x + (r.width - ab.width * z) / 2 + ab.width * 0.35 * z, y: r.y + (r.height - ab.height * z) / 2 + ab.height * 0.4 * z + 8 };
    });
    await page.mouse.click(position.x, position.y);
    await page.mouse.click(position.x, position.y);
    await page.waitForSelector('[data-testid=canvas-text-editor]');
    await page.focus('[data-testid=canvas-text-editor]');
    // Selected directly: Ctrl+A could arrive before the editor was ready, and the text was added to the old one.
    await page.$eval('[data-testid=canvas-text-editor]', (e) => e.select());
    await page.keyboard.type('EDITED ON CANVAS');
    await page.keyboard.down('Control'); await page.keyboard.press('Enter'); await page.keyboard.up('Control');
    const typed = await page.evaluate(() => ({ texts: window.__flyer.useDoc.getState().doc.elements.filter((e) => e.type === 'text').map((e) => e.text.slice(0, 30)), open: !!document.querySelector('[data-testid=canvas-text-editor]') }));
    check('canvas text edits are committed', typed.texts.includes('EDITED ON CANVAS'), JSON.stringify(typed));
    const badge = await page.$eval('.zoom-badge', (el) => el.textContent);
    await page.mouse.move(position.x, position.y);
    await page.keyboard.down('Control'); await page.mouse.wheel({ deltaY: -300 }); await page.keyboard.up('Control');
    await new Promise((r) => setTimeout(r, 100));
    check('Ctrl-wheel changes canvas zoom', await page.$eval('.zoom-badge', (el) => el.textContent) !== badge);
    await clickButton(page, '.zoom-badge', 'Fit');
    check('Fit resets view', await page.$eval('.zoom-badge', (el) => el.textContent) === badge);
    await page.keyboard.down('Space');
    await page.mouse.move(position.x, position.y); await page.mouse.down();
    await page.mouse.move(position.x + 35, position.y + 20, { steps: 4 }); await page.mouse.up();
    await page.keyboard.up('Space');
    check('Space-drag pans the canvas', await page.$eval('.stage-wrap', (el) => Number(el.dataset.viewPanX) > 20 && Number(el.dataset.viewPanY) > 10));
    await clickButton(page, '.zoom-badge', 'Fit');
    await page.evaluate(() => window.__flyer.useDoc.getState().addText({ text: 'SECOND', x: 0.2, y: 0.6, w: 0.5, fontSize: 0.06 }));
    await new Promise((r) => setTimeout(r, 100));
    await page.click('.layers li:first-child');
    await page.keyboard.down('Shift'); await page.click('.layers li:nth-child(2)'); await page.keyboard.up('Shift');
    const multi = await page.evaluate(() => { const s = window.__flyer.useDoc.getState(); return { ids: s.selectedIds, xs: s.doc.elements.filter((e) => s.selectedIds.includes(e.id)).map((e) => e.x) }; });
    await page.keyboard.press('ArrowRight');
    check('shift selection and group nudge', multi.ids.length === 2 && await page.evaluate(({ ids, xs }) => { const s = window.__flyer.useDoc.getState(); return s.doc.elements.filter((e) => ids.includes(e.id)).every((e, i) => e.x > xs[i]); }, multi));
    const group = await page.evaluate(() => {
      const s = window.__flyer.useDoc.getState(), ab = s.doc.artboard;
      const els = s.doc.elements.filter((e) => s.selectedIds.includes(e.id));
      const r = document.querySelector('.stage-wrap').getBoundingClientRect();
      const z = Math.min((r.width - 80) / ab.width, (r.height - 80) / ab.height);
      const right = Math.max(...els.map((e) => (e.x + e.w) * ab.width));
      const bottom = Math.max(...els.map((e) => { const b = window.__flyer.textBox(e, ab.width, ab.height); return b.y + b.h; }));
      return { x: r.x + (r.width - ab.width * z) / 2 + right * z, y: r.y + (r.height - ab.height * z) / 2 + bottom * z, widths: els.map((e) => e.w), past: s.past.length };
    });
    await page.mouse.move(group.x, group.y); await page.mouse.down();
    await page.mouse.move(group.x + 25, group.y + 25, { steps: 6 }); await page.mouse.up();
    const resized = await page.evaluate(() => { const s = window.__flyer.useDoc.getState(); return { widths: s.doc.elements.filter((e) => s.selectedIds.includes(e.id)).map((e) => e.w), past: s.past.length }; });
    check('group corner resize changes both layers in one undo step', resized.widths.every((w, i) => w > group.widths[i]) && resized.past === group.past + 1, JSON.stringify({ group, resized }));
    await page.keyboard.down('Control'); await page.keyboard.press('z'); await page.keyboard.up('Control');
    check('group resize undo restores both widths', await page.evaluate((widths) => { const s = window.__flyer.useDoc.getState(); return s.doc.elements.filter((e) => s.selectedIds.includes(e.id)).every((e, i) => Math.abs(e.w - widths[i]) < 0.000001); }, group.widths));
    await clickButton(page, '.toolbar', 'Gallery');
    await page.waitForSelector('.gallery-bar');
    await clickButton(page, '.gallery-bar', 'Show details');
    await page.waitForSelector('[data-testid=date-style]');
    check('date options persist when reopening Show details', await page.$eval('[data-testid=date-style]', (el) => el.value) === 'numeric');
    check('free with rsvp checkbox exists', await page.$eval('[data-testid=free-with-rsvp]', (el) => el !== null));
    await page.click('[data-testid=free-with-rsvp]');
    check('free with rsvp toggles', await page.$eval('[data-testid=free-with-rsvp]', (el) => el.checked));
    await page.click('[data-testid=photo-clean]');
    await page.waitForSelector('[data-testid=clean-panel]');
    check('clean-up panel exposes preview and brush', await page.$eval('[data-testid=clean-panel]', (el) => el.textContent.includes('Brush') && el.textContent.includes('Preview patch fill')));
    const region = await page.$eval('[data-testid=clean-panel] svg', (el) => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
    await page.mouse.move(region.x + region.w * 0.08, region.y + region.h * 0.08); await page.mouse.down();
    await page.mouse.move(region.x + region.w * 0.1, region.y + region.h * 0.1, { steps: 3 }); await page.mouse.up();
    await clickButton(page, '[data-testid=clean-panel]', 'Preview patch fill');
    await page.waitForFunction(() => { const b = [...document.querySelectorAll('[data-testid=clean-panel] button')].find((b) => b.textContent === 'Apply preview'); return b && !b.disabled || document.querySelector('[data-testid=clean-panel] [role=alert]'); }, { timeout: 60000 });
    check('worker prepares a reversible cleanup preview', !await page.$('[data-testid=clean-panel] [role=alert]'));
    await clickButton(page, '[data-testid=clean-panel]', 'Apply preview');
    await page.waitForSelector('[data-testid=photo-revert]');
    check('applied repair offers Revert', !!await page.$('[data-testid=photo-revert]'));
    // Clean-up AI pack (M3): the detector finds drawn text, AI fill erases it (in-page, deterministic image).
    const aiRes = await page.evaluate(async () => {
      const W = 800, H = 600;
      const c = new OffscreenCanvas(W, H);
      const g = c.getContext('2d', { willReadFrequently: true });
      const sky = g.createLinearGradient(0, 0, 0, H);
      sky.addColorStop(0, '#6a8fb5'); sky.addColorStop(1, '#c9d8e6');
      g.fillStyle = sky; g.fillRect(0, 0, W, H);
      g.fillStyle = '#ffffff'; g.font = 'bold 64px sans-serif'; g.fillText('BRAILLE 16 ENE', 120, 330);
      const t0 = performance.now();
      const boxes = await window.__flyer.ai.findText(await c.convertToBlob());
      const tText = performance.now() - t0;
      const hit = boxes.find((b) => b.x < 0.3 && b.x + b.w > 0.6 && b.y < 0.5 && b.y + b.h > 0.5);
      if (!hit) return { boxes, found: false };
      const img = g.getImageData(0, 0, W, H);
      const mask = new Uint8Array(W * H).fill(255);
      const grow = 4; // as the app's AI fill does (0.6% of the short side)
      for (let y = Math.max(0, Math.floor(hit.y * H) - grow); y < Math.min(H, Math.ceil((hit.y + hit.h) * H) + grow); y++) for (let x = Math.max(0, Math.floor(hit.x * W) - grow); x < Math.min(W, Math.ceil((hit.x + hit.w) * W) + grow); x++) mask[y * W + x] = 0;
      const t1 = performance.now();
      const out = await window.__flyer.ai.inpaint(img, mask);
      const tFill = performance.now() - t1;
      // White text pixels left in the line (the sky there is ~#9db5cd, never near white).
      let white = 0, inMask = 0, before = 0;
      for (let y = 270; y < 340; y++) for (let x = 120; x < 640; x++) {
        const i = (y * W + x) * 4;
        if (img.data[i] > 235 && img.data[i + 1] > 235 && img.data[i + 2] > 235) before++;
        if (out[i] > 235 && out[i + 1] > 235 && out[i + 2] > 235) { white++; if (!mask[y * W + x]) inMask++; }
      }
      return { found: true, white, inMask, before, hit: [hit.x * W, hit.y * H, (hit.x + hit.w) * W, (hit.y + hit.h) * H].map(Math.round), n: boxes.length, tText: Math.round(tText), tFill: Math.round(tFill) };
    });
    check('AI pack: finds drawn text, AI fill erases it', aiRes.found && aiRes.white < 50, JSON.stringify(aiRes));
    await page.click('[data-testid=photo-clean]');
    await page.waitForSelector('[data-testid=clean-panel] [data-testid=find-text]');
    await page.click('[data-testid=find-text]');
    await page.waitForFunction(() => !document.querySelector('[data-testid=find-text]')?.disabled, { timeout: 60000 });
    const region2 = await page.$eval('[data-testid=clean-panel] svg', (el) => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
    await page.mouse.move(region2.x + region2.w * 0.1, region2.y + region2.h * 0.1); await page.mouse.down();
    await page.mouse.move(region2.x + region2.w * 0.25, region2.y + region2.h * 0.2, { steps: 3 }); await page.mouse.up();
    await page.click('[data-testid=ai-fill]');
    await page.waitForFunction(() => { const b = [...document.querySelectorAll('[data-testid=clean-panel] button')].find((b) => b.textContent === 'Apply preview'); return b && !b.disabled || document.querySelector('[data-testid=clean-panel] [role=alert]'); }, { timeout: 120000 });
    const aiAlert = await page.$eval('[data-testid=clean-panel] [role=alert]', (e) => e.textContent).catch(() => '');
    check('Clean… → Find text (AI) + Preview AI fill gives a preview', !aiAlert || aiAlert === 'No text found.', aiAlert);
    if (!aiAlert || aiAlert === 'No text found.') await clickButton(page, '[data-testid=clean-panel]', 'Apply preview').catch(() => {});
    check('no browser errors', errors.length === 0, errors.join(' | '));
  } finally { await browser.close(); }
  return failed();
}
