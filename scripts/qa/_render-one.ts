import { readFileSync, writeFileSync, mkdirSync } from 'fs';
import { join } from 'path';
import { renderElementorToHtml, type ElementorNode } from '../../src/lib/preview/render';
import { captureScreenshot } from '../../src/lib/preview/screenshot';
import { loadKitPageSettings } from './_kit-page-settings';

async function main() {
  const [, , tplPath, outName = 'out', mode = 'shot'] = process.argv;
  if (!tplPath) {
    console.error('usage: tsx scripts/qa/_render-one.ts <template.json> [outName] [html|shot]');
    process.exit(1);
  }
  const json = JSON.parse(readFileSync(tplPath, 'utf8'));
  const wrapper = json.content;
  const content = (Array.isArray(wrapper) ? wrapper : wrapper?.content) as ElementorNode[];
  const kitSlug = json.kitSlug || wrapper?.kitSlug || '';
  const globalPageSettings = loadKitPageSettings(kitSlug);
  const html = renderElementorToHtml(content, {
    title: json.name || outName,
    globalKitPageSettings: globalPageSettings,
  });
  const htmlPath = join('scripts', 'qa', `${outName}.html`);
  writeFileSync(htmlPath, html, 'utf8');
  console.log('wrote', htmlPath);
  if (mode === 'html') return;

  mkdirSync(join('scripts', 'qa', 'shots'), { recursive: true });
  const png = join('scripts', 'qa', 'shots', `${outName}.png`);
  const { chromium } = await import('playwright');
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 1600 } });
    page.on('requestfailed', () => {});
    await page.setContent(html, { waitUntil: 'domcontentloaded', timeout: 20000 });
    await page.evaluate(() => document.fonts.ready).catch(() => {});
    await page.waitForTimeout(1500);
    const buf = await page.screenshot({ fullPage: true });
    writeFileSync(png, buf);
    console.log('wrote', png);
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
