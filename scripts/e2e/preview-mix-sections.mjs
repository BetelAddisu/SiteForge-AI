#!/usr/bin/env node
/**
 * Phase 4 check on a deployed preview: build a page from sections of three
 * different kits in the editor, save, reload, and verify.
 *   BASE_URL=... E2E_CREDENTIALS=... SHOTS_DIR=docs/phase4 node scripts/e2e/preview-mix-sections.mjs
 */
import { readFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const base = new URL(process.env.BASE_URL);
const origin = base.origin;
const creds = JSON.parse(readFileSync(process.env.E2E_CREDENTIALS, 'utf8'));
const shots = process.env.SHOTS_DIR || '.';
mkdirSync(shots, { recursive: true });
const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/opt/pw-browsers/chromium', ...(proxy ? { proxy: { server: proxy } } : {}) });
const context = await browser.newContext({ ignoreHTTPSErrors: Boolean(proxy), viewport: { width: 1600, height: 1000 } });
await context.route((u) => u.origin !== origin && !u.hostname.endsWith('supabase.co'), (r) => r.abort());
const page = await context.newPage();
page.setDefaultTimeout(60000);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message.slice(0, 160)));
const results = [];
const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };
const canvas = async () => {
  for (let i = 0; i < 80; i++) {
    const fr = page.mainFrame().childFrames().find((f) => f.name() !== '' || true);
    const editorFrame = page.frameLocator('[data-testid=canvas]');
    const n = await editorFrame.locator('[data-id]').count().catch(() => 0);
    if (n && (await editorFrame.locator('#sf-label').count().catch(() => 0))) return editorFrame;
    await page.waitForTimeout(250);
  }
  throw new Error('canvas never ready');
};

