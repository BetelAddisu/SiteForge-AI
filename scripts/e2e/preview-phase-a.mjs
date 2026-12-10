#!/usr/bin/env node
/** Phase A "safe to share" on a deployed preview: security headers, removed routes, slim project
 *  list, daily usage counted for a kit page and shown in Settings. No AI is used.
 *   BASE_URL=... E2E_CREDENTIALS=... SHOTS_DIR=docs/security node scripts/e2e/preview-phase-a.mjs */
import { readFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const base = new URL(process.env.BASE_URL); const origin = base.origin;
const creds = JSON.parse(readFileSync(process.env.E2E_CREDENTIALS, 'utf8'));
const shots = process.env.SHOTS_DIR || '.'; mkdirSync(shots, { recursive: true });
const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/opt/pw-browsers/chromium', ...(proxy ? { proxy: { server: proxy } } : {}) });
const context = await browser.newContext({ ignoreHTTPSErrors: Boolean(proxy), viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 });
await context.route((u) => !(u.protocol === 'data:' || u.origin === origin || u.hostname.endsWith('supabase.co') || /fonts\.(googleapis|gstatic)\.com$/.test(u.hostname)), (r) => r.abort());
const page = await context.newPage(); page.setDefaultTimeout(60000);
const errors = []; page.on('pageerror', (e) => errors.push(e.message.slice(0, 160)));
const results = []; const check = (n, ok, d = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? '  — ' + d : ''}`); };
const api = (path, init) => page.evaluate(async ([p, i]) => { const r = await fetch(p, i); let body = null; try { body = await r.json(); } catch { /* not JSON */ } return { status: r.status, body }; }, [path, init]);
let projectId = null;
try {
  await page.goto(base.toString());
  const login = await page.goto(`${origin}/login`);
  const h = login.headers();
  check('login page: framing refused', h['x-frame-options'] === 'DENY' && /frame-ancestors 'none'/.test(h['content-security-policy'] ?? ''), `${h['x-frame-options']} | ${h['content-security-policy']}`);
  check('login page: nosniff, referrer policy, HSTS', h['x-content-type-options'] === 'nosniff' && h['referrer-policy'] === 'strict-origin-when-cross-origin' && /max-age=/.test(h['strict-transport-security'] ?? ''));
  check('no X-Powered-By', !h['x-powered-by']);
  await page.waitForLoadState('networkidle').catch(() => {}); await page.waitForTimeout(500);
  await page.fill('#email', creds.email); await page.fill('#password', creds.password);
  await Promise.all([page.waitForURL((u) => !u.pathname.startsWith('/login')), page.click('button[type=submit]')]);

  check('old /api/asset proxy is gone', (await api('/api/asset?u=https://example.com/a.css&s=x')).status === 404);
  check('old /api/generate is gone', (await api('/api/generate', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status === 404);

  const created = await api('/api/projects', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ businessName: 'E2E phase A (auto-deleted)', industry: 'Bakery', description: 'A small bakery in Addis Ababa.' }) });
  projectId = created.body?.project?.id;
  check('project created', Boolean(projectId), String(created.status));

  const list = await api('/api/projects');
  const mine = list.body?.projects?.find((p) => p.id === projectId);
  check('project list has only list fields', mine && !('elementorData' in mine) && !('brand' in mine) && 'wordpressUrl' in mine, mine ? Object.keys(mine).join(',') : 'missing');

  const before = await api('/api/usage');
  const pagesBefore = before.body?.rows?.find((r) => r.kind === 'page')?.used ?? -1;
  check('usage endpoint answers', before.status === 200 && Array.isArray(before.body?.rows) && before.body.rows.length === 6, `unlimited=${before.body?.unlimited}`);
  const blank = await api(`/api/projects/${projectId}/pages`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ title: 'Notes', start: 'blank' }) });
  const afterBlank = (await api('/api/usage')).body?.rows?.find((r) => r.kind === 'page')?.used;
  check('a blank page costs nothing', blank.status === 200 && afterBlank === pagesBefore, `${pagesBefore} → ${afterBlank}`);
  const kit = await api(`/api/projects/${projectId}/pages`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ title: 'About', start: 'kit', photos: false }) });
  const afterKit = (await api('/api/usage')).body?.rows?.find((r) => r.kind === 'page')?.used;
  check('a kit page counts one page use', kit.status === 200 && afterKit === pagesBefore + 1, `status ${kit.status}, ${pagesBefore} → ${afterKit}`);

  await page.goto(`${origin}/settings`); await page.waitForLoadState('networkidle').catch(() => {});
  const card = page.locator('[data-testid=usage-card]');
  await card.locator('[data-testid=usage-page]').waitFor();
  const pageRow = await card.locator('[data-testid=usage-page]').innerText();
  check('Settings shows the daily limits card', new RegExp(`${afterKit} of \\d+`).test(pageRow), pageRow.replace(/\n/g, ' '));
  await card.screenshot({ path: `${shots}/usage-card.png` });

  const render = await page.request.get(`${origin}/api/projects/${projectId}/render`);
  check('preview render may be framed by our own pages only', render.headers()['x-frame-options'] === 'SAMEORIGIN', String(render.status()));
  check('no page errors', errors.length === 0, errors.join(' | '));
} catch (e) {
  check('run finished', false, String(e).slice(0, 300));
} finally {
  if (projectId) console.log(`cleanup: deleted test project (${await page.evaluate(async (id) => (await fetch(`/api/projects/${id}`, { method: 'DELETE' })).status, projectId).catch(() => 'error')})`);
  await browser.close();
  const passed = results.filter(Boolean).length;
  console.log(`\n${passed}/${results.length} passed`);
  process.exit(passed === results.length ? 0 : 1);
}
