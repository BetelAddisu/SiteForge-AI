#!/usr/bin/env node
/** Matte theme (light + dark) and Copy directly with "keep from the original" options.
 *  Uses 1 AI request (Make a plan). TARGET=https://… sets the site to copy (default Ingenioso demo).
 *   BASE_URL=... E2E_CREDENTIALS=... SHOTS_DIR=docs/theme node scripts/e2e/preview-theme-copy.mjs */
import { readFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const base = new URL(process.env.BASE_URL); const origin = base.origin;
const creds = JSON.parse(readFileSync(process.env.E2E_CREDENTIALS, 'utf8'));
const shots = process.env.SHOTS_DIR || '.'; mkdirSync(shots, { recursive: true });
const target = process.env.TARGET || 'https://ingenioso.themerex.net/';
const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/opt/pw-browsers/chromium', ...(proxy ? { proxy: { server: proxy } } : {}) });
const allow = (u) => u.origin === origin || u.hostname.endsWith('supabase.co') || /fonts\.(googleapis|gstatic)\.com$/.test(u.hostname);
const context = await browser.newContext({ ignoreHTTPSErrors: Boolean(proxy), viewport: { width: 1440, height: 900 }, colorScheme: 'light' });
await context.route((u) => !allow(u), (r) => r.abort());
const page = await context.newPage(); page.setDefaultTimeout(60000);
const errors = []; page.on('pageerror', (e) => errors.push(e.message.slice(0, 160)));
const results = []; const check = (n, ok, d = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? '  — ' + d : ''}`); };
/** Contrast of text against its nearest opaque background. */
const contrastOf = (sel) => page.evaluate((s) => {
  const el = document.querySelector(s); if (!el) return 0;
  const rgb = (c) => (c.match(/[\d.]+/g) || []).map(Number);
  const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const textEl = el.querySelector('p, span, label, li') || el;
  const fg = rgb(getComputedStyle(textEl).color);
  let n = el, bg = null;
  while (n && !bg) { const c = rgb(getComputedStyle(n).backgroundColor); if (c.length >= 3 && (c[3] === undefined || c[3] > 0.9)) bg = c; n = n.parentElement; }
  bg = bg || [255, 255, 255];
  const [a, b] = [lum(fg), lum(bg)].sort((x, y) => y - x); return +((a + 0.05) / (b + 0.05)).toFixed(2);
}, sel);
let projectId = null, copyId = null;
try {
  await page.goto(base.toString()); await page.goto(`${origin}/login`); await page.waitForLoadState('networkidle').catch(() => {});
  await page.fill('#email', creds.email); await page.fill('#password', creds.password);
  await Promise.all([page.waitForURL((u) => !u.pathname.startsWith('/login')), page.click('button[type=submit]')]);
  projectId = await page.evaluate(async () => (await (await fetch('/api/projects', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ businessName: 'E2E Theme check (auto-deleted)', industry: 'Coffee roaster', description: 'Single-origin Ethiopian coffee roasted in Addis Ababa.' }) })).json()).project.id);

  for (const scheme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto(`${origin}/dashboard`); await page.waitForLoadState('networkidle').catch(() => {}); await page.waitForTimeout(600);
    await page.screenshot({ path: `${shots}/${scheme}-dashboard.png` });
    await page.goto(`${origin}/projects/${projectId}`); await page.waitForLoadState('networkidle').catch(() => {}); await page.waitForTimeout(600);
    await page.locator('[data-testid=plan-card]').scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${shots}/${scheme}-project.png` });
    const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    check(`${scheme}: page background`, scheme === 'dark' ? /rgb\((1\d|[0-9]),/.test(bg) : /rgb\(24\d,/.test(bg), bg);
    const pink = await page.evaluate(() => [...document.querySelectorAll('*')].filter((e) => /rgb\((1[4-9]\d|2\d\d), ([0-9]|[1-9]\d), (1[5-9]\d|2\d\d)\)/.test(getComputedStyle(e).backgroundColor)).length);
    check(`${scheme}: no pink/violet panels`, pink === 0, `${pink}`);
  }

  // Dark mode: make a plan (1 AI request) — the box was white text on white
  await page.click('[data-testid=make-plan]');
  await page.locator('[data-testid=plan]').waitFor({ timeout: 90000 });
  await page.locator('[data-testid=plan]').scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${shots}/dark-plan.png` });
  const c = await contrastOf('[data-testid=plan]');
  check('dark: plan box text readable', c >= 4.5, `contrast ${c}`);
  check('photos option shown', await page.locator('[data-testid=plan-photos]').isChecked());
  await page.emulateMedia({ colorScheme: 'light' }); await page.waitForTimeout(300);
  await page.screenshot({ path: `${shots}/light-plan.png` });
  check('light: plan box text readable', (await contrastOf('[data-testid=plan]')) >= 4.5);

  // Copy directly with keep options
  await page.locator('[data-testid=plan-mode-url]').check();
  await page.fill('[data-testid=plan-url]', target);
  await page.locator('[data-testid=copy-keep]').waitFor();
  check('keep backgrounds ticked by default', await page.locator('[data-testid=keep-bg]').isChecked());
  await page.locator('[data-testid=keep-text]').check(); await page.locator('[data-testid=keep-images]').check();
  check('Copy directly waits for licence box', await page.locator('[data-testid=copy-direct]').isDisabled());
  await page.locator('[data-testid=copy-rights]').check();
  check('Copy directly enabled after licence box', await page.locator('[data-testid=copy-direct]').isEnabled());
  await page.locator('[data-testid=plan-as-copy]').check();
  await page.locator('[data-testid=copy-keep]').scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${shots}/light-copy-options.png` });
  const resP = page.waitForResponse((r) => r.url().includes('/import-url'), { timeout: 240000 });
  await page.click('[data-testid=copy-direct]');
  const res = await resP; const body = await res.json().catch(() => ({}));
  copyId = (res.url().match(/projects\/([^/]+)\/import-url/) || [])[1] || null; if (copyId === projectId) copyId = null;
  check('Copy directly succeeded', res.ok(), `${res.status()} ${JSON.stringify(body).slice(0, 200)}`);
  if (res.ok()) {
    const id = copyId || projectId;
    const html = await page.evaluate(async (pid) => (await fetch(`/api/projects/${pid}/render`)).text(), id);
    const bgs = (html.match(/background-color:\s*#[0-9a-f]{3,8}/gi) || []).length;
    const imgs = (html.match(/ingenioso\.themerex\.net\/wp-content\/uploads/g) || []).length;
    console.log('render size', html.length, 'bg colours', bgs, 'original images', imgs);
    check('kept original images', imgs > 0, `${imgs}`);
    check('kept background colours', bgs > 0, `${bgs}`);
    const p2 = await context.newPage();
    await p2.route((u) => u.hostname !== 'ingenioso.themerex.net' && !allow(u), (r) => r.abort());
    await p2.goto(`${origin}/api/projects/${id}/render`); await p2.waitForTimeout(3000);
    await p2.screenshot({ path: `${shots}/copy-result.png`, fullPage: false });
    await p2.close();
  }
  check('no page errors', errors.length === 0, errors.join(' | '));
} catch (e) { check('run', false, e.message.slice(0, 300)); await page.screenshot({ path: `${shots}/error.png` }).catch(() => {}); }
finally {
  if (!process.env.KEEP) for (const id of [copyId, projectId].filter(Boolean)) console.log('cleanup', id, await page.evaluate(async (pid) => (await fetch(`/api/projects/${pid}`, { method: 'DELETE' })).status, id).catch(() => 'error'));
  await browser.close();
  console.log(`${results.filter(Boolean).length}/${results.length} passed`);
}
