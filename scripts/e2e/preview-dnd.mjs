#!/usr/bin/env node
/**
 * Phase 12 check on a deployed preview: drag on the canvas, in Layers, and from the library onto the page.
 *   BASE_URL=... E2E_CREDENTIALS=... SHOTS_DIR=docs/phase12 node scripts/e2e/preview-dnd.mjs
 */
import { readFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const base = new URL(process.env.BASE_URL); const origin = base.origin;
const creds = JSON.parse(readFileSync(process.env.E2E_CREDENTIALS, 'utf8'));
const shots = process.env.SHOTS_DIR || '.'; mkdirSync(shots, { recursive: true });
const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/opt/pw-browsers/chromium', ...(proxy ? { proxy: { server: proxy } } : {}) });
const context = await browser.newContext({ ignoreHTTPSErrors: Boolean(proxy), viewport: { width: 1500, height: 950 } });
await context.route((u) => u.origin !== origin && !u.hostname.endsWith('supabase.co'), (r) => r.abort());
const page = await context.newPage(); page.setDefaultTimeout(60000);
const errors = []; page.on('pageerror', (e) => errors.push(e.message.slice(0, 160)));
const results = []; const check = (n, ok, d = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? '  — ' + d : ''}`); };
const order = async () => page.evaluate(async (id) => { const r = await (await fetch(`/api/projects/${id}/editor`)).json(); return r.elementorData.elements.map((n) => n.id); }, projectId);
let projectId = null;
const block = (id, title) => ({ id, elType: 'container', settings: { padding: { unit: 'px', top: '60', bottom: '60', left: '20', right: '20' } }, elements: [{ id: `${id}h`, elType: 'widget', widgetType: 'heading', settings: { title } }] });
try {
  await page.goto(base.toString()); await page.goto(`${origin}/login`); await page.waitForLoadState('networkidle').catch(() => {}); await page.waitForTimeout(500);
  await page.fill('#email', creds.email); await page.fill('#password', creds.password);
  await Promise.all([page.waitForURL((u) => !u.pathname.startsWith('/login')), page.click('button[type=submit]')]);
  projectId = await page.evaluate(async (els) => {
    const r = await fetch('/api/projects', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ businessName: 'E2E drag test (auto-deleted)', industry: 'x', description: 'x' }) });
    const id = (await r.json()).project.id;
    await fetch(`/api/projects/${id}/editor`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ elementorData: { version: '0.4', elements: els } }) });
    return id;
  }, [block('blkAAAA', 'Block A'), block('blkBBBB', 'Block B'), block('blkCCCC', 'Block C')]);
  await page.goto(`${origin}/projects/${projectId}/editor`);
  const fr = page.frameLocator('[data-testid=canvas]');
  await fr.locator('[data-id=blkCCCC]').waitFor(); await page.waitForTimeout(1500);
  const frame = page.frames().find((f) => f !== page.mainFrame());
  const iframeBox = await page.locator('[data-testid=canvas]').boundingBox();

  // 1. Canvas: drag Block C above Block A
  const c = await fr.locator('[data-id=blkCCCC]').boundingBox();
  const a = await fr.locator('[data-id=blkAAAA]').boundingBox();
  // press in the block's top padding (not on its heading), so the whole block moves
  await page.mouse.move(c.x + 40, c.y + 10);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(c.x + 40, c.y + 10 + ((a.y + 5) - (c.y + 10)) * (i / 10), { steps: 2 });
  const lineShown = await frame.evaluate(() => getComputedStyle(document.getElementById('sf-drop')).display === 'block');
  await page.mouse.up();
  await page.waitForTimeout(600);
  check('canvas: drop line shows while dragging', lineShown);
  const canvasOrder = await fr.locator('[data-id^=blk]').evaluateAll((els) => els.filter((e) => /^blk\w{4}$/.test(e.getAttribute('data-id'))).map((e) => e.getAttribute('data-id')));
  check('canvas: Block C moved above Block A', canvasOrder.join() === 'blkCCCC,blkAAAA,blkBBBB', canvasOrder.join());

  // 2. Layers: drag the last row (Block B) above the first
  const rowB = page.locator('[data-testid=layers] [data-layer-id=blkBBBB]');
  const rowC = page.locator('[data-testid=layers] [data-layer-id=blkCCCC]');
  const dtl = await page.evaluateHandle(() => new DataTransfer());
  const cb = await rowC.boundingBox();
  const top = { clientX: cb.x + 20, clientY: cb.y + 1 };
  await rowB.dispatchEvent('dragstart', { dataTransfer: dtl });
  await rowC.dispatchEvent('dragover', { dataTransfer: dtl, ...top });
  await rowC.dispatchEvent('drop', { dataTransfer: dtl, ...top });
  await page.waitForTimeout(800);
  const layerOrder = await page.locator('[data-testid=layers] > ul > li > [data-layer-id]').evaluateAll((els) => els.map((e) => e.getAttribute('data-layer-id')));
  check('layers: Block B dragged to the top', layerOrder.join() === 'blkBBBB,blkCCCC,blkAAAA', layerOrder.join());

  // 3. Library → canvas: drop a hero section between the first two blocks
  await page.click('[data-testid=add-section]');
  await page.locator('[data-testid=library-card]').first().waitFor();
  const card = page.locator('[data-testid=library-card]').first();
  const second = await fr.locator('[data-id=blkCCCC]').boundingBox();
  const dataTransfer = await page.evaluateHandle(() => new DataTransfer());
  await card.dispatchEvent('dragstart', { dataTransfer });
  await page.locator('[data-testid=canvas-drop]').waitFor({ timeout: 5000 });
  const at = { clientX: iframeBox.x + second.x - iframeBox.x + 40, clientY: second.y + 4 };
  for (let i = 0; i < 3; i++) { await page.locator('[data-testid=canvas-drop]').dispatchEvent('dragover', { dataTransfer, ...at }); await page.waitForTimeout(150); }
  await page.locator('[data-testid=canvas-drop]').dispatchEvent('drop', { dataTransfer, ...at });
  await card.dispatchEvent('dragend', { dataTransfer });
  await page.waitForFunction(() => !document.querySelector('[data-testid=library-card] .animate-spin'), null, { timeout: 45000 });
  await page.waitForTimeout(1500);
  const afterLib = await fr.locator('.elementor-section-wrap > [data-id]').evaluateAll((els) => els.map((e) => e.getAttribute('data-id')));
  check('library: section dropped between Block B and Block C', afterLib.length === 4 && afterLib[0] === 'blkBBBB' && afterLib[2] === 'blkCCCC', afterLib.join());
  await page.screenshot({ path: `${shots}/editor-after-drags.png` });

  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await page.getByText('Saved', { exact: true }).waitFor({ timeout: 45000 });
  const saved = await order();
  check('saved order matches', saved.length === 4 && saved[0] === 'blkBBBB' && saved[2] === 'blkCCCC' && saved[3] === 'blkAAAA', saved.join());
  check('no page errors', errors.length === 0, errors.join(' | ').slice(0, 200));
} catch (e) {
  check('script ran to the end', false, String(e.message).slice(0, 300));
  await page.screenshot({ path: `${shots}/dnd-failure.png` }).catch(() => {});
} finally {
  if (projectId && !process.env.KEEP) {
    await page.goto(`${origin}/projects`).catch(() => {});
    console.log('cleanup', await page.evaluate(async (id) => (await fetch(`/api/projects/${id}`, { method: 'DELETE' })).status, projectId).catch(() => 'error'));
  }
  await browser.close();
}
const failed = results.filter((r) => !r).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
process.exit(failed ? 1 : 0);
