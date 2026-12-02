#!/usr/bin/env node
/**
 * Import the template library on a deployed preview, logged in as an admin
 * test account. Same calls as the Admin page "Import new kits" button.
 *
 *   BASE_URL="https://<preview>/?_vercel_share=..." E2E_CREDENTIALS=... \
 *   [REIMPORT=1] [LIMIT=5] node scripts/e2e/preview-import-library.mjs
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const base = new URL(process.env.BASE_URL);
const creds = JSON.parse(readFileSync(process.env.E2E_CREDENTIALS, 'utf8'));
const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/opt/pw-browsers/chromium', ...(proxy ? { proxy: { server: proxy } } : {}) });
const ctx = await browser.newContext({ ignoreHTTPSErrors: Boolean(proxy) });
const page = await ctx.newPage();
page.setDefaultTimeout(90000);
let failed = 0;
try {
  await page.goto(base.toString(), { waitUntil: 'domcontentloaded' });
  await page.goto(`${base.origin}/login`, { waitUntil: 'domcontentloaded' });
  // Wait until React has hydrated the form, or typed values get wiped.
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.waitForTimeout(500);
  await page.fill('#email', creds.email);
  await page.fill('#password', creds.password);
  await Promise.all([page.waitForURL((u) => !u.pathname.startsWith('/login')), page.click('button[type=submit]')]);

  const list = await page.evaluate(async () => { const r = await fetch('/api/admin/library'); return { status: r.status, body: await r.json() }; });
  if (list.status !== 200) throw new Error(`list failed: ${list.status} ${JSON.stringify(list.body).slice(0, 200)}`);
  let todo = list.body.zips.filter((z) => process.env.REIMPORT || !z.imported);
  if (process.env.LIMIT) todo = todo.slice(0, Number(process.env.LIMIT));
  console.log(`${list.body.zips.length} kits in storage, ${list.body.zips.filter((z) => z.imported).length} already imported, importing ${todo.length}`);

  const roleTotals = {};
  const concurrency = Number(process.env.CONCURRENCY || 3);
  let next = 0;
  let done = 0;
  const worker = async () => {
    while (next < todo.length) {
      const z = todo[next++];
      const t0 = Date.now();
      const r = await page.evaluate(async (zip) => {
        const res = await fetch('/api/admin/library', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ zip }) });
        return { status: res.status, body: await res.json().catch(() => ({})) };
      }, z.zip).catch((e) => ({ status: 0, body: { error: String(e.message).slice(0, 120) } }));
      const secs = ((Date.now() - t0) / 1000).toFixed(1);
      done++;
      if (r.status === 200) {
        for (const [role, n] of Object.entries(r.body.roles || {})) roleTotals[role] = (roleTotals[role] || 0) + n;
        console.log(`${done}/${todo.length} OK   ${r.body.kit} — ${r.body.pages} pages, ${r.body.sections} sections, replaced ${r.body.replacedOld ?? 0} old (${secs}s)`);
      } else {
        failed++;
        console.log(`${done}/${todo.length} FAIL ${z.zip} — ${r.status} ${r.body.error || ''}`);
      }
    }
  };
  await Promise.all(Array.from({ length: concurrency }, worker));
  console.log('\nSections by role:', JSON.stringify(roleTotals));
} catch (e) {
  failed++;
  console.log('ERROR', e.message);
} finally {
  await browser.close();
}
process.exit(failed ? 1 : 0);
