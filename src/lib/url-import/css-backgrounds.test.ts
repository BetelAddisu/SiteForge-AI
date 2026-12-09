import { describe, it, expect } from 'vitest';
import { parse } from 'node-html-parser';
import { blockBackground, buildCssIndex, imageSrc, topLevelRules } from './css-backgrounds';
import { htmlToSections } from './convert';

const CSS = `
:root{--e-global-color-primary:#0F1D2B}
.elementor-12 .elementor-element.elementor-element-ab12cd{background-color:var(--e-global-color-primary)}
.elementor-12 .elementor-element.elementor-element-ab12cd:hover{background-color:#ff0000}
@media (max-width:767px){.elementor-12 .elementor-element.elementor-element-ab12cd{background-color:#00ff00}}
.hero-wrap{background:#f4efe6 url("/img/hero.jpg") center/cover no-repeat}
`;
const base = new URL('https://theme.example/page/');

describe('section backgrounds from CSS', () => {
  it('reads top-level rules only (no @media)', () => {
    const sels = topLevelRules(CSS).map((r) => r.selector);
    expect(sels.some((s) => s.includes('@media'))).toBe(false);
    expect(sels.filter((s) => s.includes('ab12cd'))).toHaveLength(2);
  });
  it('matches Elementor element rules and resolves CSS variables, ignoring hover and phone rules', () => {
    const idx = buildCssIndex([CSS], base);
    const el = parse('<div class="elementor-element elementor-element-ab12cd e-con"><h2>Hi</h2></div>').firstChild as never;
    expect(blockBackground(el, idx)).toEqual({ color: '#0f1d2b', image: undefined });
  });
  it('finds a background on the wrapper just inside the block, with its picture', () => {
    const idx = buildCssIndex([CSS], base);
    const el = parse('<section><div class="hero-wrap"><h1>Hello</h1></div></section>').firstChild as never;
    expect(blockBackground(el, idx)).toEqual({ color: '#f4efe6', image: 'https://theme.example/img/hero.jpg' });
  });
  it('takes lazy-loaded image addresses and makes them absolute', () => {
    const img = parse('<img src="data:image/gif;base64,R0lGOD" data-src="../photos/a.jpg">').firstChild as never;
    expect(imageSrc(img, base)).toBe('https://theme.example/photos/a.jpg');
  });
});

describe('copy directly: keep images and backgrounds', () => {
  const PAGE = `<html><body>
    <section class="hero-wrap"><div><h1>Award-winning design studio</h1><p>We create brands and websites people remember for years.</p></div><img src="/img/team.jpg" alt="Our team"></section>
    <section class="elementor-element elementor-element-ab12cd"><h2>Our services include all of these</h2><p>Strategy, identity, websites and campaigns for growing companies.</p></section>
  </body></html>`;
  it('keeps nothing by default (placeholders, no CSS colours)', () => {
    const json = JSON.stringify(htmlToSections(PAGE));
    expect(json).not.toContain('team.jpg');
    expect(json).not.toContain('#0f1d2b');
  });
  it('keeps the original images and the section colours when asked', () => {
    const json = JSON.stringify(htmlToSections(PAGE, { keepImages: true, keepBackgrounds: true, base, css: buildCssIndex([CSS], base) }));
    expect(json).toContain('https://theme.example/img/team.jpg');
    expect(json).toContain('"alt":"Our team"');
    expect(json).toContain('"background_color":"#0f1d2b"');
    expect(json).toContain('https://theme.example/img/hero.jpg');
  });
});
