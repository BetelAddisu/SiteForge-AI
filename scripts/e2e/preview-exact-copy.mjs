#!/usr/bin/env node
/** Exact copy: copy a licensed site, edit a text in the editor, AI rewrite, photos, save, preview.
 *   URL=https://… BASE_URL=… E2E_CREDENTIALS=… SHOTS_DIR=docs/copy node scripts/e2e/preview-exact-copy.mjs */
import { readFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const base = new URL(process.env.BASE_URL); const origin = base.origin;
const site = process.env.URL || 'https://ingenioso.themerex.net/';
const creds = JSON.parse(readFileSync(process.env.E2E_CREDENTIALS, 'utf8'));
const shots = process.env.SHOTS_DIR || '.'; mkdirSync(shots, { recursive: true });
const proxy = process.env.HTTPS_PROXY;
const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', ...(proxy ? { proxy: { server: proxy } } : {}) });
const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1500, height: 950 } });
// The test browser only reaches the app; the copied page's own files (on the original site) are blocked here.
await context.route((u) => u.origin !== origin && !u.hostname.endsWith('supabase.co') && !(process.env.ALLOW_HOST && u.hostname.endsWith(process.env.ALLOW_HOST)) && !/fonts\.(googleapis|gstatic)\.com|images\.unsplash\.com/.test(u.hostname), (r) => r.abort());
const page = await context.newPage(); page.setDefaultTimeout(60000);
const errors = []; page.on('pageerror', (e) => errors.push(e.message.slice(0, 160)));
const results = []; const check = (n, ok, d = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? '  — ' + d : ''}`); };
let pid = null;
try {
  await page.goto(base.toString()); await page.goto(`${origin}/login`); await page.waitForLoadState('networkidle').catch(() => {}); await page.waitForTimeout(500);
  await page.fill('#email', creds.email); await page.fill('#password', creds.password);
  await Promise.all([page.waitForURL((u) => !u.pathname.startsWith('/login')), page.click('button[type=submit]')]);
  pid = await page.evaluate(async () => (await (await fetch('/api/projects', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ businessName: 'E2E exact copy (auto-deleted)', industry: 'Creative studio', description: 'A video production studio in Addis Ababa.', mainService: 'Video production', contact: { email: 'hi@studio.example' } }) })).json()).project.id);
  const refused = await page.evaluate(async ({ pid, site }) => (await fetch(`/api/projects/${pid}/copy`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ url: site }) })).status, { pid, site });
  check('copy refused without the licence confirmation', refused === 400);
  const t0 = Date.now();
  const res = await page.evaluate(async ({ pid, site }) => { const r = await fetch(`/api/projects/${pid}/copy`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ url: site, rights: true, pages: true }) }); return { status: r.status, body: await r.json() }; }, { pid, site });
  check('site copied', res.status === 200, `${((Date.now() - t0) / 1000).toFixed(0)}s — ${JSON.stringify(res.body).slice(0, 300)}`);
  await page.goto(`${origin}/projects/${pid}/copy`);
  const fr = page.frameLocator('[data-testid=copy-canvas]');
  await fr.locator('[data-sf-t]').first().waitFor({ timeout: 60000 });
  const nTexts = await page.locator('[data-testid=copy-editor] aside li').count();
  check('editor lists the texts', nTexts > 5, `${nTexts} texts`);
  // click a heading on the page → selected in the list → type
  const h = fr.locator('h1[data-sf-t], h2[data-sf-t]').first();
  const hid = await h.getAttribute('data-sf-t');
  await h.click();
  await page.locator(`#sf-t-${hid}.ring-2`).waitFor({ timeout: 10000 });
  check('clicking a text on the page selects it in the list', true);
  await page.locator(`#sf-t-${hid} textarea`).fill('Stories that move people');
  await page.waitForTimeout(500);
  check('typing updates the page live', (await fr.locator(`[data-sf-t="${hid}"]`).innerText()).trim() === 'Stories that move people');
  await page.click('[data-testid=copy-save]');
  await page.getByText('Saved.', { exact: true }).waitFor({ timeout: 30000 });
  check('saved', true);
  await page.click('[data-testid=copy-ai]');
  await page.locator('[data-testid=copy-ai-bar], [data-testid=copy-editor] .bg-red-50').first().waitFor({ timeout: 150000 });
  const aiOk = await page.locator('[data-testid=copy-ai-bar]').count();
  check('AI suggested new texts', aiOk === 1, aiOk ? await page.locator('[data-testid=copy-ai-bar]').innerText() : await page.locator('[data-testid=copy-editor] .bg-red-50').innerText());
  if (aiOk) await page.click('[data-testid=copy-ai-accept]');
  await page.locator('aside button', { hasText: /^Images/ }).click();
  await page.click('[data-testid=copy-photos]');
  await page.locator('[data-testid=copy-photos-accept], [data-testid=copy-editor] .bg-red-50').first().waitFor({ timeout: 60000 });
  const ph = await page.locator('[data-testid=copy-photos-accept]').count();
  check('Unsplash photos suggested', ph === 1, ph ? '' : await page.locator('[data-testid=copy-editor] .bg-red-50').innerText());
  if (ph) await page.click('[data-testid=copy-photos-accept]');
  await page.click('[data-testid=copy-save]');
  await page.getByText('Saved.', { exact: true }).waitFor({ timeout: 30000 });
  await page.screenshot({ path: `${shots}/exact-copy-editor.png` });
  const saved = await page.evaluate(async (pid) => (await (await fetch(`/api/projects/${pid}/copy?page=`)).json()).page.edits, pid);
  check('edits stored (text + photos)', saved.texts?.[hid] !== undefined && Object.keys(saved.images ?? {}).length > 0, `${Object.keys(saved.texts ?? {}).length} texts, ${Object.keys(saved.images ?? {}).length} images`);
  const html = await page.evaluate(async (pid) => (await fetch(`/api/projects/${pid}/copy/render?page=`)).text(), pid);
  check('preview has the edits, no trackers', html.includes('images.unsplash.com') && !/googletagmanager/.test(html), `${(html.length / 1024).toFixed(0)} KB`);
  check('no page errors', errors.length === 0, errors.join(' | ').slice(0, 200));
} catch (e) {
  check('script ran to the end', false, String(e.message).slice(0, 300));
  await page.screenshot({ path: `${shots}/exact-copy-failure.png` }).catch(() => {});
} finally {
  if (pid && !process.env.KEEP) { await page.goto(`${origin}/projects`).catch(() => {}); console.log('cleanup', await page.evaluate(async (id) => (await fetch(`/api/projects/${id}`, { method: 'DELETE' })).status, pid).catch(() => 'error')); }
  await browser.close();
}
const failed = results.filter((r) => !r).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
process.exit(failed ? 1 : 0);
