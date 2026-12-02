#!/usr/bin/env node
/** Logo upload → colours → applied to the site; AI rewrite preview → Use this. Uses 1 AI request.
 *   BASE_URL=... E2E_CREDENTIALS=... SHOTS_DIR=docs/brand node scripts/e2e/preview-brand.mjs */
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
const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="100"><rect width="300" height="100" fill="white"/><rect x="10" y="10" width="180" height="80" fill="#d81b60"/><rect x="200" y="10" width="90" height="80" fill="#1e88e5"/></svg>');
let projectId = null;
try {
  await page.goto(base.toString()); await page.goto(`${origin}/login`); await page.waitForLoadState('networkidle').catch(() => {}); await page.waitForTimeout(500);
  await page.fill('#email', creds.email); await page.fill('#password', creds.password);
  await Promise.all([page.waitForURL((u) => !u.pathname.startsWith('/login')), page.click('button[type=submit]')]);
  projectId = await page.evaluate(async () => {
    const r = await fetch('/api/projects', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ businessName: 'E2E brand test (auto-deleted)', industry: 'Florist', description: 'Fresh flowers for weddings in Addis Ababa.' }) });
    const id = (await r.json()).project.id;
    const els = [
      { id: 'hdr0001', elType: 'container', settings: {}, elements: [{ id: 'logo001', elType: 'widget', widgetType: 'image', settings: { image: { url: 'https://kit.example/brand-logo.png' } } }, { id: 'nav0001', elType: 'widget', widgetType: 'nav-menu', settings: {} }] },
      { id: 'body001', elType: 'container', settings: {}, elements: [{ id: 'head001', elType: 'widget', widgetType: 'heading', settings: { title: 'We build software for ambitious startups' } }] },
    ];
    await fetch(`/api/projects/${id}/editor`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ elementorData: { version: '0.4', elements: els } }) });
    return id;
  });
  await page.goto(`${origin}/projects/${projectId}`);
  await page.locator('[data-testid=brand-card] [data-testid=logo-input]').setInputFiles({ name: 'logo.svg', mimeType: 'image/svg+xml', buffer: svg });
  await page.locator('[data-testid=brand-card] img[alt="Your logo"]').waitFor();
  const swatches = await page.locator('[data-testid=brand-card] [title^="#"]').evaluateAll((els) => els.map((e) => e.getAttribute('title')));
  check('colours read from the logo', swatches[0] === '#d81b60' && swatches[1] === '#1e88e5', swatches.join(' '));
  await page.screenshot({ path: `${shots}/brand-card.png` });
  await page.click('[data-testid=brand-save]');
  await page.locator('[data-testid=brand-card] [role=status]').waitFor();
  console.log('   ', await page.locator('[data-testid=brand-card] [role=status]').innerText());
  const saved = await page.evaluate(async (id) => { const r = await (await fetch(`/api/projects/${id}/editor`)).json(); return JSON.stringify(r.elementorData.elements); }, projectId);
  check('header logo replaced by the uploaded logo', saved.includes('data:image/png;base64') && !saved.includes('brand-logo.png'));

  await page.goto(`${origin}/projects/${projectId}/editor`);
  const fr = page.frameLocator('[data-testid=canvas]');
  await fr.locator('[data-id=body001]').waitFor(); await page.waitForTimeout(1500);
  check('editor canvas shows the logo', await fr.locator('[data-id=logo001] img').evaluate((i) => i.src.startsWith('data:image/png')));
  await fr.locator('[data-id=body001]').click({ position: { x: 3, y: 3 } });
  await page.click('[data-testid=ai-rewrite] button');
  await page.locator('[data-testid=ai-proposal], [data-testid=ai-rewrite] [role=status]').first().waitFor({ timeout: 90000 });
  const hasProposal = await page.locator('[data-testid=ai-proposal]').count();
  check('AI suggestion shown before applying', hasProposal === 1, hasProposal ? '' : await page.locator('[data-testid=ai-rewrite] [role=status]').innerText());
  check('canvas unchanged until "Use this"', (await fr.locator('[data-id=head001]').innerText()) === 'We build software for ambitious startups');
  await page.screenshot({ path: `${shots}/ai-proposal.png` });
  if (hasProposal) {
    const suggested = await page.locator('[data-testid=ai-proposal] li p.text-sm').first().innerText();
    await page.click('[data-testid=ai-accept]');
    await page.waitForTimeout(1500);
    check('"Use this" applies the suggestion', (await fr.locator('[data-id=head001]').innerText()).trim() === suggested.trim(), suggested);
  }
  check('no page errors', errors.length === 0, errors.join(' | ').slice(0, 200));
} catch (e) {
  check('script ran to the end', false, String(e.message).slice(0, 300));
  await page.screenshot({ path: `${shots}/brand-failure.png` }).catch(() => {});
} finally {
  if (projectId && !process.env.KEEP) { await page.goto(`${origin}/projects`).catch(() => {}); console.log('cleanup', await page.evaluate(async (id) => (await fetch(`/api/projects/${id}`, { method: 'DELETE' })).status, projectId).catch(() => 'error')); }
  await browser.close();
}
const failed = results.filter((r) => !r).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
process.exit(failed ? 1 : 0);
