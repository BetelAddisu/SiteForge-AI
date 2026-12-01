#!/usr/bin/env node
/**
 * Phase 10 check on a deployed preview: add pages, shared header, menu, render each page.
 *   BASE_URL=... E2E_CREDENTIALS=... SHOTS_DIR=docs/phase10 node scripts/e2e/preview-multipage.mjs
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
const canvas = async (text) => {
  const fr = page.frameLocator('[data-testid=canvas]');
  for (let i = 0; i < 80; i++) {
    const ok = (await fr.locator('#sf-label').count().catch(() => 0)) && (!text || (await fr.getByText(text, { exact: true }).count().catch(() => 0)));
    if (ok) return fr;
    await page.waitForTimeout(250);
  }
  throw new Error(`canvas never showed ${text}`);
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

  projectId = await page.evaluate(async () => {
    const r = await fetch('/api/projects', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ businessName: 'E2E pages test (auto-deleted)', industry: 'Salon', description: 'Hair salon.', mainService: 'Haircut', services: ['Colour'], contact: { email: 'owner@pages.example' } }) });
    const id = (await r.json()).project.id;
    const els = [
      { id: 'hdr0001', elType: 'container', settings: {}, elements: [{ id: 'hdr0002', elType: 'widget', widgetType: 'image', settings: {} }, { id: 'hdr0003', elType: 'widget', widgetType: 'nav-menu', settings: {} }] },
      { id: 'body001', elType: 'container', settings: {}, elements: [{ id: 'body002', elType: 'widget', widgetType: 'heading', settings: { title: 'Home body' } }] },
      { id: 'ftr0001', elType: 'container', settings: {}, elements: [{ id: 'ftr0002', elType: 'widget', widgetType: 'text-editor', settings: { editor: '<p>© 2026 All rights reserved. Privacy policy</p>' } }] },
    ];
    await fetch(`/api/projects/${id}/editor`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ elementorData: { version: '0.4', elements: els } }) });
    return id;
  });

  await page.goto(`${origin}/projects/${projectId}/editor`, { waitUntil: 'domcontentloaded' });
  await canvas('Home body');
  for (const [title, start] of [['About', 'blank'], ['Booking', 'booking']]) {
    await page.click('[data-testid=add-page]');
    await page.fill('[data-testid=add-page-form] input', title);
    await page.selectOption('[data-testid=add-page-form] select', start);
    await page.click('[data-testid=add-page-form] button:has-text("Add")');
    await page.locator('[data-testid=page-bar] button[aria-pressed=true]', { hasText: new RegExp(`^${title}$`) }).waitFor({ timeout: 30000 }).catch(() => {});
    const fr = await canvas();
    check(`added page "${title}" and the editor switched to it`, (await page.locator('[data-testid=page-bar] button[aria-pressed=true]').innerText()) === title);
    if (start === 'booking') check('booking page has a booking form', (await fr.locator('.sf-form-booking').count()) === 1);
  }
  const bar = await page.locator('[data-testid=page-bar]').innerText();
  check('page bar lists Home, About, Booking, Header, Footer', ['Home', 'About', 'Booking', 'Header', 'Footer'].every((t) => bar.includes(t)), bar.replace(/\s+/g, ' ').slice(0, 120));
  let fr = page.frameLocator('[data-testid=canvas]');
  const navText = await fr.locator('.elementor-nav-menu').innerText();
  check('shared header shown on the page with the real menu', /Home[\s\S]*About[\s\S]*Booking/.test(navText), navText.replace(/\s+/g, ' '));
  await fr.locator('[data-id=hdr0003]').click();
  await page.waitForSelector('[data-testid=shared-hint]', { timeout: 10000 });
  check('clicking the shared header explains where to edit it', true);
  await page.click('[data-testid=shared-hint] button');
  await page.locator('[data-testid=page-bar] button[aria-pressed=true]', { hasText: /^Header$/ }).waitFor({ timeout: 30000 }).catch(() => {});
  fr = await canvas();
  check('Header (all pages) opens', (await page.locator('[data-testid=page-bar] button[aria-pressed=true]').innerText()) === 'Header');
  await page.screenshot({ path: `${shots}/editor-header-page.png` });

  // Home body no longer holds the header (it moved to the shared part)
  const home = await page.evaluate(async (id) => (await (await fetch(`/api/projects/${id}/editor`)).json()), projectId);
  check('home page stores only its own sections', home.elementorData.elements.map((n) => n.id).join() === 'body001', home.elementorData.elements.map((n) => n.id).join());

  // Preview of each page with working menu links
  await page.goto(`${origin}/api/projects/${projectId}/render?page=about`, { waitUntil: 'load' });
  check('preview of About shows the header, its title and the footer', (await page.content()).includes('All rights reserved') && (await page.getByText('About', { exact: true }).count()) >= 2);
  await page.click('.elementor-nav-menu a:has-text("Booking")');
  await page.waitForLoadState('load');
  check('menu link opens the Booking page', page.url().includes('page=booking') && (await page.locator('.sf-form-booking').count()) === 1, page.url().replace(origin, ''));
  await page.screenshot({ path: `${shots}/preview-booking-page.png`, fullPage: true });

  await page.goto(`${origin}/projects`, { waitUntil: 'domcontentloaded' }); // back to the app (the preview is sandboxed)
  const del = await page.evaluate(async (id) => (await fetch(`/api/projects/${id}/pages?slug=about`, { method: 'DELETE' })).json(), projectId);
  check('removing a page works', del.pages?.map((p) => p.slug).join() === ',booking', JSON.stringify(del.pages));
  check('no page errors', errors.length === 0, errors.join(' | ').slice(0, 200));
} catch (e) {
  check('script ran to the end', false, String(e.message).slice(0, 300));
  await page.screenshot({ path: `${shots}/multipage-failure.png` }).catch(() => {});
} finally {
  if (projectId && !process.env.KEEP) {
    if (!page.url().startsWith(`${origin}/projects`)) await page.goto(`${origin}/projects`, { waitUntil: 'domcontentloaded' }).catch(() => {});
    const del = await page.evaluate(async (id) => (await fetch(`/api/projects/${id}`, { method: 'DELETE' })).status, projectId).catch(() => 'error');
    console.log(`cleanup: deleted test project (${del})`);
  }
  await browser.close();
}
const failed = results.filter((r) => !r).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
process.exit(failed ? 1 : 0);
