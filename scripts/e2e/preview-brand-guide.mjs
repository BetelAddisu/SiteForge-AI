#!/usr/bin/env node
/** Brand guideline maker end to end: Brand guide tab → logo → logo colours → 10 templates →
 *  font upload → Write with AI (1 AI request; skip with NO_AI=1) → autosave + reload → present mode →
 *  logo pack → Use for my website → share link (public, without login) → stop sharing.
 *   BASE_URL=... E2E_CREDENTIALS=... SHOTS_DIR=docs/brand-guide node scripts/e2e/preview-brand-guide.mjs */
import { readFileSync, mkdirSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { deflateSync } from 'node:zlib';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const base = new URL(process.env.BASE_URL); const origin = base.origin;
const creds = JSON.parse(readFileSync(process.env.E2E_CREDENTIALS, 'utf8'));
const shots = process.env.SHOTS_DIR || '.'; mkdirSync(shots, { recursive: true });
const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/opt/pw-browsers/chromium', ...(proxy ? { proxy: { server: proxy } } : {}) });
const ctxOpts = { ignoreHTTPSErrors: Boolean(proxy), viewport: { width: 1500, height: 950 }, acceptDownloads: true };
const allow = (u) => u.origin === origin || u.hostname.endsWith('supabase.co') || /fonts\.(googleapis|gstatic)\.com$/.test(u.hostname);
const context = await browser.newContext(ctxOpts);
await context.route((u) => !allow(u), (r) => r.abort());
const page = await context.newPage(); page.setDefaultTimeout(60000);
const errors = []; page.on('pageerror', (e) => errors.push(e.message.slice(0, 160)));
const results = []; const check = (n, ok, d = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? '  — ' + d : ''}`); };

/** A PNG logo on a white background (brown ring + bar), made without extra libraries. */
function pngLogo() {
  const w = 300, h = 120, raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 3 + 1)] = 0;
    for (let x = 0; x < w; x++) {
      const d = Math.hypot(x - 60, y - 60);
      const ring = d < 50 && d > 22, bar = x > 130 && x < 285 && y > 40 && y < 80;
      const [r, g, b] = ring ? [124, 45, 18] : bar ? [245, 158, 11] : [255, 255, 255];
      raw.set([r, g, b], y * (w * 3 + 1) + 1 + x * 3);
    }
  }
  const crc = (buf) => { let c = ~0; for (const v of buf) { c ^= v; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); } return ~c >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

const fontPath = ['/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', '/usr/share/fonts/truetype/liberation/LiberationSerif-Bold.ttf'].find(existsSync);
let projectId = null;
try {
  await page.goto(base.toString()); await page.goto(`${origin}/login`); await page.waitForLoadState('networkidle').catch(() => {}); await page.waitForTimeout(500);
  await page.fill('#email', creds.email); await page.fill('#password', creds.password);
  await Promise.all([page.waitForURL((u) => !u.pathname.startsWith('/login')), page.click('button[type=submit]')]);
  projectId = await page.evaluate(async () => {
    const r = await fetch('/api/projects', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ businessName: 'E2E Abebe Coffee (auto-deleted)', industry: 'Coffee roaster', description: 'Single-origin Ethiopian coffee roasted in Addis Ababa for cafés and homes.' }) });
    const id = (await r.json()).project.id;
    const els = [
      { id: 'hdr0001', elType: 'container', settings: {}, elements: [{ id: 'logo001', elType: 'widget', widgetType: 'image', settings: { image: { url: 'https://kit.example/brand-logo.png' } } }] },
      { id: 'body001', elType: 'container', settings: {}, elements: [{ id: 'head001', elType: 'widget', widgetType: 'heading', settings: { title: 'Hello' } }] },
    ];
    await fetch(`/api/projects/${id}/editor`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ elementorData: { version: '0.4', elements: els } }) });
    return id;
  });

  // Sidebar → Brand guidelines list → project's Brand guide tab
  await page.goto(`${origin}/brand`);
  await page.locator('[data-testid=brand-list] a').first().waitFor();
  check('Brand guidelines page lists the project', (await page.locator('[data-testid=brand-list]').innerText()).includes('E2E Abebe Coffee'));
  await page.locator(`[data-testid=brand-list] a[href="/projects/${projectId}?tab=brand"]`).click();
  await page.locator('[data-testid=brand-studio]').waitFor();
  check('opens on the Brand guide tab with 15 slides', (await page.locator('[data-testid^=slide-]').count()) === 15);
  check('10 template thumbnails', (await page.locator('[data-testid^=brand-template-]').count()) === 10);

  // Logo + its colours
  const before = await page.locator('[data-testid=brand-colour-primary]').inputValue();
  await page.locator('[data-testid=brand-studio] [data-testid=logo-input]').setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: pngLogo() });
  await page.locator('[data-testid=brand-use-logo-colours]').waitFor();
  await page.click('[data-testid=brand-use-logo-colours]');
  await page.waitForTimeout(800);
  const primary = await page.locator('[data-testid=brand-colour-primary]').inputValue();
  check('logo colours become the brand colours', primary !== before, `${before} → ${primary}`);
  await page.waitForFunction(() => document.querySelectorAll('[data-testid=slide-versions] img').length >= 6, null, { timeout: 30000 });
  const white = await page.locator('[data-testid=slide-versions] img').nth(2).evaluate((im) => im.src.startsWith('data:image/png'));
  check('logo versions made (white, black, brand colour)', white);

  // Every template
  for (const id of ['minimal', 'bold', 'editorial', 'corporate', 'playful', 'luxury', 'tech', 'organic', 'monochrome', 'retro']) {
    await page.click(`[data-testid=brand-template-${id}]`);
    await page.waitForTimeout(700);
    await page.locator('[data-testid=slide-cover]').screenshot({ path: `${shots}/cover-${id}.png` });
  }
  await page.click('[data-testid=brand-template-editorial]');
  check('template selected', (await page.locator('[data-testid=brand-template-editorial]').getAttribute('aria-pressed')) === 'true');

  // Font upload
  if (fontPath) {
    await page.locator('[data-testid=brand-font-heading-file]').setInputFiles(fontPath);
    await page.waitForFunction(() => /upload/i.test(document.querySelector('[data-testid=slide-type]')?.textContent || ''), null, { timeout: 30000 });
    const fam = await page.locator('[data-testid=brand-font-heading]').inputValue();
    await page.waitForTimeout(2500);
    const loaded = await page.evaluate((f) => document.fonts.check(`40px "${f}"`) && [...document.fonts].some((x) => x.family.replace(/"/g, '') === f && x.status === 'loaded'), fam);
    check('uploaded font is used in the slides', loaded, fam);
  }

  // Texts
  await page.fill('[data-testid=brand-tagline]', 'Fresh coffee from the highlands');
  if (!process.env.NO_AI) {
    await page.click('[data-testid=brand-ai]');
    await page.waitForFunction(() => !document.querySelector('[data-testid=brand-ai]')?.hasAttribute('disabled'), null, { timeout: 90000 });
    const mission = await page.locator('#bm').inputValue();
    check('Write with AI fills the texts', mission.length > 20, mission.slice(0, 90));
  }
  await page.waitForFunction(() => document.querySelector('[data-testid=brand-save-state]')?.textContent === 'Saved', null, { timeout: 20000 });
  await page.screenshot({ path: `${shots}/brand-studio.png`, fullPage: false });
  for (const id of ['about', 'versions', 'icons', 'colours', 'type', 'mockups1', 'mockups2']) await page.locator(`[data-testid=slide-${id}]`).screenshot({ path: `${shots}/slide-${id}.png` });

  // Saved after reload
  await page.reload();
  await page.locator('[data-testid=brand-studio]').waitFor();
  check('settings kept after reload', (await page.locator('[data-testid=brand-template-editorial]').getAttribute('aria-pressed')) === 'true' && (await page.locator('[data-testid=brand-colour-primary]').inputValue()) === primary);

  // Present mode
  await page.click('[data-testid=deck-present]');
  await page.locator('[data-testid=deck-presenter]').waitFor();
  await page.keyboard.press('ArrowRight');
  check('present mode with arrow keys', (await page.locator('[data-testid=deck-counter]').innerText()) === '2 / 15');
  await page.screenshot({ path: `${shots}/present.png` });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);

  // Logo pack
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-testid=deck-pack]')]);
  check('logo pack downloads', /brand-pack\.zip$/.test(dl.suggestedFilename()), dl.suggestedFilename());

  // Use for my website
  await page.click('[data-testid=brand-apply]');
  await page.locator('[data-testid=brand-studio] [role=status]').waitFor({ timeout: 60000 });
  const site = await page.evaluate(async (id) => { const r = await (await fetch(`/api/projects/${id}/editor`)).json(); return JSON.stringify(r.elementorData.elements); }, projectId);
  check('Use for my website puts the logo in the header', site.includes('data:image/png;base64') && !site.includes('brand-logo.png'));

  // Share link, opened without logging in
  await page.click('[data-testid=brand-share]');
  await page.locator('[data-testid=brand-share-url]').waitFor();
  const shareUrl = await page.locator('[data-testid=brand-share-url]').inputValue();
  const anon = await browser.newContext(ctxOpts);
  await anon.route((u) => !allow(u), (r) => r.abort());
  const p2 = await anon.newPage();
  await p2.goto(base.toString()); // Vercel share cookie only (no app login)
  await p2.goto(shareUrl);
  await p2.locator('[data-testid=slide-cover]').waitFor({ timeout: 30000 }).catch(() => {});
  check('share link opens without login', (await p2.locator('[data-testid^=slide-]').count()) === 15, p2.url().replace(/\?.*/, ''));
  await p2.screenshot({ path: `${shots}/share-page.png` });
  await page.click('[data-testid=brand-share]');
  await page.waitForTimeout(1500);
  const after = await p2.goto(shareUrl);
  check('stop sharing turns the link off', after.status() === 404, String(after.status()));
  await anon.close();

  // Phone width
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(800);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  await page.screenshot({ path: `${shots}/phone.png` });
  check('no sideways scrolling on a phone', overflow <= 1, `${overflow}px`);
  check('no page errors', errors.length === 0, errors.join(' | ').slice(0, 200));
} catch (e) {
  check('script ran to the end', false, String(e.message).slice(0, 300));
  await page.screenshot({ path: `${shots}/brand-guide-failure.png` }).catch(() => {});
} finally {
  if (projectId && !process.env.KEEP) { await page.goto(`${origin}/projects`).catch(() => {}); console.log('cleanup', await page.evaluate(async (id) => (await fetch(`/api/projects/${id}`, { method: 'DELETE' })).status, projectId).catch(() => 'error')); }
  console.log(`${results.filter(Boolean).length}/${results.length} passed`);
  await browser.close();
}
