import { describe, it, expect } from 'vitest';
import JSZip from 'jszip';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { parseKitZip, summarizeGlobals, slugify, kitSlugFromZipName } from './import-kit';
import { classifySection, pageKindFromName, splitPage, sectionText } from './sections';
import type { EditorNode } from '../editor/tree';

const KITS_DIR = join(process.cwd(), 'templates');

async function zipFolder(dir: string): Promise<JSZip> {
  const zip = new JSZip();
  const walk = (d: string) => {
    for (const f of readdirSync(d)) {
      const p = join(d, f);
      if (statSync(p).isDirectory()) walk(p);
      else if (f.endsWith('.json')) zip.file(relative(dir, p), readFileSync(p));
    }
  };
  walk(dir);
  // round-trip like a real download
  return JSZip.loadAsync(await zip.generateAsync({ type: 'uint8array' }));
}

const kitDirs = readdirSync(KITS_DIR).filter((d) => statSync(join(KITS_DIR, d)).isDirectory());

describe('kit import (local kits zipped like R2)', () => {
  it('has local kits to test with', () => {
    expect(kitDirs.length).toBeGreaterThanOrEqual(4);
  });

  for (const dir of kitDirs) {
    it(`imports ${dir}`, async () => {
      const kit = await parseKitZip(await zipFolder(join(KITS_DIR, dir)), `${dir}.zip`);
      expect(kit.pages.length).toBeGreaterThan(3);
      expect(kit.globalSettings).not.toBeNull();
      expect(kit.colors.primary).toMatch(/^#|rgb/i);
      const home = kit.pages.find((p) => p.kind === 'home');
      expect(home, 'kit has a home page').toBeTruthy();
      expect(home!.sections[0].role).toBe('hero');
      expect(new Set(kit.pages.map((p) => p.slug)).size).toBe(kit.pages.length);
      for (const p of kit.pages) {
        // sections are exactly the page's top-level blocks, in order
        expect(p.sections.map((s) => s.node.id)).toEqual(p.elements.filter((e) => e.elType === 'container' || e.elType === 'section').map((e) => e.id));
      }
      const header = kit.pages.find((p) => p.kind === 'header');
      if (header) expect(header.sections.every((s) => s.role === 'header')).toBe(true);
      const footer = kit.pages.find((p) => p.kind === 'footer');
      if (footer) expect(footer.sections.every((s) => s.role === 'footer')).toBe(true);
    });
  }

  it('reports missing files instead of failing the whole kit', async () => {
    const zip = new JSZip();
    zip.file('manifest.json', JSON.stringify({ title: 'Broken', templates: [{ name: 'Home', source: 'templates/home.json' }, { name: 'Gone', source: 'templates/missing.json' }] }));
    zip.file('templates/home.json', JSON.stringify({ title: 'Home', content: [{ id: 'a1', elType: 'container', elements: [{ id: 'b1', elType: 'widget', widgetType: 'heading', settings: { title: 'Hi' } }] }] }));
    const kit = await parseKitZip(zip, 'broken.zip');
    expect(kit.pages).toHaveLength(1);
    expect(kit.warnings.some((w) => w.includes('missing.json'))).toBe(true);
    expect(kit.warnings.some((w) => w.includes('Global Kit Styles'))).toBe(true);
  });
});

describe('section roles', () => {
  const w = (widgetType: string, settings: Record<string, unknown> = {}): EditorNode => ({ id: Math.random().toString(16).slice(2, 9), elType: 'widget', widgetType, settings });
  const c = (...elements: EditorNode[]): EditorNode => ({ id: Math.random().toString(16).slice(2, 9), elType: 'container', elements });
  const ctx = { index: 2, total: 6, pageKind: 'home' as const };

  it('recognises common section types', () => {
    expect(classifySection(c(w('testimonial-carousel')), ctx).role).toBe('testimonials');
    expect(classifySection(c(w('price-table'), w('price-table')), ctx).role).toBe('pricing');
    expect(classifySection(c(w('heading', { title: 'Frequently asked questions' }), w('accordion')), ctx).role).toBe('faq');
    expect(classifySection(c(w('counter'), w('counter'), w('counter')), ctx).role).toBe('stats');
    expect(classifySection(c(w('heading', { title: 'Get in touch' }), w('form')), ctx).role).toBe('contact');
    expect(classifySection(c(w('icon-box'), w('icon-box'), w('icon-box'), w('heading', { title: 'Our services' })), ctx).role).toBe('services');
    expect(classifySection(c(w('text-editor', { editor: '© 2026 All rights reserved' })), { ...ctx, index: 5 }).role).toBe('footer');
    expect(classifySection(c(w('heading', { title: 'Welcome' }), w('button')), { ...ctx, index: 0 }).role).toBe('hero');
  });

  it('falls back to other when nothing matches', () => {
    expect(classifySection(c(w('spacer')), ctx).role).toBe('other');
  });

  it('derives page kinds from names', () => {
    expect(pageKindFromName('Home')).toBe('home');
    expect(pageKindFromName('Contact Us')).toBe('contact');
    expect(pageKindFromName('Global Kit Styles')).toBe('global-styles');
    expect(pageKindFromName('Anything', 'footer')).toBe('footer');
  });

  it('collects readable text from nested widgets and lists', () => {
    const t = sectionText(c(w('heading', { title: '<b>Big</b> title' }), w('icon-list', { icon_list: [{ text: 'One' }, { text: 'Two' }] })));
    expect(t).toContain('Big title');
    expect(t).toContain('One');
  });

  it('splitPage skips global styles pages and labels sections in order', () => {
    expect(splitPage([c(w('heading'))], 'Global Kit Styles').sections).toHaveLength(0);
    const { sections } = splitPage([c(w('heading', { title: 'Hello' })), c(w('form'))], 'Contact');
    expect(sections.map((s) => s.order)).toEqual([0, 1]);
    expect(sections[0].title).toBe('Hello');
  });
});

describe('helpers', () => {
  it('summarises kit colours and fonts', () => {
    const s = summarizeGlobals({
      system_colors: [{ _id: 'primary', color: '#111111' }, { _id: 'accent', color: '#ff0000' }],
      system_typography: [{ _id: 'primary', typography_font_family: 'Poppins' }, { _id: 'text', typography_font_family: 'Inter' }],
    });
    expect(s).toEqual({ colors: { primary: '#111111', accent: '#ff0000' }, fonts: { heading: 'Poppins', body: 'Inter' } });
  });
  it('slugifies names and zip files', () => {
    expect(slugify('Café & Bar — Home!')).toBe('cafe-bar-home');
    expect(kitSlugFromZipName('agenze-the-digital-agency-elementor-template-kit-2023-11-27-05-19-42-utc.zip')).toBe('agenze-the-digital-agency');
    expect(kitSlugFromZipName('kits/alkahraba-electrical-shop-store-woocommerce-el-2023-11-27-05-20-39-utc.zip')).toBe('alkahraba-electrical-shop-store');
  });
});