let projectId = null;
try {
  await page.goto(base.toString(), { waitUntil: 'domcontentloaded' });
  await page.goto(`${origin}/login`, { waitUntil: 'domcontentloaded' });
  // Wait until React has hydrated the form, or typed values get wiped.
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.waitForTimeout(500);
  await page.fill('#email', creds.email);
  await page.fill('#password', creds.password);
  await Promise.all([page.waitForURL((u) => !u.pathname.startsWith('/login')), page.click('button[type=submit]')]);

  // Start from an empty page with one simple block.
  projectId = await page.evaluate(async () => {
    const r = await fetch('/api/projects', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ businessName: 'E2E mix test (auto-deleted)', industry: 'Florist', description: 'Fresh flowers and event decoration in Addis Ababa.', mainService: 'Wedding flowers', services: ['Event decoration'], contact: { email: 'hello@mix.example' } }) });
    const id = (await r.json()).project.id;
    const els = [{ id: 'start01', elType: 'container', settings: {}, elements: [{ id: 'start02', elType: 'widget', widgetType: 'heading', settings: { title: 'Start of page' } }] }];
    await fetch(`/api/projects/${id}/editor`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ elementorData: { version: '0.4', elements: els } }) });
    return id;
  });

  await page.goto(`${origin}/projects/${projectId}/editor`, { waitUntil: 'domcontentloaded' });
  await canvas();
  await page.click('[data-testid=add-section]');
  await page.waitForSelector('[data-testid=section-library]');

  const usedKits = [];
  for (const role of ['Hero', 'Services', 'Testimonials']) {
    const chip = page.locator('[data-testid=section-library] [aria-label="Section type"] button', { hasText: new RegExp(`^${role}$`) });
    if ((await chip.getAttribute('aria-pressed')) !== 'true') await chip.click();
    await page.waitForSelector('[data-testid=library-card]');
    const cards = page.locator('[data-testid=library-card]');
    // pick the first card from a kit we haven't used yet
    let picked = -1;
    const n = await cards.count();
    for (let i = 0; i < n; i++) {
      const kitLine = await cards.nth(i).locator('.text-slate-500').first().innerText();
      const kit = kitLine.split(' · ')[0];
      if (!usedKits.includes(kit)) { picked = i; usedKits.push(kit); break; }
    }
    if (picked === -1) throw new Error(`no ${role} section from a new kit`);
    await cards.nth(picked).locator('button[aria-label^="Insert"]').click();
    // Inserting rewrites the text for the business (AI); wait until the card's spinner is gone.
    await page.waitForFunction(() => !document.querySelector('[data-testid=library-card] .animate-spin'), null, { timeout: 45000 });
    await page.waitForTimeout(800);
    check(`inserted a ${role} section from "${usedKits[usedKits.length - 1]}"`, true);
  }
  check('three different kits used', new Set(usedKits).size === 3, usedKits.join(' | '));
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${shots}/editor-mixed-kits.png` });

  const ts = Date.now();
  const saveInfo = await page.evaluate(() => {
    const b = [...document.querySelectorAll('button')].filter((x) => /^\s*Save\s*$/.test(x.textContent || ''));
    return b.map((x) => ({ disabled: x.disabled, visible: !!x.offsetParent, text: x.textContent?.trim() }));
  });
  console.log('save buttons:', JSON.stringify(saveInfo));
  page.on('request', (r) => { if (r.method() === 'PUT') console.log('PUT', r.url().replace(origin, ''), (r.postData() || '').length, 'bytes'); });
  page.on('response', (r) => { if (r.request().method() === 'PUT') r.text().then((t) => console.log('PUT response', r.status(), t.slice(0, 200))).catch(() => {}); });
  page.on('console', (m) => { if (m.type() === 'error') console.log('console error:', m.text().slice(0, 200)); });
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await page.waitForTimeout(5000);
  console.log('toolbar:', (await page.locator('[data-testid=editor] > div').first().innerText()).replace(/\s+/g, ' ').slice(0, 160));
  await page.getByText('Saved', { exact: true }).waitFor({ timeout: 45000 });
  check('saved with the Save button', true, `${((Date.now() - ts) / 1000).toFixed(1)}s`);
  const saved = await page.evaluate(async (id) => (await (await fetch(`/api/projects/${id}/editor`)).json()).elementorData.elements, projectId);
  check('page saved with the start block + 3 inserted sections', saved.length === 4, `${saved.length} top-level blocks`);
  const inserted = JSON.stringify(saved.slice(1));
  const li = inserted.search(/lorem ipsum/i);
  check('inserted sections have no lorem ipsum', li === -1, li === -1 ? '' : `…${inserted.slice(Math.max(0, li - 160), li + 40)}…`);
  console.log(`saved page size: ${(JSON.stringify(saved).length / 1024).toFixed(0)} KB`);
  check('inserted sections keep their own kit look (no kit references left)', !inserted.includes('globals/colors?id=primary'));
  const ids = []; const walk = (ns) => ns.forEach((x) => { ids.push(x.id); walk(x.elements || []); }); walk(saved);
  check('all element ids unique', new Set(ids).size === ids.length, `${ids.length} elements`);

  await page.reload({ waitUntil: 'domcontentloaded' });
  const fr = await canvas();
  const tops = await fr.locator('[data-id]').count();
  check('reload shows the mixed page', tops > 10, `${tops} elements on canvas`);
  await page.screenshot({ path: `${shots}/editor-mixed-kits-after-reload.png` });

  const html = await page.evaluate(async (id) => (await fetch(`/api/projects/${id}/render`)).text(), projectId);
  check('Preview renders the mixed page', html.includes('Start of page') && html.length > 20000, `${html.length} bytes`);
  check('no page errors', errors.length === 0, errors.join(' | ').slice(0, 200));
} catch (e) {
  check('script ran to the end', false, String(e.message).slice(0, 300));
  await page.screenshot({ path: `${shots}/mix-failure.png` }).catch(() => {});
} finally {
  if (projectId && !process.env.KEEP) {
    const del = await page.evaluate(async (id) => (await fetch(`/api/projects/${id}`, { method: 'DELETE' })).status, projectId).catch(() => 'error');
    console.log(`cleanup: deleted test project (${del})`);
  }
  await browser.close();
}
const failed = results.filter((r) => !r).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
process.exit(failed ? 1 : 0);
