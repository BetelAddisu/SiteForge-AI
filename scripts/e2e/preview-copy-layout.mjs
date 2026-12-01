#!/usr/bin/env node
/**
 * Phase 6 check on a preview: copy the layout of public pages into a project.
 *   BASE_URL=... E2E_CREDENTIALS=... URLS="https://a,https://b" SHOTS_DIR=docs/phase6 node scripts/e2e/preview-copy-layout.mjs
 */
import { readFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const base = new URL(process.env.BASE_URL); const origin = base.origin;
const creds = JSON.parse(readFileSync(process.env.E2E_CREDENTIALS, 'utf8'));
const shots = process.env.SHOTS_DIR || '.'; mkdirSync(shots, { recursive: true });
const urls = (process.env.URLS || '').split(',').filter(Boolean);
const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/opt/pw-browsers/chromium', ...(proxy ? { proxy: { server: proxy } } : {}) });
const page = await (await browser.newContext({ ignoreHTTPSErrors: Boolean(proxy), viewport: { width: 1280, height: 900 } })).newPage();
page.setDefaultTimeout(90000);
let failed = 0; const ids = [];
try {
  await page.goto(base.toString(), { waitUntil: 'domcontentloaded' });
  await page.goto(`${origin}/login`, { waitUntil: 'domcontentloaded' });
  await page.waitForLoadState('networkidle').catch(() => {}); await page.waitForTimeout(500);
  await page.fill('#email', creds.email); await page.fill('#password', creds.password);
  await Promise.all([page.waitForURL((u) => !u.pathname.startsWith('/login')), page.click('button[type=submit]')]);
  for (const [i, url] of urls.entries()) {
    const r = await page.evaluate(async (target) => {
      const p = await fetch('/api/projects', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ businessName: 'Addis Bloom Florists', industry: 'Florist', description: 'Fresh flowers and event decoration in Addis Ababa, delivered the same day.', mainService: 'Wedding flowers', services: ['Event decoration', 'Same-day delivery'], contact: { email: 'hello@addisbloom.example', phone: '+251 911 223344' } }) });
      const id = (await p.json()).project.id;
      const t0 = Date.now();
      const res = await fetch(`/api/projects/${id}/import-url`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ url: target }) });
      const body = await res.json().catch(() => ({}));
      const html = res.ok ? await (await fetch(`/api/projects/${id}/render`)).text() : '';
      return { id, status: res.status, body, ms: Date.now() - t0, hasName: html.includes('Addis Bloom'), size: html.length };
    }, url);
    ids.push(r.id);
    const ok = r.status === 200 && r.hasName;
    if (!ok) failed++;
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${url} — ${r.status} in ${(r.ms / 1000).toFixed(1)}s; sections: ${JSON.stringify(r.body.sections || r.body.error)}; style: ${JSON.stringify(r.body.style || {})}; ai: ${JSON.stringify(r.body.ai)}; slots: ${r.body.slots}; business name on page: ${r.hasName}`);
    if (r.status === 200) {
      await page.goto(`${origin}/api/projects/${r.id}/render`, { waitUntil: 'load' }).catch(() => {});
      await page.waitForTimeout(1500);
      await page.screenshot({ path: `${shots}/copied-${i + 1}.png`, fullPage: true }).catch(() => {});
    }
  }
} catch (e) { failed++; console.log('ERROR', e.message.slice(0, 200)); }
finally {
  for (const id of ids) await page.evaluate(async (pid) => fetch(`/api/projects/${pid}`, { method: 'DELETE' }), id).catch(() => {});
  console.log(`cleanup: deleted ${ids.length} test projects`);
  await browser.close();
}
process.exit(failed ? 1 : 0);
