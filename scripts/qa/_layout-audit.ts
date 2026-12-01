import { readFileSync, writeFileSync, mkdirSync } from 'fs';
import { join } from 'path';
import { chromium } from 'playwright';
import { loadKitPageSettings } from './_kit-page-settings';

async function main() {
  const [, , tplPath, outName = 'out'] = process.argv;
  if (!tplPath) {
    console.error('usage: tsx scripts/qa/_layout-audit.ts <template.json> [outName]');
    process.exit(1);
  }
  const json = JSON.parse(readFileSync(tplPath, 'utf8'));
  const wrapper = json.content;
  const content = Array.isArray(wrapper) ? wrapper : wrapper?.content;
  const kitSlug = json.kitSlug || wrapper?.kitSlug || '';
  const globalPageSettings = loadKitPageSettings(kitSlug);
  const { renderElementorToHtml } = await import('../../src/lib/preview/render');
  const html = renderElementorToHtml(content, {
    title: json.name || outName,
    globalKitPageSettings: globalPageSettings,
  });
  const htmlPath = join('scripts', 'qa', `${outName}.html`);
  writeFileSync(htmlPath, html, 'utf8');

  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 1600 } });
    await page.setContent(html, { waitUntil: 'domcontentloaded', timeout: 20000 });
    await page.evaluate(() => document.fonts.ready).catch(() => {});
    await page.waitForTimeout(1200);

    const audit = await page.evaluate(() => {
      const vw = document.documentElement.clientWidth;
      const issues: string[] = [];
      const imgIssues: unknown[] = [];

      // 1. Horizontal overflow detection
      document.querySelectorAll('*').forEach((el) => {
        const r = el.getBoundingClientRect();
        if (r.width > 0 && r.right > vw + 2) {
          const tag = el.tagName.toLowerCase();
          const cls = (el.className && typeof el.className === 'string' ? el.className : '').toString().slice(0, 60);
          const txt = (el.textContent || '').trim().slice(0, 30);
          issues.push(`OVERFLOW ${tag}.${cls} right=${Math.round(r.right)} width=${Math.round(r.width)} text="${txt}"`);
        }
      });

      // 2. Image sizing analysis
      document.querySelectorAll('img').forEach((img) => {
        const nw = (img as HTMLImageElement).naturalWidth;
        const nh = (img as HTMLImageElement).naturalHeight;
        const cw = img.getBoundingClientRect().width;
        const ch = img.getBoundingClientRect().height;
        const src = (img.getAttribute('src') || '').slice(0, 70);
        if (!nw || !nh) {
          imgIssues.push({ src, note: 'NO_NATURAL_SIZE (failed to load?)', cw: Math.round(cw), ch: Math.round(ch) });
          return;
        }
        const natRatio = nw / nh;
        const dispRatio = cw / ch;
        const aspectDistortion = Math.abs(natRatio - dispRatio) / Math.max(natRatio, dispRatio);
        if (aspectDistortion > 0.15) {
          imgIssues.push({
            src,
            natural: `${nw}x${nh}`,
            shown: `${Math.round(cw)}x${Math.round(ch)}`,
            natRatio: natRatio.toFixed(2),
            dispRatio: dispRatio.toFixed(2),
            distortion: Math.round(aspectDistortion * 100) + '%',
            cls: (img.className || '').toString().slice(0, 40),
          });
        }
        if (cw > vw + 2) {
          imgIssues.push({ src, note: 'WIDER_THAN_VIEWPORT', cw: Math.round(cw), vw });
        }
      });

      return { vw, issues: issues.slice(0, 60), imgIssues, imgIssueCount: imgIssues.length, overflowCount: issues.length, bodyScrollWidth: document.body.scrollWidth };
    });

    console.log('viewport:', audit.vw, 'body scrollWidth:', audit.bodyScrollWidth);
    console.log('overflow count:', audit.overflowCount);
    console.log('image issue count:', audit.imgIssueCount);
    console.log('\n--- IMAGE ISSUES ---');
    for (const i of audit.imgIssues) console.log(JSON.stringify(i));
    console.log('\n--- OVERFLOW (first 60) ---');
    for (const i of audit.issues) console.log(i);

    writeFileSync(join('scripts', 'qa', 'shots', `${outName}-audit.json`), JSON.stringify(audit, null, 2), 'utf8');
  } finally {
    await browser.close();
  }
}

main().catch((err) => { console.error(err); process.exit(1); });
