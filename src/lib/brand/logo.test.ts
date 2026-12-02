import { describe, it, expect } from 'vitest';
import { applyLogo, extractLogoColors } from './logo';

const px = (r: number, g: number, b: number, a = 255, n = 1) => Array.from({ length: n }, () => [r, g, b, a]).flat();

describe('logo colours', () => {
  it('finds the brand colours, ignoring transparent and favouring colourful pixels', () => {
    const data = [...px(255, 255, 255, 255, 500), ...px(0, 0, 0, 0, 500), ...px(220, 30, 60, 255, 200), ...px(20, 90, 200, 255, 100), ...px(30, 30, 30, 255, 50)];
    const p = extractLogoColors(data);
    expect(p.primary).toBe('#dc1e3c');
    expect(p.secondary).toBe('#145ac8');
    expect(p.text).toBe('#1e1e1e');
  });
  it('copes with a black-and-white logo', () => {
    const p = extractLogoColors([...px(255, 255, 255, 255, 100), ...px(10, 10, 10, 255, 100)]);
    expect(p.primary).toBe('#0a0a0a');
    expect(p.secondary).toMatch(/^#[0-9a-f]{6}$/);
  });
});

describe('applyLogo', () => {
  it('replaces logo widgets, addon logo settings and the first header image', () => {
    const tree = [
      { id: 'h', elType: 'container', elements: [
        { id: 'i1', elType: 'widget', widgetType: 'image', settings: { image: { url: 'https://kit/brand.png' } } },
        { id: 'n', elType: 'widget', widgetType: 'ekit-nav-menu', settings: { elementskit_nav_menu_logo: { url: 'https://kit/l.png' } } },
      ] },
      { id: 'b', elType: 'container', elements: [{ id: 'i2', elType: 'widget', widgetType: 'image', settings: { image: { url: 'https://kit/photo.jpg' } } }] },
    ];
    const { tree: out, replaced } = applyLogo(tree as never, 'data:image/png;base64,AAA', 'Rose');
    expect(replaced).toBe(2);
    const s = (id: string) => JSON.stringify(out).includes(id);
    expect(s('https://kit/photo.jpg')).toBe(true); // body image untouched
    expect(s('https://kit/brand.png')).toBe(false);
    expect(s('https://kit/l.png')).toBe(false);
  });
});

import { kitMainColors, recolorLiterals } from '../generator/kit-style';
describe('recolorLiterals', () => {
  it('swaps typed-in kit colours for the brand colours, keeps others and alpha', () => {
    const kit = { system_colors: [{ _id: 'primary', color: '#FF5500' }, { _id: 'text', color: '#333' }] };
    const tree = [{ id: 'a', elType: 'widget', settings: { title_color: '#ff5500', background_color: '#FF550080', border_color: '#123456', nested: { color: '#333333' } } }];
    const { tree: out, replaced } = recolorLiterals(tree as never, kitMainColors(kit), { primary: '#d81b60', text: '#111111' });
    expect(replaced).toBe(3);
    expect(out[0].settings).toEqual({ title_color: '#d81b60', background_color: '#d81b6080', border_color: '#123456', nested: { color: '#111111' } });
  });
});
