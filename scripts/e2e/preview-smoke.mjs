#!/usr/bin/env node
/**
 * Logged-in smoke test against a deployed preview (real Supabase, real Vercel).
 *
 * Usage:
 *   BASE_URL="https://<preview-host>/?_vercel_share=..." \
 *   E2E_CREDENTIALS=/path/to/e2e-credentials.json \
 *   SHOTS_DIR=docs/phase1 node scripts/e2e/preview-smoke.mjs
 *
 * E2E_CREDENTIALS is a local JSON file {"email","password"} for the test
 * account. It is never committed. BASE_URL may include a Vercel share token
 * (preview deployments are behind Vercel login).
 *
 * Keeps traffic tiny (a handful of requests) to respect free-tier limits.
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
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || '/opt/pw-browsers/chromium',
  ...(proxy ? { proxy: { server: proxy } } : {}),
});
const context = await browser.newContext({ ignoreHTTPSErrors: Boolean(proxy), viewport: { width: 1280, height: 800 } });
const page = await context.newPage();
page.setDefaultTimeout(30000);

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`);
};

try {
  // 1. Vercel share link sets the bypass cookie, then lands on the app.
  await page.goto(base.toString(), { waitUntil: 'domcontentloaded' });

  // 2. Anonymous API call is refused.
  const anon = await page.evaluate(async () => (await fetch('/api/projects')).status);
  check('anonymous /api/projects refused', anon === 401, `status ${anon}`);

  // 3. Protected page redirects to login and keeps where we were going.
  await page.goto(`${origin}/projects`, { waitUntil: 'domcontentloaded' });
  check('protected page redirects to login', page.url().includes('/login?next=%2Fprojects'), page.url().replace(origin, ''));

  // 4. Log in with the test account.
  // Wait until React has hydrated the form, or typed values get wiped.
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.waitForTimeout(500);
  await page.fill('#email', creds.email);
  await page.fill('#password', creds.password);
  await Promise.all([page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 30000 }), page.click('button[type=submit]')]);
  check('login lands back on the requested page', new URL(page.url()).pathname === '/projects', new URL(page.url()).pathname);
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.screenshot({ path: `${shots}/preview-logged-in-projects.png` });

  // 5. Signed-in API behaviour.
  const api = await page.evaluate(async () => {
    const s = async (p, init) => (await fetch(p, init)).status;
    const me = await fetch('/api/users', { method: 'POST' });
    const meBody = await me.json().catch(() => ({}));
    return {
      me: me.status,
      isAdmin: meBody.isAdmin,
      projects: await s('/api/projects'),
      debug: await s('/api/debug/r2'),
      adminStatus: await s('/api/admin/status'),
      invite: await s('/api/admin/invite', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"email":"x@y.zz"}' }),
      otherUser: await s('/api/users/00000000-0000-0000-0000-000000000000'),
      ssrf: await s('/api/integrations/wordpress/test', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ url: 'http://169.254.169.254/latest/meta-data/?', username: 'a', appPassword: 'b' }),
      }),
    };
  });
  check('signed-in profile loads', api.me === 200, `status ${api.me}`);
  check('test account is not admin', api.isAdmin === false, `isAdmin ${api.isAdmin}`);
  check('signed-in /api/projects works', api.projects === 200, `status ${api.projects}`);
  check('non-admin blocked from debug', api.debug === 403, `status ${api.debug}`);
  check('non-admin blocked from admin status', api.adminStatus === 403, `status ${api.adminStatus}`);
  check('non-admin cannot send invites', api.invite === 403, `status ${api.invite}`);
  check("cannot read another user's profile", api.otherUser === 404, `status ${api.otherUser}`);
  check('WordPress test refuses internal address', api.ssrf === 400, `status ${api.ssrf}`);
} catch (err) {
  check('script ran to the end', false, String(err?.message || err).slice(0, 300));
  await page.screenshot({ path: `${shots}/preview-smoke-failure.png` }).catch(() => {});
} finally {
  await browser.close();
}

const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
process.exit(failed ? 1 : 0);
