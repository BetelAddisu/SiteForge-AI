#!/usr/bin/env node
/** Social import (PRD 06, 14a) on the preview: Instagram export ZIP (built here from generated
 *  photos, no real client data), photo upload, look of the feed, details, generation with the
 *  client's photos, Use photos / colours / details (+ undo each), pasted LinkedIn text, editor
 *  canvas, delete. Uses no AI requests (the "Read the captions with AI" button is not clicked).
 *   BASE_URL=... E2E_CREDENTIALS=... SHOTS_DIR=docs/social node scripts/e2e/preview-social.mjs */
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const sharp = require('sharp');
const JSZip = require('jszip');

const base = new URL(process.env.BASE_URL); const origin = base.origin;
const creds = JSON.parse(readFileSync(process.env.E2E_CREDENTIALS, 'utf8'));
const shots = process.env.SHOTS_DIR || '.'; mkdirSync(shots, { recursive: true });
const work = join(tmpdir(), `sf-social-${Date.now()}`); mkdirSync(work, { recursive: true });

// ---- test data: a warm, light "coffee shop" feed --------------------------------------------
/** A photo-like picture: soft gradient + a few shapes in the given colours. */
async function fakePhoto(w, h, [bg1, bg2, ...accents]) {
  const shapes = accents.map((c, i) => `<circle cx="${(0.25 + 0.25 * i) * w}" cy="${(0.55 + 0.1 * (i % 2)) * h}" r="${0.14 * Math.min(w, h)}" fill="${c}"/>`).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${bg1}"/><stop offset="1" stop-color="${bg2}"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#g)"/>${shapes}<rect x="${w * 0.1}" y="${h * 0.8}" width="${w * 0.8}" height="${h * 0.06}" rx="8" fill="${accents[0] ?? bg2}" opacity="0.6"/></svg>`;
  return sharp(Buffer.from(svg)).jpeg({ quality: 88 }).toBuffer();
}
const FEED = [
  [1440, 1440, ['#f6efe4', '#e9d8bf', '#8a4b2a', '#c98b4e']],
  [1080, 1350, ['#f3e9da', '#dcc3a0', '#5c3a24', '#2f6b5a']],
  [1440, 1080, ['#faf5ee', '#efe1cc', '#b5532f', '#d9a35f']],
  [1080, 1080, ['#efe3d0', '#d8bf98', '#6e4a2f', '#9fb38a']],
  [1080, 1350, ['#f7f1e8', '#e6d5bb', '#a0522d', '#3d5a4c']],
  [1600, 1200, ['#f2e6d4', '#dcc6a4', '#7a3e22', '#e0b36d']],
];
const asBytes = (s) => String.fromCharCode(...new TextEncoder().encode(s)); // Meta's escaping
const ts = (d) => Math.floor(Date.parse(d) / 1000);

async function buildExport() {
  const zip = new JSZip();
  const root = 'instagram-addis.roastery-2026-12-09';
  const posts = [];
  for (const [i, [w, h, colours]] of FEED.entries()) {
    const uri = `media/posts/2026${String(i + 1).padStart(2, '0')}/post_${i}.jpg`;
    zip.file(`${root}/${uri}`, await fakePhoto(w, h, colours));
    posts.push({ media: [{ uri, creation_timestamp: ts(`2026-0${i + 1}-15T10:00:00Z`), title: '' }], title: i === 0 ? asBytes('ቡና ሰዓት! Fresh Yirgacheffe today ☕ #addis') : `Roasting day ${i + 1} #coffee`, creation_timestamp: ts(`2026-0${i + 1}-15T10:00:00Z`) });
  }
  // Big exports come in parts: profile photo and story are in part 2.
  const part2 = new JSZip();
  part2.file(`${root}/media/profile/202601/profile.jpg`, await fakePhoto(800, 800, ['#f4ebdd', '#d6b88f', '#6b3f22']));
  part2.file(`${root}/media/stories/202602/story.jpg`, await fakePhoto(1080, 1920, ['#1d1d22', '#3a2d28', '#c98b4e']));
  // Same shape as the profile file, but someone else's: must not become the client's details.
  part2.file(`${root}/connections/followers_and_following/followers_1.json`, JSON.stringify([{ string_map_data: { Username: { value: 'not.the.client' }, Website: { value: 'wrong.example' } } }]));
  zip.file(`${root}/your_instagram_activity/messages/inbox/friend_123/photos/private.jpg`, await fakePhoto(600, 600, ['#ff0000', '#00ff00', '#0000ff']));
  zip.file(`${root}/your_instagram_activity/content/posts_1.json`, JSON.stringify(posts));
  zip.file(`${root}/personal_information/personal_information/personal_information.json`, JSON.stringify({
    profile_user: [{ string_map_data: { Username: { value: 'addis.roastery' }, Name: { value: 'Addis Roastery' }, Bio: { value: asBytes('Single-origin Ethiopian coffee, roasted daily in Bole. ቡና') }, Website: { value: 'addisroastery.example' }, 'Phone Number': { value: '+251 911 223344' } } }],
  }));
  const path = join(work, 'instagram-export-part1.zip');
  const path2 = join(work, 'instagram-export-part2.zip');
  writeFileSync(path, await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));
  writeFileSync(path2, await part2.generateAsync({ type: 'nodebuffer' }));
  const extra = [join(work, 'shop-front.jpg'), join(work, 'barista.png')];
  writeFileSync(extra[0], await fakePhoto(1600, 1000, ['#f8f3ea', '#e2cfb2', '#2f6b5a', '#b5532f']));
  writeFileSync(extra[1], await sharp(await fakePhoto(900, 1200, ['#f1e5d3', '#cfae84', '#5c3a24'])).png().toBuffer());
  return { zipPaths: [path, path2], extra };
}

