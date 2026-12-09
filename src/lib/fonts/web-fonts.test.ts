import { describe, it, expect } from 'vitest';
import { ethiopicFaces, fontFamiliesInCss, fontFamiliesInElementor, googleFontsHref, hasEthiopic, uploadedFaces } from './web-fonts';
import { renderElementorToHtml, type ElementorNode } from '../preview/render';

describe('web fonts', () => {
  it('finds Amharic letters', () => {
    expect(hasEthiopic('እንኳን ደህና መጡ')).toBe(true);
    expect(hasEthiopic('Welcome — café')).toBe(false);
  });
  it('lists font families in CSS and Elementor settings', () => {
    expect(fontFamiliesInCss('h1{font-family:"Playfair Display", Georgia, serif} p{font-family: Inter, var(--x), sans-serif !important}').sort()).toEqual(['Georgia', 'Inter', 'Playfair Display']);
    const fams = fontFamiliesInElementor({ settings: { typography_font_family: 'Poppins', nested: [{ title_typography_font_family: 'Lora' }] } });
    expect([...fams].sort()).toEqual(['Lora', 'Poppins']);
  });
  it('adds Amharic letters to every family with a unicode-range', () => {
    const css = ethiopicFaces(['Poppins'], '/fonts/noto.woff2');
    expect(css).toContain('font-family:"Poppins"');
    expect(css).toContain('font-family:"Noto Sans Ethiopic"');
    expect(css).toContain('unicode-range:U+1200-139F');
  });
  it('never sends uploaded fonts to Google Fonts', () => {
    const href = googleFontsHref(['Poppins', 'My Brand Font', 'sans-serif', 'Bad;Font'], ['my brand font']);
    expect(href).toBe('https://fonts.googleapis.com/css2?family=Poppins:wght@400;500;600;700&display=swap');
    expect(googleFontsHref(['My Brand Font'], ['My Brand Font'])).toBe('');
  });
  it('writes safe @font-face rules for uploaded fonts', () => {
    const css = uploadedFaces([{ family: 'Mine"};body{x', src: 'data:font/woff2;base64,AAAA', format: 'woff2' }]);
    expect(css).toContain('format("woff2")');
    expect(css).not.toContain('"};');
  });
});

describe('preview with fonts', () => {
  const page = (text: string): ElementorNode[] => [{ id: 'c1', elType: 'container', settings: {}, elements: [{ id: 'h1', elType: 'widget', widgetType: 'heading', settings: { title: text, typography_typography: 'custom', typography_font_family: 'Playfair Display' }, elements: [] }] } as unknown as ElementorNode];
  it('loads the Amharic font only for pages with Amharic', () => {
    let reads = 0;
    const fonts = { ethiopicSrc: () => { reads++; return 'data:font/woff2;base64,ETH'; } };
    const en = renderElementorToHtml(page('Fresh coffee'), { fonts });
    expect(en).not.toContain('sf-ethiopic');
    expect(reads).toBe(0);
    const am = renderElementorToHtml(page('ትኩስ ቡና'), { fonts });
    // One copy of the font, turned into a face per family by a small script.
    expect(am).toContain('id="sf-ethiopic"');
    expect(am.match(/atob\("ETH"\)/g)?.length).toBe(1);
    expect(am).toMatch(/\["Noto Sans Ethiopic",[^\]]*"Playfair Display"/);
    // A real address (not a data URL) is used in @font-face rules instead.
    const css = renderElementorToHtml(page('ትኩስ ቡና'), { fonts: { ethiopicSrc: '/fonts/eth.woff2' } });
    expect(css).toMatch(/font-family:"Playfair Display";src:url\("\/fonts\/eth.woff2"\)/);
  });
  it('loads widget fonts with spaces from Google and uploaded fonts from their files', () => {
    const html = renderElementorToHtml(page('Hello'), { fonts: { faces: [{ family: 'Playfair Display', src: 'data:font/woff2;base64,UP', format: 'woff2' }] } });
    expect(html).toContain('font-family:"Playfair Display";src:url("data:font/woff2;base64,UP")');
    expect(html).not.toContain('family=Playfair');
    expect(renderElementorToHtml(page('Hello'))).toContain('family=Playfair+Display');
  });
});
