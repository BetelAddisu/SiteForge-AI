import { readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import { chromium } from 'playwright';
import { loadKitPageSettings } from './_kit-page-settings';

async function main() {
  const [, , tplPath, outName = 'probe'] = process.argv;
  const json = JSON.parse(readFileSync(tplPath, 'utf8'));
  const wrapper = json.content;
  const content = Array.isArray(wrapper) ? wrapper : wrapper?.content;
  const kitSlug = json.kitSlug || wrapper?.kitSlug || '';
  const globalPageSettings = loadKitPageSettings(kitSlug);
  const { renderElementorToHtml } = await import('../../src/lib/preview/render');
  const html = renderElementorToHtml(content, { title: json.name, globalKitPageSettings: globalPageSettings });
  writeFileSync(join('scripts', 'qa', `${outName}.html`), html, 'utf8');

  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 1600 } });
    await page.setContent(html, { waitUntil: 'domcontentloaded', timeout: 20000 });
    await page.waitForTimeout(800);

    const probe = await page.evaluate(() => {
      const vw = document.documentElement.clientWidth;
      // Find the deepest/leftmost elements wider than viewport and trace their ancestors' widths
      const wide = [] as Array<{ tag: string; cls: string; w: number; right: number }>;
      document.querySelectorAll('*').forEach((el) => {
        const r = el.getBoundingClientRect();
        if (r.width > vw + 2 && r.width > 1300) {
          wide.push({ tag: el.tagName.toLowerCase(), cls: (typeof el.className === 'string' ? el.className : '').toString().slice(0, 70), w: Math.round(r.width), right: Math.round(r.right) });
        }
      });
      // Trace one element: its ancestor chain widths + key styles
      const target = wide[0]?.cls.split(' ').find((c) => c.startsWith('elementor-element-'));
      let chain = [] as Array<{ cls: string; w: number; minWidth: string; maxWidth: string; display: string; overflow: string; flex: string; position: string; left: number; right: number }>;
      if (target) {
        const el = document.querySelector('.' + target);
        let cur: Element | null = el;
        while (cur) {
          const cs = getComputedStyle(cur);
          const r = cur.getBoundingClientRect();
          chain.unshift({
            cls: (typeof cur.className === 'string' ? cur.className : '').toString().slice(0, 60) || cur.tagName.toLowerCase(),
            w: Math.round(r.width), minWidth: cs.minWidth, maxWidth: cs.maxWidth, display: cs.display, overflow: cs.overflowX, flex: cs.flex + ' ' + cs.flexBasis, position: cs.position, left: Math.round(r.left), right: Math.round(r.right),
          });
          cur = cur.parentElement;
        }
      }
      return { vw, bodyScroll: document.body.scrollWidth, wideCount: wide.length, wide: wide.slice(0, 12), chain };
    });

    console.log('viewport', probe.vw, 'bodyScroll', probe.bodyScroll, 'wideCount', probe.wideCount);
    console.log('\n--- WIDE ELEMENTS ---');
    for (const w of probe.wide) console.log(`${w.tag}.${w.cls} w=${w.w} right=${w.right}`);
    console.log('\n--- ANCESTOR CHAIN OF FIRST WIDE ELEMENT ---');
    for (const c of probe.chain) {
      console.log(`${c.cls}  [w=${c.w} minW=${c.minWidth} maxW=${c.maxWidth} disp=${c.display} ovx=${c.overflow} flex=${c.flex} pos=${c.position} L=${c.left} R=${c.right}]`);
    }
  } finally {
    await browser.close();
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
