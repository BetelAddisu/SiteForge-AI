#!/usr/bin/env node
/**
 * Phases 7–9 check on a deployed preview:
 *  - admin AI check (one tiny request per configured provider; needs an admin test account)
 *  - editor: add a booking form, edit its settings, save, reload
 *  - Messages tab answers (note when not published)
 *  - motion: an animated element starts hidden and animates in
 *   BASE_URL=... E2E_CREDENTIALS=... SHOTS_DIR=docs/phase9 node scripts/e2e/preview-forms-ai.mjs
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
const context = await browser.newContext({ ignoreHTTPSErrors: Boolean(proxy), viewport: { width: 1500, height: 950 } });
await context.route((u) => u.origin !== origin && !u.hostname.endsWith('supabase.co'), (r) => r.abort());
const page = await context.newPage();
page.setDefaultTimeout(60000);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message.slice(0, 160)));
const results = [];
const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };
const canvasReady = async () => {
  const fr = page.frameLocator('[data-testid=canvas]');
  for (let i = 0; i < 80; i++) {
    if ((await fr.locator('[data-id]').count().catch(() => 0)) && (await fr.locator('#sf-label').count().catch(() => 0))) return fr;
    await page.waitForTimeout(250);
  }
  throw new Error('canvas never ready');
};

let projectId = null;
try {
  await page.goto(base.toString(), { waitUntil: 'domcontentloaded' });
  await page.goto(`${origin}/login`, { waitUntil: 'domcontentloaded' });
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.waitForTimeout(500);
  await page.fill('#email', creds.email);
  await page.fill('#password', creds.password);
  await Promise.all([page.waitForURL((u) => !u.pathname.startsWith('/login')), page.click('button[type=submit]')]);

  if (!process.env.SKIP_AI) {
    const ai = await page.evaluate(async () => { const r = await fetch('/api/admin/ai-check', { method: 'POST' }); return { status: r.status, body: await r.json().catch(() => null) }; });
    if (ai.status === 403) check('AI check (needs admin test account)', true, 'skipped: not admin');
    else {
      for (const r of ai.body?.results ?? []) console.log(`   AI ${r.id} (${r.model}): ${r.ok ? `OK ${(r.ms / 1000).toFixed(1)}s` : r.error}`);
      check('at least one AI provider answers', (ai.body?.results ?? []).some((r) => r.ok), JSON.stringify((ai.body?.results ?? []).map((r) => [r.id, r.ok])));
    }
  }

  projectId = await page.evaluate(async () => {
    const r = await fetch('/api/projects', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ businessName: 'E2E forms test (auto-deleted)', industry: 'Salon', description: 'Hair salon.', mainService: 'Haircut', contact: { email: 'owner@forms.example' } }) });
    const id = (await r.json()).project.id;
    const els = [{ id: 'start01', elType: 'container', settings: {}, elements: [{ id: 'start02', elType: 'widget', widgetType: 'heading', settings: { title: 'Animated heading', _animation: 'fadeInUp' } }] }];
    await fetch(`/api/projects/${id}/editor`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ elementorData: { version: '0.4', elements: els } }) });
    return id;
  });

  // Motion in the standalone preview
  await page.goto(`${origin}/api/projects/${projectId}/render`, { waitUntil: 'load' });
  await page.waitForTimeout(2000);
  const anim = await page.evaluate(() => { const el = document.querySelector('[data-sf-anim]'); return el ? { cls: el.className, name: getComputedStyle(el).animationName, op: getComputedStyle(el).opacity } : null; });
  check('preview: animated heading plays its entrance animation', anim && anim.cls.includes('sf-in') && anim.name === 'sf-fadeInUp' && anim.op === '1', JSON.stringify(anim));

  await page.goto(`${origin}/projects/${projectId}/editor`, { waitUntil: 'domcontentloaded' });
  let fr = await canvasReady();
  const editAnim = await fr.locator('[data-sf-anim]').evaluate((el) => getComputedStyle(el).opacity);
  check('editor: animated element visible while editing', editAnim === '1');
  await page.selectOption('[data-testid=add-form]', 'booking');
  await fr.locator('.sf-form-booking').waitFor({ timeout: 20000 });
  check('editor: booking form appears on the canvas', true);
  await fr.locator('.sf-form-booking').click({ position: { x: 5, y: 5 } });
  await page.waitForSelector('[data-testid=form-fields]', { timeout: 10000 }).catch(() => {});
  if (!(await page.locator('[data-testid=form-fields]').count())) {
    // the click may have selected an inner element; walk up via "Select parent"
    for (let i = 0; i < 3 && !(await page.locator('[data-testid=form-fields]').count()); i++) await page.click('[aria-label="Select parent"]').catch(() => {});
  }
  check('editor: form settings panel shows', (await page.locator('[data-testid=form-fields]').count()) === 1);
  await page.locator('[data-testid=form-fields] label:has-text("Title") input').fill('Book your visit');
  await page.locator('[data-testid=form-fields] textarea').fill('Haircut\nColour');
  await page.waitForTimeout(1500);
  check('editor: canvas shows the new title and services', (await fr.locator('.sf-form-title').innerText().catch(() => '')) === 'Book your visit' && (await fr.locator('.sf-form-booking option').count()) === 3);
  await page.screenshot({ path: `${shots}/editor-booking-form.png` });
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await page.getByText('Saved', { exact: true }).waitFor({ timeout: 45000 });
  const saved = await page.evaluate(async (id) => JSON.stringify((await (await fetch(`/api/projects/${id}/editor`)).json()).elementorData.elements), projectId);
  check('saved page holds the form shortcode', saved.includes('[siteforge_form type=\\"booking\\" title=\\"Book your visit\\" services=\\"Haircut,Colour\\"]'), saved.match(/\[siteforge_form[^\]]*\]/)?.[0]);
  await page.reload({ waitUntil: 'domcontentloaded' });
  fr = await canvasReady();
  check('reload keeps the form', (await fr.locator('.sf-form-booking .sf-form-title').innerText()) === 'Book your visit');

  const msgs = await page.evaluate(async (id) => { const r = await fetch(`/api/projects/${id}/messages`); return { status: r.status, body: await r.json() }; }, projectId);
  check('Messages API answers with a helpful note before publishing', msgs.status === 200 && Array.isArray(msgs.body.messages) && typeof msgs.body.note === 'string', msgs.body.note);
  await page.goto(`${origin}/projects/${projectId}`, { waitUntil: 'domcontentloaded' });
  await page.getByRole('tab', { name: 'Messages' }).click();
  await page.waitForSelector('[data-testid=messages-panel]');
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${shots}/messages-tab.png` });
  check('Messages tab renders', true);
  check('no page errors', errors.length === 0, errors.join(' | ').slice(0, 200));
} catch (e) {
  check('script ran to the end', false, String(e.message).slice(0, 300));
  await page.screenshot({ path: `${shots}/forms-failure.png` }).catch(() => {});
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
