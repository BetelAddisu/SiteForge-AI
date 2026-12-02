#!/usr/bin/env node
/** Copy a website two ways (rebuild with templates / copy directly), each into a new project.
 *   URL=https://... BASE_URL=... E2E_CREDENTIALS=... SHOTS_DIR=docs/copy node scripts/e2e/preview-copy-compare.mjs */
import { readFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const base = new URL(process.env.BASE_URL); const origin = base.origin;
const site = process.env.URL || 'https://getbootstrap.com/docs/5.3/examples/product/';
const creds = JSON.parse(readFileSync(process.env.E2E_CREDENTIALS, 'utf8'));
const shots = process.env.SHOTS_DIR || '.'; mkdirSync(shots, { recursive: true });
const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', ...(proxy ? { proxy: { server: proxy } } : {}) });
const context = await browser.newContext({ ignoreHTTPSErrors: Boolean(proxy), viewport: { width: 1400, height: 950 } });
await context.route((u) => u.origin !== origin && !u.hostname.endsWith('supabase.co'), (r) => r.abort());
const page = await context.newPage(); page.setDefaultTimeout(60000);
const errors = []; page.on('pageerror', (e) => errors.push(e.message.slice(0, 160)));
const results = []; const check = (n, ok, d = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? '  — ' + d : ''}`); };
const made = [];
try {
  await page.goto(base.toString()); await page.goto(`${origin}/login`); await page.waitForLoadState('networkidle').catch(() => {}); await page.waitForTimeout(500);
  await page.fill('#email', creds.email); await page.fill('#password', creds.password);
  await Promise.all([page.waitForURL((u) => !u.pathname.startsWith('/login')), page.click('button[type=submit]')]);
  const pid = await page.evaluate(async () => (await (await fetch('/api/projects', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ businessName: 'E2E copy test (auto-deleted)', industry: 'Bakery', description: 'Family bakery in Addis Ababa: bread, cakes and coffee.', mainService: 'Wedding cakes', services: ['Bread', 'Coffee'], contact: { email: 'hi@bakery.example' } }) })).json()).project.id);
  made.push(pid);
  await page.goto(`${origin}/projects/${pid}`);
  await page.click('[data-testid=plan-mode-url]');
  await page.fill('[data-testid=plan-url]', site);
  await page.locator('[data-testid=plan-as-copy]').check();
  // A. rebuild with templates
  await page.click('[data-testid=make-plan]');
  await page.locator('[data-testid=plan], [data-testid=plan-card] .text-red-700').first().waitFor({ timeout: 90000 });
  const err = (await page.locator('[data-testid=plan-card] .text-red-700').count()) ? await page.locator('[data-testid=plan-card] .text-red-700').innerText() : '';
  check('rebuild plan made', !err, err);
  if (!err) {
    console.log('   ', (await page.locator('[data-testid=plan]').innerText()).replace(/\n+/g, ' | ').slice(0, 700));
    const boxes = page.locator('[data-testid=plan] input[type=checkbox]'); const n = await boxes.count();
    for (let i = 1; i < n; i++) await boxes.nth(i).uncheck();
    await page.click('[data-testid=generate-plan]');
    await page.locator('[data-testid=plan-done], [data-testid=plan-card] .text-red-700').first().waitFor({ timeout: 300000 });
    const e2 = (await page.locator('[data-testid=plan-card] .text-red-700').count()) ? await page.locator('[data-testid=plan-card] .text-red-700').innerText() : '';
    check('rebuilt site generated into a new project', !e2, e2);
    const link = await page.locator('[data-testid=plan-done] a').first().getAttribute('href');
    if (link) made.push(link.split('/').pop());
  }
  // B. copy directly
  await page.click('[data-testid=copy-direct]');
  await page.locator('[data-testid=plan-done], [data-testid=plan-card] .text-red-700').first().waitFor({ timeout: 300000 });
  await page.waitForTimeout(500);
  const e3 = (await page.locator('[data-testid=plan-card] .text-red-700').count()) ? await page.locator('[data-testid=plan-card] .text-red-700').innerText() : '';
  check('direct copy into a new project', !e3, e3);
  const link2 = await page.locator('[data-testid=plan-done] a').first().getAttribute('href');
  if (link2) made.push(link2.split('/').pop());
  for (const [i, id] of made.slice(1).entries()) {
    const info = await page.evaluate(async (id) => ({ pages: (await (await fetch(`/api/projects/${id}/pages`)).json()).pages?.map((p) => p.title), name: (await (await fetch(`/api/projects/${id}`)).json()).project?.businessName }), id);
    console.log(`   result ${i + 1}: ${info.name} — pages: ${info.pages?.join(', ')}`);
    await page.goto(`${origin}/api/projects/${id}/render`, { waitUntil: 'load' }); await page.waitForTimeout(2000);
    await page.screenshot({ path: `${shots}/result-${i + 1}.png`, fullPage: true });
    await page.goto(`${origin}/projects`);
  }
  check('no page errors', errors.length === 0, errors.join(' | ').slice(0, 200));
} catch (e) {
  check('script ran to the end', false, String(e.message).slice(0, 300));
  await page.screenshot({ path: `${shots}/copy-failure.png` }).catch(() => {});
} finally {
  if (!process.env.KEEP) { await page.goto(`${origin}/projects`).catch(() => {}); for (const id of made) console.log('cleanup', id, await page.evaluate(async (id) => (await fetch(`/api/projects/${id}`, { method: 'DELETE' })).status, id).catch(() => 'error')); }
  await browser.close();
}
const failed = results.filter((r) => !r).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
process.exit(failed ? 1 : 0);
