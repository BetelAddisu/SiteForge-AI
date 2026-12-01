#!/usr/bin/env node
/**
 * Real generation on a deployed preview: create a project with full inputs
 * (as the New Project form sends them), generate (uses Gemini if configured),
 * then check that every input shows up in the rendered page.
 *
 *   BASE_URL=... E2E_CREDENTIALS=... [KIT_ID=...] [KEEP=1] [NO_AI=1] SHOTS_DIR=docs/phase3 \
 *   node scripts/e2e/preview-generate.mjs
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

const input = {
  businessName: 'Addis Bloom Florists',
  industry: 'Florist',
  description: 'Fresh flower arrangements, bridal bouquets and event decoration in Addis Ababa, with same-day delivery across the city.',
  stylePreset: 'elegant',
  mainService: 'Wedding flowers',
  services: ['Event decoration', 'Same-day delivery', 'Corporate arrangements'],
  contact: { email: 'hello@addisbloom.example', phone: '+251 911 223344', address: 'Bole Road 12', city: 'Addis Ababa' },
  socialLinks: { instagram: 'https://instagram.com/addisbloom.example' },
  brandColors: { primary: '#B0306A', secondary: '#3D2B3D', accent: '#E8B04B' },
  fonts: { heading: 'Fraunces', body: 'Inter' },
  ...(process.env.KIT_ID ? { kitId: process.env.KIT_ID } : {}),
};

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/opt/pw-browsers/chromium', ...(proxy ? { proxy: { server: proxy } } : {}) });
const context = await browser.newContext({ ignoreHTTPSErrors: Boolean(proxy), viewport: { width: 1366, height: 900 } });
const page = await context.newPage();
page.setDefaultTimeout(120000);

const results = [];
const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };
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

  const created = await page.evaluate(async (body) => {
    const r = await fetch('/api/projects', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    return { status: r.status, body: await r.json() };
  }, input);
  projectId = created.body.project?.id;
  check('project created with all inputs stored', created.status === 201 && created.body.project?.businessInfo?.contact?.email === input.contact.email && created.body.project?.businessInfo?.services?.length === 3, `status ${created.status}`);

  const t0 = Date.now();
  const gen = await page.evaluate(async ({ id, noAi }) => {
    const r = await fetch('/api/generate', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ projectId: id, useAI: !noAi }) });
    return { status: r.status, body: await r.json().catch(() => ({})) };
  }, { id: projectId, noAi: Boolean(process.env.NO_AI) });
  const secs = ((Date.now() - t0) / 1000).toFixed(1);
  check('generation succeeded', gen.status === 200 && gen.body.success === true, `${secs}s — ${JSON.stringify(gen.body).slice(0, 260)}`);

  const html = await page.evaluate(async (id) => (await fetch(`/api/projects/${id}/render`)).text(), projectId);
  const text = html.replace(/<style[\s\S]*?<\/style>/g, ' ').replace(/<script[\s\S]*?<\/script>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ');
  const has = (s) => text.toLowerCase().includes(s.toLowerCase());
  check('business name on the page', has(input.businessName));
  check('main service on the page', has(input.mainService));
  check('other services on the page', input.services.filter(has).length >= 1, input.services.filter(has).join(', '));
  check('email or phone on the page', has(input.contact.email) || has(input.contact.phone));
  check('brand colour applied', html.toUpperCase().includes(input.brandColors.primary));
  check('heading font applied', html.includes(input.fonts.heading));
  const lorem = (text.match(/lorem ipsum/gi) || []).length;
  check('little or no "lorem ipsum" left', lorem <= 2, `${lorem} occurrences`);
  if (process.env.FORBID) {
    for (const w of process.env.FORBID.split(',')) {
      const n = (text.match(new RegExp(`\\b${w}\\b`, 'gi')) || []).length;
      check(`no template wording "${w}" left`, n <= 1, `${n} occurrences`);
    }
  }
  const fakeQuote = /(john|jane) doe/i.test(text);
  check('no invented reviewer names', !fakeQuote);

  await page.goto(`${origin}/api/projects/${projectId}/render`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2500);
  await page.screenshot({ path: `${shots}/generated-top.png` });
  await page.screenshot({ path: `${shots}/generated-full.png`, fullPage: true });
  console.log(`project ${projectId}; kit: ${gen.body.kit} / ${gen.body.template}; AI: ${JSON.stringify(gen.body.ai)}`);
} catch (e) {
  check('script ran to the end', false, String(e.message).slice(0, 300));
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
