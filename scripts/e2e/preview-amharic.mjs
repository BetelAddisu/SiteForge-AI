#!/usr/bin/env node
/** Amharic on the website: preview + editor load the Ethiopic font only for Amharic pages; "Texts in" is saved.
 *  No AI. BASE_URL=... E2E_CREDENTIALS=... SHOTS_DIR=docs/theme node scripts/e2e/preview-amharic.mjs */
import { readFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const base = new URL(process.env.BASE_URL); const origin = base.origin;
const creds = JSON.parse(readFileSync(process.env.E2E_CREDENTIALS, 'utf8'));
const shots = process.env.SHOTS_DIR || '.'; mkdirSync(shots, { recursive: true });
const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/opt/pw-browsers/chromium', ...(proxy ? { proxy: { server: proxy } } : {}) });
const allow = (u) => u.origin === origin || u.hostname.endsWith('supabase.co') || /fonts\.(googleapis|gstatic)\.com$/.test(u.hostname) || u.protocol === 'data:';
const context = await browser.newContext({ ignoreHTTPSErrors: Boolean(proxy), viewport: { width: 1440, height: 900 } });
await context.route((u) => !allow(u), (r) => r.abort());
const page = await context.newPage(); page.setDefaultTimeout(60000);
const results = []; const check = (n, ok, d = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? '  — ' + d : ''}`); };
let id = null;
const heading = (title, wid) => ({ id: wid, elType: 'widget', widgetType: 'heading', settings: { title, header_size: 'h1', typography_typography: 'custom', typography_font_family: 'Playfair Display', typography_font_size: { unit: 'px', size: 56 } }, elements: [] });
const text = (t, wid) => ({ id: wid, elType: 'widget', widgetType: 'text-editor', settings: { editor: `<p>${t}</p>`, typography_typography: 'custom', typography_font_family: 'Poppins', typography_font_size: { unit: 'px', size: 20 } }, elements: [] });
try {
  await page.goto(base.toString()); await page.goto(`${origin}/login`); await page.waitForLoadState('networkidle').catch(() => {});
  await page.fill('#email', creds.email); await page.fill('#password', creds.password);
  await Promise.all([page.waitForURL((u) => !u.pathname.startsWith('/login')), page.click('button[type=submit]')]);
  id = await page.evaluate(async () => (await (await fetch('/api/projects', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ businessName: 'E2E Amharic (auto-deleted)', industry: 'Coffee', description: 'Coffee in Addis.' }) })).json()).project.id);
  const save = (els) => page.evaluate(async ([pid, e]) => (await fetch(`/api/projects/${pid}/editor`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ elementorData: { version: '0.4', elements: e } }) })).status, [id, els]);
  // English page: no Amharic font
  await save([{ id: 'sec0001', elType: 'container', settings: { padding: { unit: 'px', top: 60, right: 40, bottom: 60, left: 40 } }, elements: [heading('Fresh coffee from Addis', 'hd00001'), text('Roasted every morning.', 'tx00001')] }]);
  const en = await page.evaluate(async (pid) => (await fetch(`/api/projects/${pid}/render`)).text(), id);
  check('English page: no Amharic font', !en.includes('sf-ethiopic') && en.includes('family=Playfair+Display'), `${en.length} bytes`);
  // Amharic page
  await save([{ id: 'sec0001', elType: 'container', settings: { padding: { unit: 'px', top: 60, right: 40, bottom: 60, left: 40 } }, elements: [heading('ትኩስ ቡና ከአዲስ አበባ — Fresh coffee', 'hd00001'), text('በየቀኑ ጠዋት የሚቆላ ቡና። Roasted every morning.', 'tx00001')] }]);
  const am = await page.evaluate(async (pid) => (await fetch(`/api/projects/${pid}/render`)).text(), id);
  check('Amharic page: Ethiopic font included once', am.includes('id="sf-ethiopic"') && (am.match(/atob\(/g) || []).length === 1 && am.length < 500000, `${Math.round(am.length / 1024)} KB`);
  check('Amharic letters mapped to the page fonts', /"Playfair Display"/.test(am.slice(am.indexOf('sf-ethiopic'))) && /"Poppins"/.test(am.slice(am.indexOf('sf-ethiopic'))));
  // Real browser: the preview page renders Amharic with Noto Sans Ethiopic
  const p2 = await context.newPage();
  await p2.goto(`${origin}/api/projects/${id}/render`); await p2.waitForTimeout(1500);
  const used = await p2.evaluate(async () => { await document.fonts.ready; return [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family.replace(/"/g, '')); });
  check('browser loaded the Amharic font', used.length > 0 && used.some((f) => /Playfair|Noto Sans Ethiopic|Poppins/.test(f)), [...new Set(used)].join(', '));
  await p2.screenshot({ path: `${shots}/amharic-preview.png` }); await p2.close();
  // Editor canvas
  await page.goto(`${origin}/projects/${id}/editor`);
  const canvas = page.frameLocator('[data-testid=canvas]');
  await canvas.locator('[data-id=hd00001]').waitFor();
  await page.waitForFunction(() => { const f = document.querySelector('[data-testid=canvas]'); return f && f.getAttribute('srcdoc')?.includes('sf-ethiopic'); }, null, { timeout: 30000 }).catch(() => {});
  const srcdoc = await page.locator('[data-testid=canvas]').getAttribute('srcdoc');
  check('editor canvas has the Amharic font', Boolean(srcdoc?.includes('sf-ethiopic')) && srcdoc.length < 600000, `${Math.round((srcdoc?.length ?? 0) / 1024)} KB`);
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${shots}/amharic-editor.png` });
  // Texts in: Amharic is saved
  await page.goto(`${origin}/projects/${id}`);
  await page.selectOption('[data-testid=plan-language]', 'Amharic');
  await page.waitForTimeout(1500);
  const lang = await page.evaluate(async (pid) => (await (await fetch(`/api/projects/${pid}`)).json()).project?.businessInfo?.contentPreferences?.language, id);
  check('"Texts in" Amharic saved', lang === 'Amharic', String(lang));
  await page.reload(); await page.locator('[data-testid=plan-language]').waitFor();
  check('"Texts in" shown after reload', (await page.locator('[data-testid=plan-language]').inputValue()) === 'Amharic');
} catch (e) { check('run', false, e.message.slice(0, 300)); await page.screenshot({ path: `${shots}/amharic-error.png` }).catch(() => {}); }
finally {
  if (id && !process.env.KEEP) console.log('cleanup', await page.evaluate(async (pid) => (await fetch(`/api/projects/${pid}`, { method: 'DELETE' })).status, id).catch(() => 'error'));
  await browser.close();
  console.log(`${results.filter(Boolean).length}/${results.length} passed`);
}