// ---- browser ----------------------------------------------------------------------------------
const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/opt/pw-browsers/chromium', ...(proxy ? { proxy: { server: proxy } } : {}) });
const allow = (u) => u.protocol === 'data:' || u.protocol === 'blob:' || u.origin === origin || u.hostname.endsWith('supabase.co') || /fonts\.(googleapis|gstatic)\.com$/.test(u.hostname);
const context = await browser.newContext({ ignoreHTTPSErrors: Boolean(proxy), viewport: { width: 1440, height: 900 }, colorScheme: 'light', deviceScaleFactor: 2 });
await context.route((u) => !allow(u), (r) => r.abort());
const page = await context.newPage(); page.setDefaultTimeout(60000);
const errors = []; page.on('pageerror', (e) => errors.push(e.message.slice(0, 160)));
const results = []; const check = (n, ok, d = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? '  — ' + d : ''}`); };
const get = (url) => page.evaluate(async (u) => { const r = await fetch(u); return { status: r.status, type: r.headers.get('content-type'), body: r.headers.get('content-type')?.includes('json') ? await r.json() : await r.text() }; }, url);
/** The app scrolls inside its own panel, so "fullPage" shows one screen: use a tall window instead. */
const tallShot = async (path) => { await page.setViewportSize({ width: 1440, height: 2700 }); await page.waitForTimeout(600); await page.screenshot({ path }); await page.setViewportSize({ width: 1440, height: 900 }); };
const message = async () => (await page.locator('[data-testid=social-message]').textContent({ timeout: 120000 })) ?? '';

let projectId = null;
try {
  const { zipPaths, extra } = await buildExport();
  await page.goto(base.toString()); await page.goto(`${origin}/login`); await page.waitForLoadState('networkidle').catch(() => {});
  await page.waitForTimeout(500);
  await page.fill('#email', creds.email); await page.fill('#password', creds.password);
  await Promise.all([page.waitForURL((u) => !u.pathname.startsWith('/login')), page.click('button[type=submit]')]);
  projectId = await page.evaluate(async () => (await (await fetch('/api/projects', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ businessName: 'E2E Social check (auto-deleted)', industry: 'Coffee roaster', description: 'Coffee.' }) })).json()).project.id);
  const api = `/api/projects/${projectId}/social`;

  await page.goto(`${origin}/projects/${projectId}`); await page.waitForLoadState('networkidle').catch(() => {});
  await page.click('[data-testid=tab-social]');
  await page.locator('[data-testid=social-studio]').waitFor();
  check('import buttons wait for the rights tick', await page.locator('[data-testid=social-zip-button]').isDisabled());
  await page.screenshot({ path: `${shots}/social-empty.png` });

  // 1. Instagram export
  await page.locator('[data-testid=social-rights]').check();
  await page.setInputFiles('[data-testid=social-zip]', zipPaths);
  await page.locator('[data-testid=export-picker]').waitFor();
  const pickerText = await page.locator('[data-testid=export-picker]').textContent();
  check('export: posts + profile listed, story hidden', (await page.locator('[data-testid=export-photo]').count()) === 7, `${await page.locator('[data-testid=export-photo]').count()}`);
  check('export: private message photo skipped and said so', /1 photo\(s\) from private messages were skipped/.test(pickerText), pickerText.slice(0, 160));
  check('export: two ZIP parts read together, profile from the profile file only', /@addis\.roastery/.test(pickerText) && !/not\.the\.client/.test(pickerText));
  check('export: 6 newest posts ticked', /Import 6 photos/.test(await page.locator('[data-testid=export-import]').textContent()));
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${shots}/social-export-picker.png` });
  await page.click('[data-testid=export-import]');
  const m1 = await message();
  check('export: 6 photos imported', /6 photos added/.test(m1), m1);
  await page.locator('[data-testid=social-look]').waitFor();
  check('grid shows 6 photos', (await page.locator('[data-testid=social-photo]').count()) === 6);

  const o1 = (await get(api)).body;
  check('look: light, warm feed', o1.look?.tone === 'light' && o1.look?.temperature === 'warm', `${o1.look?.tone}/${o1.look?.temperature}/${o1.look?.moodLabel}`);
  check('look: palette of up to 5 colours', o1.look?.palette?.length >= 2 && o1.look.palette.length <= 5, (o1.look?.palette ?? []).map((p) => p.hex).join(' '));
  check('captions kept, Amharic decoded', o1.photos.some((p) => p.caption?.startsWith('ቡና ሰዓት!')), o1.photos.map((p) => p.caption).filter(Boolean)[0]);
  const fields = o1.suggestions.map((s) => s.field).join(',');
  check('details suggested from the profile', ['description', 'phone', 'website', 'instagram'].every((f) => fields.includes(f)), fields);
  const thumb = await get(`${api}/media/${o1.photos[0].id}?size=thumb`);
  check('photo served as WebP (owner)', thumb.status === 200 && thumb.type === 'image/webp', `${thumb.status} ${thumb.type}`);

  // 2. Plain photos
  await page.setInputFiles('[data-testid=social-files]', extra);
  const m2 = await message();
  check('upload: 2 photos added (JPG + PNG)', /2 photos added/.test(m2), m2);
  // Same photo again: recognised
  await page.setInputFiles('[data-testid=social-files]', extra[0]);
  const m3 = await message();
  check('upload: same photo recognised', /1 already there/.test(m3), m3);
  check('upload: no empty import kept for it', (await get(api)).body.sources.length === 2, `${(await get(api)).body.sources.length} imports`);

  // 3. Untick one photo
  await page.locator('[data-testid=social-photo]').first().click();
  await page.waitForResponse((r) => r.url().endsWith('/social') && r.request().method() === 'GET');
  check('untick: count updates', /7 of 8 photos used/.test(await page.locator('[data-testid=social-count]').textContent()), await page.locator('[data-testid=social-count]').textContent());

  // 4. Details
  await page.click('[data-testid=social-save-details]');
  await message();
  const proj = (await get(`/api/projects/${projectId}`)).body.project ?? (await get(`/api/projects/${projectId}`)).body;
  check('details saved (phone, website, Instagram link)', proj?.businessInfo?.contact?.phone === '+251 911 223344' && proj?.businessInfo?.website === 'https://addisroastery.example' && /instagram\.com\/addis\.roastery/.test(proj?.businessInfo?.socialLinks?.instagram ?? ''), JSON.stringify(proj?.businessInfo ?? {}).slice(0, 200));
  // 4b. Undo the saved details, then save them again
  await page.click('[data-testid=social-undo-details]');
  await message();
  const projU = (await get(`/api/projects/${projectId}`)).body; const pu = projU.project ?? projU;
  check('details: undo removes what was saved', !pu?.businessInfo?.contact?.phone && !pu?.businessInfo?.website && !pu?.businessInfo?.socialLinks?.instagram, JSON.stringify(pu?.businessInfo ?? {}).slice(0, 160));
  await page.click('[data-testid=social-save-details]');
  await message();

  // 4c. Pasted LinkedIn text: services, email and the LinkedIn link picked out
  await page.fill('[data-testid=social-paste-text]', 'Speciality coffee roasted daily in Bole.\nWhat we offer:\n- Espresso bar\n- Beans to take home\nWrite to hello@addisroastery.example');
  await page.fill('[data-testid=social-paste-url]', 'https://www.linkedin.com/company/addis-roastery/');
  const found = (await page.locator('[data-testid=social-paste]').textContent()) ?? '';
  check('paste: services, email and link found in the browser', /2 services/.test(found) && /email/.test(found) && /LinkedIn link/.test(found), found.slice(-120));
  await page.click('[data-testid=social-paste-add]');
  await message();
  const pastedFields = (await get(api)).body.suggestions.map((x) => x.field).join(',');
  check('paste: suggestions for services, email, LinkedIn', ['services', 'email', 'linkedin'].every((f) => pastedFields.includes(f)), pastedFields);
  await tallShot(`${shots}/social-pasted.png`);
  await page.click('[data-testid=social-save-details]');
  await message();
  const projP = (await get(`/api/projects/${projectId}`)).body; const pp = projP.project ?? projP;
  check('paste: services and LinkedIn link saved', JSON.stringify(pp?.businessInfo?.services) === '["Espresso bar","Beans to take home"]' && /linkedin\.com\/company\/addis-roastery/.test(pp?.businessInfo?.socialLinks?.linkedin ?? ''), JSON.stringify(pp?.businessInfo ?? {}).slice(0, 200));
  await tallShot(`${shots}/social-imported.png`);

  // 5. Colours → brand guide, then undo
  const before = (await get(`/api/projects/${projectId}/brand`)).body.brand.colors;
  await page.click('[data-testid=social-use-colors]');
  await message();
  const after = (await get(`/api/projects/${projectId}/brand`)).body.brand.colors;
  const suggested = (await get(api)).body.brand;
  check('colours: brand guide uses the feed colours', after.primary === suggested.primary && after.light === suggested.light, `${after.primary} ${after.secondary} ${after.accent}`);
  await page.click('[data-testid=social-undo-colors]');
  await message();
  const undone = (await get(`/api/projects/${projectId}/brand`)).body.brand.colors;
  check('colours: undo restores the previous colours', undone.primary === before.primary && undone.accent === before.accent, `${undone.primary}`);

  // 6. Generate (no AI): the client's photos replace the kit's demo photos
  const gen = await page.evaluate(async (id) => { const r = await fetch('/api/generate', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ projectId: id, useAI: false }) }); return { status: r.status, body: await r.json().catch(() => ({})) }; }, projectId);
  check('site generated without AI', gen.status === 200 && gen.body.success, JSON.stringify(gen.body).slice(0, 160));
  const html = (await get(`/api/projects/${projectId}/render`)).body;
  const embedded = (html.match(/data:image\/webp;base64,/g) || []).length;
  check('preview: client photos embedded', embedded >= 1, `${embedded} photo(s), ${(html.length / 1024).toFixed(0)} KB page`);
  check('preview: no raw references left', !html.includes('siteforge-media:'));
  await page.goto(`${origin}/api/projects/${projectId}/render`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2500);
  await page.screenshot({ path: `${shots}/social-site-generated.png` });

  // 7. Use photos on an existing site
  await page.goto(`${origin}/projects/${projectId}`); await page.waitForLoadState('networkidle').catch(() => {});
  await page.click('[data-testid=tab-social]');
  await page.locator('[data-testid=social-use-photos]').waitFor();
  // Tick the photo unticked in step 3 again, so this placement differs from the generated one.
  await page.locator('[data-testid=social-photo]').first().click();
  await page.waitForResponse((r) => r.url().endsWith('/social') && r.request().method() === 'GET');
  const homeOf = async () => { const b = (await get(`/api/projects/${projectId}`)).body; return JSON.stringify((b.project ?? b).elementorData?.elements ?? null); };
  const h0 = await homeOf();
  await page.click('[data-testid=social-use-photos]');
  const m4 = await message();
  check('use photos: pictures replaced', /show the client's photos/.test(m4), m4);
  const h1 = await homeOf();
  check('use photos: the page changed', h1 !== h0);
  await page.click('[data-testid=social-undo-photos]');
  const m4b = await message();
  check('use photos: undo puts the pictures back exactly', (await homeOf()) === h0, m4b);
  await page.click('[data-testid=social-use-photos]');
  await message();

  // 7b. Colours on the built site, then undo: back to exactly the kit's own colours
  const site = async () => { const b = (await get(`/api/projects/${projectId}`)).body; const p = b.project ?? b; return { kit: JSON.stringify(p.kitSettings), brand: p.brandColors ?? null, guide: (await get(`/api/projects/${projectId}/brand`)).body.brand.colors }; };
  const s0 = await site();
  await page.click('[data-testid=social-use-colors]');
  const m5 = await message();
  const s1 = await site();
  check('colours: website and brand guide use the feed colours', /website now use/.test(m5) && s1.kit !== s0.kit && s1.brand?.primary === s1.guide.primary, `${s1.brand?.primary}`);
  await page.click('[data-testid=social-undo-colors]');
  await message();
  const s2 = await site();
  check('colours: undo on the site restores the kit colours exactly', s2.kit === s0.kit && JSON.stringify(s2.brand) === JSON.stringify(s0.brand) && s2.guide.primary === s0.guide.primary, `${s2.guide.primary} / ${JSON.stringify(s2.brand)}`);
  await tallShot(`${shots}/social-site-tab.png`);

  // 8. Editor canvas shows the photos
  await page.goto(`${origin}/projects/${projectId}/editor`); await page.waitForLoadState('networkidle').catch(() => {});
  const frame = page.locator('iframe').first();
  await frame.waitFor({ timeout: 60000 });
  await page.waitForTimeout(5000);
  const srcdoc = (await frame.getAttribute('srcdoc')) ?? '';
  check('editor canvas: client photos embedded', /data:image\/webp;base64,/.test(srcdoc) && !srcdoc.includes('siteforge-media:'), `${(srcdoc.match(/data:image\/webp/g) || []).length} photo(s)`);
  await page.screenshot({ path: `${shots}/social-editor.png` });

  // 9. Dark mode
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto(`${origin}/projects/${projectId}`); await page.waitForLoadState('networkidle').catch(() => {});
  await page.click('[data-testid=tab-social]');
  await page.locator('[data-testid=social-look]').waitFor();
  await page.waitForTimeout(800);
  await tallShot(`${shots}/social-dark.png`);
  await page.emulateMedia({ colorScheme: 'light' });

  // 10. Delete the export import
  const sources = (await get(api)).body.sources;
  page.once('dialog', (d) => d.accept());
  await page.locator('button[aria-label="Delete import"]').first().click();
  await message();
  const o2 = (await get(api)).body;
  check('delete: import and its photos removed', o2.sources.length === sources.length - 1 && o2.photos.length === 2, `${o2.photos.length} photos left`);
  check('no page errors', errors.length === 0, errors.slice(0, 2).join(' | '));
} catch (e) {
  check('script ran to the end', false, String(e.message).slice(0, 300));
  await page.screenshot({ path: join(work, 'failure.png'), fullPage: true }).catch(() => {});
  console.log(`failure screenshot: ${join(work, 'failure.png')} at ${page.url()}`);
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
