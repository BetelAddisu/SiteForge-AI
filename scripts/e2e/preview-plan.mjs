#!/usr/bin/env node
/**
 * Phase 13 check on a deployed preview: plan (mix) → generate home + pages → design check.
 * Uses AI (~10 requests). BASE_URL=... E2E_CREDENTIALS=... SHOTS_DIR=docs/phase13 node scripts/e2e/preview-plan.mjs
 */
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
let projectId = null;
try {
  await page.goto(base.toString()); await page.goto(`${origin}/login`); await page.waitForLoadState('networkidle').catch(() => {}); await page.waitForTimeout(500);
  await page.fill('#email', creds.email); await page.fill('#password', creds.password);
  await Promise.all([page.waitForURL((u) => !u.pathname.startsWith('/login')), page.click('button[type=submit]')]);
  projectId = await page.evaluate(async (creative) => {
    const r = await fetch('/api/projects', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ businessName: 'E2E plan test (auto-deleted)', ...(creative ? { industry: 'Creative', description: 'A premium digital media hub specialising in video production and social media content for YouTube and TikTok.', mainService: 'Video production', services: ['Social media content', 'Editing'] } : { industry: 'Hair salon', description: 'A friendly hair salon in Addis Ababa offering cuts, colour and bridal styling.', mainService: 'Haircuts', services: ['Colour', 'Bridal styling'] }), contact: { email: 'hello@salon.example', phone: '+251 911 000 000' } }) });
    return (await r.json()).project.id;
  }, Boolean(process.env.CREATIVE));
  await page.goto(`${origin}/projects/${projectId}`);
  // SINGLE=1: one kit; KIT_MATCH=text: choose that kit in the list (else AI recommendation)
  await page.locator('[data-testid=plan-card] input[type=radio]').nth(process.env.SINGLE ? 0 : 1).check();
  if (process.env.KIT_MATCH) {
    await page.waitForFunction(() => document.querySelectorAll('[data-testid=plan-kit] option').length > 1);
    const value = await page.locator('[data-testid=plan-kit] option', { hasText: process.env.KIT_MATCH }).first().getAttribute('value');
    await page.selectOption('[data-testid=plan-kit]', value);
  }
  await page.click('[data-testid=make-plan]');
  await page.locator('[data-testid=plan]').waitFor({ timeout: 60000 });
  const planText = await page.locator('[data-testid=plan]').innerText();
  console.log(planText.replace(/\n+/g, ' | ').slice(0, 600));
  const kits = (planText.match(/from ([^\n|]+)/g) || []).map((x) => x.trim());
  if (process.env.SINGLE) check('plan uses the chosen kit', !process.env.KIT_MATCH || planText.includes(process.env.KIT_MATCH), planText.split('\n')[0]);
  else check('plan lists mixed sections from more than one kit', new Set(kits).size >= 2, `${kits.length} sections, ${new Set(kits).size} kits`);
  check('plan suggests pages', (await page.locator('[data-testid=plan] input[type=checkbox]').count()) >= 2);
  await page.screenshot({ path: `${shots}/plan.png` });
  // keep it small: only two extra pages
  const boxes = page.locator('[data-testid=plan] input[type=checkbox]');
  const n = await boxes.count();
  for (let i = Number(process.env.KEEP_PAGES ?? 2); i < n; i++) await boxes.nth(i).uncheck();
  page.once('dialog', (d) => d.accept());
  await page.click('[data-testid=generate-plan]');
  await page.locator('[data-testid=plan-done], [data-testid=plan-card] .text-red-700').first().waitFor({ timeout: 240000 });
  const err = await page.locator('[data-testid=plan-card] .text-red-700').count() ? await page.locator('[data-testid=plan-card] .text-red-700').innerText() : '';
  check('generated home + pages without error', !err, err);
  const pages = await page.evaluate(async (id) => (await (await fetch(`/api/projects/${id}/pages`)).json()).pages.map((p) => p.title), projectId);
  check('pages created', pages.length === 1 + Math.min(n, Number(process.env.KEEP_PAGES ?? 2)), pages.join(', '));
  const gen = await page.evaluate(async (id) => (await (await fetch(`/api/projects/${id}`)).json()), projectId);
  const g = gen.project?.generatedContent ?? gen.generatedContent;
  console.log('ai:', JSON.stringify(g?.ai));
  check('AI wrote the home text', g?.ai?.used === true, JSON.stringify(g?.ai));
  await page.goto(`${origin}/projects/${projectId}/editor`);
  await page.frameLocator('[data-testid=canvas]').locator('[data-id]').first().waitFor();
  await page.waitForTimeout(1500);
  await page.click('[data-testid=design-check-button]');
  await page.locator('[data-testid=design-check]').waitFor();
  console.log('design check:', (await page.locator('[data-testid=design-check]').innerText()).replace(/\n+/g, ' | ').slice(0, 500));
  check('design check shows', true);
  await page.screenshot({ path: `${shots}/editor-design-check.png` });
  await page.goto(`${origin}/api/projects/${projectId}/render`, { waitUntil: 'load' });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${shots}/generated-home.png`, fullPage: true });
  check('no page errors', errors.length === 0, errors.join(' | ').slice(0, 200));
} catch (e) {
  check('script ran to the end', false, String(e.message).slice(0, 300));
  await page.screenshot({ path: `${shots}/plan-failure.png` }).catch(() => {});
} finally {
  if (projectId && !process.env.KEEP) {
    await page.goto(`${origin}/projects`).catch(() => {});
    console.log('cleanup', await page.evaluate(async (id) => (await fetch(`/api/projects/${id}`, { method: 'DELETE' })).status, projectId).catch(() => 'error'));
  }
  await browser.close();
}
const failed = results.filter((r) => !r).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
process.exit(failed ? 1 : 0);
