#!/usr/bin/env node
/**
 * Logged-in editor test against a deployed preview:
 * create a throwaway project → load a kit page into it → open the editor →
 * click a heading on the canvas → type → save → reload → check the edit
 * persisted → delete the project.
 *
 * Usage:
 *   BASE_URL="https://<preview-host>/?_vercel_share=..." \
 *   E2E_CREDENTIALS=/path/to/e2e-credentials.json \
 *   KIT_PAGE=templates/creato/templates/home.json SHOTS_DIR=docs/phase2 \
 *   node scripts/e2e/preview-editor.mjs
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
const raw = JSON.parse(readFileSync(process.env.KIT_PAGE || 'templates/creato/templates/home.json', 'utf8'));
const elements = Array.isArray(raw.content) ? raw.content : raw.content.content;

const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || '/opt/pw-browsers/chromium',
  ...(proxy ? { proxy: { server: proxy } } : {}),
});
const context = await browser.newContext({ ignoreHTTPSErrors: Boolean(proxy), viewport: { width: 1600, height: 1000 } });
// Kit images live on third-party hosts; skip them to keep the run small.
await context.route((u) => u.origin !== origin && !u.hostname.endsWith('supabase.co'), (r) => r.abort());
const page = await context.newPage();
page.setDefaultTimeout(30000);
const pageErrors = [];
page.on('pageerror', (e) => pageErrors.push(e.message.slice(0, 200)));

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`);
};
const canvas = async () => {
  for (let i = 0; i < 80; i++) {
    const fr = page.mainFrame().childFrames()[0];
    if (fr && (await fr.$('[data-id]').catch(() => null))) return fr;
    await page.waitForTimeout(250);
  }
  throw new Error('canvas never showed elements');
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

  // Throwaway project with a real kit page.
  const created = await page.evaluate(async (els) => {
    const r = await fetch('/api/projects', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ businessName: 'E2E editor test (auto-deleted)' }) });
    const j = await r.json();
    const id = j.project?.id;
    if (!id) return { status: r.status, body: j };
    const put = await fetch(`/api/projects/${id}/editor`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ elementorData: { version: '0.4', elements: els } }) });
    return { id, put: put.status };
  }, elements);
  projectId = created.id ?? null;
  check('test project created and filled', Boolean(projectId) && created.put === 200, JSON.stringify(created).slice(0, 160));

  await page.goto(`${origin}/projects/${projectId}/editor`, { waitUntil: 'domcontentloaded' });
  let fr = await canvas();
  const count = await fr.$$eval('[data-id]', (e) => e.length);
  check('editor canvas shows the real page', count > 20, `${count} elements`);

  const heading = await fr.$('[data-widget_type="heading.default"]');
  const hid = await heading.getAttribute('data-id');
  await heading.click();
  const ta = page.locator('[data-testid=properties] [data-field="title"] textarea');
  await ta.waitFor();
  const original = await ta.inputValue();
  check('clicking the canvas selects the heading with its real text', original.trim().length > 0, JSON.stringify(original.slice(0, 40)));

  const marker = ` E2E-${Date.now().toString(36)}`;
  await ta.click();
  await ta.press('End');
  await page.keyboard.type(marker, { delay: 20 });
  await page.waitForTimeout(800);
  fr = await canvas();
  const live = await fr.$eval(`[data-id="${hid}"]`, (e) => e.textContent || '');
  check('canvas updates while typing', live.toUpperCase().includes(marker.trim().toUpperCase()));
  await page.screenshot({ path: `${shots}/preview-editor-editing.png` });

  await page.keyboard.press('Control+s');
  await page.getByText('Saved', { exact: true }).waitFor({ timeout: 15000 });
  check('Ctrl+S saves', true);

  await page.reload({ waitUntil: 'domcontentloaded' });
  fr = await canvas();
  const persisted = await fr.$eval(`[data-id="${hid}"]`, (e) => e.textContent || '');
  check('edit is still there after reload', persisted.toUpperCase().includes(marker.trim().toUpperCase()));
  const api = await page.evaluate(async (id) => (await (await fetch(`/api/projects/${id}/editor`)).text()), projectId);
  check('database has the edit', api.includes(marker.trim()));
  await page.screenshot({ path: `${shots}/preview-editor-after-reload.png` });
  check('no page errors', pageErrors.length === 0, pageErrors.join(' | ').slice(0, 300));
} catch (err) {
  check('script ran to the end', false, String(err?.message || err).slice(0, 300));
  await page.screenshot({ path: `${shots}/preview-editor-failure.png` }).catch(() => {});
} finally {
  if (projectId) {
    const del = await page.evaluate(async (id) => (await fetch(`/api/projects/${id}`, { method: 'DELETE' })).status, projectId).catch(() => 'error');
    console.log(`cleanup: deleted test project (${del})`);
  }
  await browser.close();
}

const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
process.exit(failed ? 1 : 0);
