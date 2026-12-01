import { readFileSync, writeFileSync, mkdirSync, readdirSync } from 'fs';
import { join } from 'path';
import { chromium } from 'playwright';
import { renderElementorToHtml } from '../../src/lib/preview/render';
import { loadKitPageSettings } from './_kit-page-settings';

function globTemplates(): string[] {
  const out: string[] = [];
  const scan = (dir: string) => {
    const entries = readdirSync(dir, { withFileTypes: true });
    const subDirs = entries.filter((x) => x.isDirectory() && x.name !== 'screenshots');
    for (const f of entries) {
      if (f.isFile() && f.name.endsWith('.json') && !f.name.includes('kit-manifest') && !f.name.includes('global-kit-styles') && f.name !== 'manifest.json') {
        out.push(join(dir, f.name));
      }
    }
    for (const d of subDirs) scan(join(dir, d.name));
  };
  scan('templates');
  return out;
}

async function main() {
  const files = globTemplates();
  console.log(`Auditing ${files.length} template files...\n`);

  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1200, height: 1600 } });
  const results: Array<Record<string, unknown>> = [];

  for (const file of files) {
    const json = JSON.parse(readFileSync(file, 'utf8'));
    const wrapper = json.content;
    const content = Array.isArray(wrapper) ? wrapper : wrapper?.content;
    if (!content || !content.length) continue;
    const kitSlug = json.kitSlug || wrapper?.kitSlug || '';
    const globalPageSettings = loadKitPageSettings(kitSlug);
    let html;
    try {
      html = renderElementorToHtml(content, { title: json.name || file, globalKitPageSettings: globalPageSettings });
    } catch (e) {
      results.push({ file, name: json.name, error: String(e) });
      continue;
    }
    await page.setContent(html, { waitUntil: 'domcontentloaded', timeout: 20000 }).catch(() => {});
    await page.waitForTimeout(900);

    const audit = await page.evaluate(() => {
      const vw = document.documentElement.clientWidth;
      const overflow: string[] = [];
      document.querySelectorAll('*').forEach((el) => {
        const r = el.getBoundingClientRect();
        if (r.width > 0 && r.right > vw + 2) {
          const tag = el.tagName.toLowerCase();
          const cls = (typeof el.className === 'string' ? el.className : '').toString().slice(0, 50);
          overflow.push(`${tag}.${cls}[w=${Math.round(r.width)},r=${Math.round(r.right)}]`);
        }
      });
      const imgIssues: string[] = [];
      document.querySelectorAll('img').forEach((img) => {
        const nw = (img as HTMLImageElement).naturalWidth;
        const nh = (img as HTMLImageElement).naturalHeight;
        const cw = img.getBoundingClientRect().width;
        const ch = img.getBoundingClientRect().height;
        const src = (img.getAttribute('src') || '').replace(/^https?:\/\/kit\.[^/]+/, '').slice(0, 45);
        if (!nw || !nh) {
          imgIssues.push(`LOADFAIL:${src} [${Math.round(cw)}x${Math.round(ch)}]`);
          return;
        }
        const nr = nw / nh;
        const dr = cw / ch;
        const dist = Math.abs(nr - dr) / Math.max(nr, dr);
        if (dist > 0.12) imgIssues.push(`STRETCH:${src} ${nw}x${nh}->${Math.round(cw)}x${Math.round(ch)} (${Math.round(dist * 100)}%)`);
        if (cw > vw + 2) imgIssues.push(`OVRWIDE:${src} cw=${Math.round(cw)}`);
      });
      return { vw, overflow, imgIssues, bodyScroll: document.body.scrollWidth };
    });

    const name = json.name || file;
    if (audit.overflow.length || audit.imgIssues.length) {
      results.push({
        file,
        name,
        kit: kitSlug,
        overflow: audit.overflow.slice(0, 6),
        imgIssues: audit.imgIssues.slice(0, 8),
        overflowCount: audit.overflow.length,
        imgCount: audit.imgIssues.length,
      });
    }
  }

  await browser.close();

  writeFileSync(join('scripts', 'qa', 'shots', 'audit-summary.json'), JSON.stringify(results, null, 2), 'utf8');
  console.log(`\nTemplates with issues: ${results.length}`);
  for (const r of results) {
    console.log(`\n== ${r.name} [${r.file}] (overflow=${r.overflowCount}, img=${r.imgCount}) ==`);
    for (const i of (r.overflow as string[]) || []) console.log('  OF:', i);
    for (const i of (r.imgIssues as string[]) || []) console.log('  IMG:', i);
  }
}

main().catch((err) => { console.error(err); process.exit(1); });
