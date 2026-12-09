import { describe, it, expect } from 'vitest';
import { htmlToSections, extractStyle, styleToKitSettings, toHex, findCards } from './convert';
import { parse } from 'node-html-parser';
import { renderElementorToHtml, type ElementorNode } from '../preview/render';
import { collectIds, type EditorNode } from '../editor/tree';

const PAGE = `<!doctype html><html><head>
<link href="https://fonts.googleapis.com/css2?family=Playfair+Display:wght@700&family=Inter:wght@400&display=swap" rel="stylesheet">
<style>
  body { font-family: 'Inter', sans-serif; color: #222222; background: #ffffff; }
  h1, h2 { font-family: "Playfair Display", serif; }
  .btn-primary { background-color: #e4572e; color: #fff; }
  a { color: #e4572e; }
  .muted { color: rgb(120, 120, 120); }
</style><script>console.log('x')</script></head>
<body><div id="app"><div class="wrap">
  <header><div class="logo">Acme Studio</div><nav><a href="/">Home</a><a href="/work">Work</a><a href="/about">About</a><a href="/contact">Contact</a></nav></header>
  <section class="hero"><h1>We build delightful websites</h1><p>Award-winning studio helping brands grow online since 2009.</p><a class="btn btn-primary" href="/start">Start a project</a><img src="/hero.jpg" alt=""></section>
  <section style="background-color:#f5f0e8"><h2>Our services</h2>
    <div class="grid">
      <div class="card"><img src="/a.png"><h3>Branding</h3><p>Logos and identity systems that last.</p></div>
      <div class="card"><img src="/b.png"><h3>Web design</h3><p>Fast, accessible websites for growing teams.</p></div>
      <div class="card"><img src="/c.png"><h3>Marketing</h3><p>Campaigns that bring the right customers.</p></div>
    </div>
  </section>
  <footer><p>© 2026 Acme Studio. All rights reserved.</p></footer>
</div></div></body></html>`;

describe('copy a website layout', () => {
  const sections = htmlToSections(PAGE);

  it('finds header, hero, services grid and footer', () => {
    expect(sections.map((s) => s.role)).toEqual(['header', 'hero', 'services', 'footer']);
  });

  it('builds a two-column hero (text + image placeholder) with heading, text and button', () => {
    const hero = JSON.stringify(sections[1].node);
    expect(hero).toContain('We build delightful websites');
    expect(hero).toContain('"widgetType":"button"');
    expect(hero).toContain('"width":{"unit":"%","size":50}');
    expect(hero).toContain('data:image/svg+xml'); // placeholder, never the original image
    expect(hero).not.toContain('/hero.jpg');
  });

  it('turns the repeated cards into a row of three cards and keeps the section background', () => {
    const svc = sections[2].node;
    const json = JSON.stringify(svc);
    expect(json).toContain('#f5f0e8');
    expect((json.match(/"header_size":"h4"/g) || []).length).toBe(3);
    expect(json).toContain('Branding');
  });

  it('produces unique ids and renders without errors', () => {
    const nodes = sections.map((s) => s.node) as EditorNode[];
    const all: string[] = [];
    const walk = (ns: EditorNode[]) => ns.forEach((n) => { all.push(n.id); walk(n.elements ?? []); });
    walk(nodes);
    expect(new Set(all).size).toBe(collectIds(nodes).size);
    expect(new Set(all).size).toBe(all.length);
    const html = renderElementorToHtml(nodes as ElementorNode[]);
    expect(html).toContain('We build delightful websites');
  });

  it('ignores scripts, styles and empty wrappers', () => {
    expect(JSON.stringify(sections)).not.toContain("console.log");
  });

  it('extracts the main accent colour, text colour and fonts', () => {
    const style = extractStyle(PAGE, [PAGE.match(/<style>([\s\S]*?)<\/style>/)![1]]);
    expect(style.colors.primary).toBe('#e4572e');
    expect(style.colors.text).toBe('#222222');
    expect(style.fonts.heading).toBe('Playfair Display');
    expect(style.fonts.body).toBe('Inter');
    const kit = styleToKitSettings(style);
    expect(JSON.stringify(kit)).toContain('"_id":"primary","title":"Primary","color":"#e4572e"');
  });

  it('normalises colours', () => {
    expect(toHex('#ABC')).toBe('#aabbcc');
    expect(toHex('rgb(255, 0, 10)')).toBe('#ff000a');
    expect(toHex('rgba(0,0,0,0.1)')).toBeNull();
  });

  it('only treats ≥3 similar children as cards', () => {
    expect(findCards(parse('<div><p>a</p><p>b</p></div>'))).toHaveLength(0);
  });
});

import { collectSlots, applySlots } from '../generator/slots';
import { deterministicFill } from '../generator/fill';
describe('copied text is never kept (no AI)', () => {
  it('replaces every text slot with the business own text', () => {
    const sections = htmlToSections(PAGE);
    const slots = collectSlots(sections.map((s) => ({ node: s.node, role: s.role })));
    const profile = { businessName: 'Addis Bloom', industry: 'Florist', description: 'Fresh flowers in Addis Ababa.', mainService: 'Wedding flowers', services: ['Events'] };
    const filled = applySlots(sections.map((s) => s.node), slots, deterministicFill(slots, profile, 2026, { replaceAll: true }));
    const text = JSON.stringify(filled);
    for (const original of ['We build delightful websites', 'Award-winning studio', 'Start a project', 'Logos and identity', 'Acme Studio', 'Branding']) {
      expect(text, original).not.toContain(original);
    }
    expect(text).toContain('Addis Bloom');
  });
});

describe('hidden text', () => {
  it('drops "Skip to content" links and screen-reader text, keeps hidden-wrapper images', () => {
    const html = `<html><body><a class="skip-link screen-reader-text" href="#content">Skip to content</a><header><a href="/">Brand</a></header><section><h1>Big title</h1><p>Some intro text here for the hero section.</p><span aria-hidden="true"><img src="https://x.test/a.jpg"></span></section></body></html>`;
    const out = JSON.stringify(htmlToSections(html, { keepImages: true }));
    expect(out).not.toContain('Skip to content');
    expect(out).toContain('Big title');
    expect(out).toContain('x.test/a.jpg');
  });
});
