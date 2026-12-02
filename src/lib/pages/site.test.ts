import { describe, it, expect } from 'vitest';
import { buildMenu, composePage, splitSiteParts, uniqueSlug } from './site';
import { hasOwnHeader, setNavMenus, siteMenuSlug } from './publish';
import { renderElementorToHtml } from '../preview/render';

const header = { id: 'h', elType: 'container', settings: {}, elements: [{ id: 'hn', elType: 'widget', widgetType: 'nav-menu', settings: {} }, { id: 'hl', elType: 'widget', widgetType: 'image', settings: {} }] };
const hero = { id: 'b', elType: 'container', settings: {}, elements: [{ id: 'bh', elType: 'widget', widgetType: 'heading', settings: { title: 'Welcome to our salon' } }] };
const footer = { id: 'f', elType: 'container', settings: {}, elements: [{ id: 'ft', elType: 'widget', widgetType: 'text-editor', settings: { editor: '© 2026 All rights reserved. Privacy policy' } }] };

describe('multi-page helpers', () => {
  it('makes unique, safe slugs', () => {
    expect(uniqueSlug('About Us!', [''])).toBe('about-us');
    expect(uniqueSlug('About', ['', 'about'])).toBe('about-2');
    expect(uniqueSlug('Café Menü', [])).toBe('cafe-menu');
    expect(uniqueSlug('???', [])).toBe('page');
    expect(uniqueSlug('api', [])).toBe('api-page');
  });

  it('splits header/footer off a page and composes them back', () => {
    const { parts, body } = splitSiteParts([header, hero, footer] as never);
    expect(parts.header.map((n) => n.id)).toEqual(['h']);
    expect(parts.footer.map((n) => n.id)).toEqual(['f']);
    expect(body.map((n) => n.id)).toEqual(['b']);
    expect(composePage(body, parts).map((n) => n.id)).toEqual(['h', 'b', 'f']);
    expect(splitSiteParts([hero] as never).body).toHaveLength(1);
    expect(hasOwnHeader([header, hero] as never)).toBe(true);
    expect(hasOwnHeader([hero] as never)).toBe(false);
  });

  it('puts the real pages into nav menus', () => {
    const menu = buildMenu([{ slug: '', title: 'Home' }, { slug: 'about', title: 'About' }], 'about', (s) => `?page=${s}`);
    expect(menu).toEqual([{ label: 'Home', href: '?page=' }, { label: 'About', href: '?page=about', active: true }]);
    const html = renderElementorToHtml([header] as never, { menu });
    expect(html).toContain('href="?page=about"');
    expect(html).not.toContain('>Services<');
  });

  it('points WordPress nav widgets at the project menu', () => {
    const out = setNavMenus([header] as never, siteMenuSlug('cmABC123xyz'));
    expect(out[0].elements![0].settings).toEqual({ menu: 'siteforge-mabc123xyz' });
  });
});
