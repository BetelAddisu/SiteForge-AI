#!/usr/bin/env node
/** A second website in a project (Betel, 10 Dec): the "replace or new project" choice is visible,
 *  "See the preview" shows the new site, a new project's link opens its preview; a plain ZIP of
 *  photos (bulk downloader) is read in the Social tab. Generation runs without AI (useAI:false).
 *   BASE_URL=... E2E_CREDENTIALS=... SHOTS_DIR=docs/social node scripts/e2e/preview-second-site.mjs */
import { readFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const sharp = require('sharp');
const JSZip = require('jszip');
const base = new URL(process.env.BASE_URL); const origin = base.origin;
const creds = JSON.parse(readFileSync(process.env.E2E_CREDENTIALS, 'utf8'));
const shots = process.env.SHOTS_DIR || '.'; mkdirSync(shots, { recursive: true });
const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/opt/pw-browsers/chromium', ...(proxy ? { proxy: { server: proxy } } : {}) });
const context = await browser.newContext({ ignoreHTTPSErrors: Boolean(proxy), viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 2 });
await context.route((u) => !(u.protocol === 'data:' || u.protocol === 'blob:' || u.origin === origin || u.hostname.endsWith('supabase.co') || /fonts\.(googleapis|gstatic)\.com$/.test(u.hostname)), (r) => r.abort());
await context.route((u) => u.pathname.endsWith('/generate'), async (r) => r.continue({ postData: JSON.stringify({ ...JSON.parse(r.request().postData() || '{}'), useAI: false }) }));
const page = await context.newPage(); page.setDefaultTimeout(60000);
const dialogs = []; page.on('dialog', (d) => { dialogs.push(d.message()); void d.accept(); });
const errors = []; page.on('pageerror', (e) => errors.push(e.message.slice(0, 160)));
const results = []; const check = (n, ok, d = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? '  — ' + d : ''}`); };
const projects = [];
const frameHtml = async () => page.frameLocator('iframe[title="Website Preview"]').locator('html').evaluate((h) => h.outerHTML.length + ':' + (h.querySelector('[data-id]')?.getAttribute('data-id') ?? '')).catch(() => '');
const planWith = async (idx) => {
  await page.click('[data-testid=tab-overview]');
  await page.waitForFunction(() => document.querySelectorAll('[data-testid=plan-kit] option').length > 3);
  await page.selectOption('[data-testid=plan-kit]', await page.locator('[data-testid=plan-kit] option').nth(idx).getAttribute('value'));
  await page.click('[data-testid=make-plan]');
  await page.locator('[data-testid=plan]').waitFor();
  for (const cb of await page.locator('[data-testid=plan] input[type=checkbox]').all()) await cb.uncheck();
};
const generate = async () => { await page.click('[data-testid=generate-plan]'); await page.locator('[data-testid=plan-done], .text-red-700').first().waitFor({ timeout: 180000 }); };
try {
  await page.goto(base.toString()); await page.goto(`${origin}/login`); await page.waitForLoadState('networkidle').catch(() => {}); await page.waitForTimeout(500);
  await page.fill('#email', creds.email); await page.fill('#password', creds.password);
  await Promise.all([page.waitForURL((u) => !u.pathname.startsWith('/login')), page.click('button[type=submit]')]);
  const id = await page.evaluate(async () => (await (await fetch('/api/projects', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ businessName: 'E2E second site (auto-deleted)', industry: 'Hair salon', description: 'A friendly hair salon.' }) })).json()).project.id);
  projects.push(id);
  await page.goto(`${origin}/projects/${id}`); await page.waitForLoadState('networkidle').catch(() => {});

  // 1. First website: no choice shown (nothing to replace); "See the preview" opens it.
  await planWith(2);
  check('first site: no replace/new-project choice', (await page.locator('[data-testid=plan-target]').count()) === 0);
  await generate();
  await page.click('[data-testid=plan-see-preview]');
  await page.locator('iframe[title="Website Preview"]').waitFor();
  await page.waitForTimeout(2500);
  const first = await frameHtml();
  check('first site: "See the preview" shows it', Boolean(first), first);

  // 2. Second website in the same project: the choice is visible, Replace is the default, the preview changes.
  await planWith(3);
  const target = page.locator('[data-testid=plan-target]');
  check('second site: the choice is shown, keeping the old site is the default', (await target.isVisible()) && (await page.locator('[data-testid=plan-as-copy]').isChecked()));
  check('second site: default button says new project', /new project/i.test(await page.locator('[data-testid=generate-plan]').innerText()));
  await page.locator('[data-testid=plan-card]').screenshot({ path: `${shots}/plan-replace-or-new.png` });
  await page.check('[data-testid=plan-replace]');
  check('second site: after choosing Replace, the button says it replaces', /replace/i.test(await page.locator('[data-testid=generate-plan]').innerText()));
  await generate();
  check('second site: asked before replacing', dialogs.some((m) => /replaces/i.test(m)));
  await page.click('[data-testid=plan-see-preview]');
  await page.waitForTimeout(3000);
  const second = await frameHtml();
  check('second site: preview shows the new site', Boolean(second) && second !== first, `${first} → ${second}`);

  // 3. Third, into a new project: the link opens that project's preview.
  await planWith(4);
  check('new project: is the default again (not remembered from last time)', await page.locator('[data-testid=plan-as-copy]').isChecked());
  await page.check('[data-testid=plan-as-copy]');
  check('new project: button says so', /new project/i.test(await page.locator('[data-testid=generate-plan]').innerText()));
  await generate();
  const doneText = await page.locator('[data-testid=plan-done]').innerText();
  check('new project: message says this project still has the old one', /still shows the old one/.test(doneText), doneText.slice(0, 120));
  await page.click('[data-testid=plan-see-preview]');
  await page.waitForURL((u) => u.pathname !== `/projects/${id}`, { timeout: 30000 });
  const newId = new URL(page.url()).pathname.split('/')[2]; if (newId && newId !== id) projects.push(newId);
  await page.locator('iframe[title="Website Preview"]').waitFor({ timeout: 30000 });
  await page.waitForTimeout(2500);
  const third = await frameHtml();
  check('new project: opens on its Preview tab with the new site', newId !== id && Boolean(third) && third !== second, third);

  // 4. Social: a plain ZIP of photos (as a bulk downloader gives) is read.
  await page.goto(`${origin}/projects/${id}?tab=social`); await page.locator('[data-testid=social-studio]').waitFor();
  const zip = new JSZip();
  for (const [i, c] of [[1, { r: 200, g: 120, b: 90 }], [2, { r: 60, g: 90, b: 140 }]]) zip.file(`client.photos/post_${i}.jpg`, await sharp({ create: { width: 900, height: 900, channels: 3, background: c } }).jpeg().toBuffer());
  const buf = await zip.generateAsync({ type: 'nodebuffer' });
  await page.check("[data-testid=social-rights]");
  await page.setInputFiles('[data-testid=social-zip]', { name: 'client-photos.zip', mimeType: 'application/zip', buffer: buf });
  await page.waitForFunction(() => /2 photo/i.test(document.querySelector('[data-testid=social-studio]')?.textContent ?? ''), null, { timeout: 30000 }).catch(() => {});
  const studio = await page.locator('[data-testid=social-studio]').innerText();
  check('plain ZIP of photos: 2 photos listed', /\b2 photo/i.test(studio), (studio.match(/[^\n]*photo[^\n]*/gi) ?? []).slice(0, 3).join(' | '));
  await page.locator('[data-testid=social-studio]').screenshot({ path: `${shots}/social-plain-zip.png` });
  check('no page errors', errors.length === 0, errors.slice(0, 2).join(' | '));
} catch (e) {
  check('script ran to the end', false, String(e.message).slice(0, 300));
  await page.screenshot({ path: `${shots}/second-site-error.png` }).catch(() => {});
} finally {
  for (const p of projects) console.log(`cleanup: deleted ${p} (${await page.evaluate(async (id) => (await fetch(`/api/projects/${id}`, { method: 'DELETE' })).status, p).catch(() => 'error')})`);
  await browser.close();
}
const failed = results.filter((r) => !r).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
process.exit(failed ? 1 : 0);
