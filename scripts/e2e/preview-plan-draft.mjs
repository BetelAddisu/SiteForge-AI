#!/usr/bin/env node
/** The plan is kept (Betel, 9 Dec): make a plan with a chosen kit (no AI), untick a page, go to the
 *  Social tab and back, reload: kit choice, plan and ticks are still there; Discard clears it.
 *   BASE_URL=... E2E_CREDENTIALS=... SHOTS_DIR=docs/social node scripts/e2e/preview-plan-draft.mjs */
import { readFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const base = new URL(process.env.BASE_URL); const origin = base.origin;
const creds = JSON.parse(readFileSync(process.env.E2E_CREDENTIALS, 'utf8'));
const shots = process.env.SHOTS_DIR || '.'; mkdirSync(shots, { recursive: true });
const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/opt/pw-browsers/chromium', ...(proxy ? { proxy: { server: proxy } } : {}) });
const context = await browser.newContext({ ignoreHTTPSErrors: Boolean(proxy), viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 2 });
await context.route((u) => !(u.protocol === 'data:' || u.origin === origin || u.hostname.endsWith('supabase.co') || /fonts\.(googleapis|gstatic)\.com$/.test(u.hostname)), (r) => r.abort());
const page = await context.newPage(); page.setDefaultTimeout(60000);
const errors = []; page.on('pageerror', (e) => errors.push(e.message.slice(0, 160)));
const results = []; const check = (n, ok, d = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? '  — ' + d : ''}`); };
const planCard = () => page.locator('[data-testid=plan-card]');
const ticked = () => page.locator('[data-testid=plan] input[type=checkbox]').evaluateAll((els) => els.map((e) => `${e.parentElement.textContent.trim()}:${e.checked ? 1 : 0}`).join(','));
const putDone = () => page.waitForResponse((r) => r.url().endsWith('/plan') && r.request().method() === 'PUT', { timeout: 10000 }).catch(() => null);
let projectId = null;
try {
  await page.goto(base.toString()); await page.goto(`${origin}/login`); await page.waitForLoadState('networkidle').catch(() => {}); await page.waitForTimeout(500);
  await page.fill('#email', creds.email); await page.fill('#password', creds.password);
  await Promise.all([page.waitForURL((u) => !u.pathname.startsWith('/login')), page.click('button[type=submit]')]);
  projectId = await page.evaluate(async () => (await (await fetch('/api/projects', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ businessName: 'E2E plan kept (auto-deleted)', industry: 'Hair salon', description: 'A friendly hair salon in Addis Ababa.' }) })).json()).project.id);
  await page.goto(`${origin}/projects/${projectId}`); await page.waitForLoadState('networkidle').catch(() => {});

  // Choose a kit from the list (no AI is used when a kit is chosen), make the plan, untick a page.
  await page.waitForFunction(() => document.querySelectorAll('[data-testid=plan-kit] option').length > 2);
  const kitValue = await page.locator('[data-testid=plan-kit] option').nth(2).getAttribute('value');
  const kitName = (await page.locator('[data-testid=plan-kit] option').nth(2).textContent()).trim();
  await page.selectOption('[data-testid=plan-kit]', kitValue);
  await page.click('[data-testid=make-plan]');
  await page.locator('[data-testid=plan]').waitFor();
  const planText = await page.locator('[data-testid=plan]').innerText();
  check('plan made with the chosen kit, no AI', planText.includes(kitName.split(' (')[0]) && /You chose this kit/.test(planText) && !/AI was not available/.test(planText), planText.split('\n').slice(0, 2).join(' | '));
  const saved = putDone();
  await page.locator('[data-testid=plan] input[type=checkbox]').first().uncheck();
  check('change saved to the project', Boolean(await saved));
  const before = await ticked();

  // Away to the Social tab and back
  await page.click('[data-testid=tab-social]');
  await page.locator('[data-testid=social-studio]').waitFor();
  await page.click('[data-testid=tab-overview]');
  await page.locator('[data-testid=plan]').waitFor({ timeout: 15000 });
  check('after the Social tab: plan still there', true);
  check('after the Social tab: kit choice kept', (await page.locator('[data-testid=plan-kit]').inputValue()) === kitValue);
  check('after the Social tab: page ticks kept', (await ticked()) === before, before);
  check('says the plan was kept', await page.locator('[data-testid=plan-kept]').isVisible());
  await planCard().screenshot({ path: `${shots}/plan-kept.png` });

  // Reload the whole page
  await page.reload(); await page.waitForLoadState('networkidle').catch(() => {});
  await page.locator('[data-testid=plan]').waitFor({ timeout: 15000 });
  check('after reload: plan, kit and ticks kept', (await page.locator('[data-testid=plan-kit]').inputValue()) === kitValue && (await ticked()) === before);

  // Discard
  const cleared = putDone();
  await page.click('[data-testid=plan-discard]');
  await cleared;
  await page.reload(); await page.waitForLoadState('networkidle').catch(() => {});
  await page.waitForTimeout(1500);
  check('discard: plan gone after reload, kit choice still kept', (await page.locator('[data-testid=plan]').count()) === 0 && (await page.locator('[data-testid=plan-kit]').inputValue()) === kitValue);
  check('no page errors', errors.length === 0, errors.slice(0, 2).join(' | '));
} catch (e) {
  check('script ran to the end', false, String(e.message).slice(0, 300));
} finally {
  if (projectId) console.log(`cleanup: deleted test project (${await page.evaluate(async (id) => (await fetch(`/api/projects/${id}`, { method: 'DELETE' })).status, projectId).catch(() => 'error')})`);
  await browser.close();
}
const failed = results.filter((r) => !r).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
process.exit(failed ? 1 : 0);
