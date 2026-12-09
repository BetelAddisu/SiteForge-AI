import { describe, it, expect } from 'vitest';
import { fontFaces, preferWoff2 } from './inline-assets';

describe('exact copy fonts', () => {
  it('keeps only woff2 when a font offers it', () => {
    expect(preferWoff2('@font-face{font-family:a;src:url(a.eot?#iefix) format("embedded-opentype"),url(a.woff2) format("woff2"),url(a.woff) format("woff")}'))
      .toBe('@font-face{font-family:a;src:url(a.woff2) format("woff2")}');
    expect(preferWoff2('@font-face{src:url(a.woff)}')).toBe('@font-face{src:url(a.woff)}');
  });
  it('extracts @font-face rules with absolute URLs', () => {
    const r = fontFaces('body{color:red}@font-face{font-family:icons;src:url("../fonts/i.woff2") format("woff2")}', new URL('https://site.example/wp/css/style.css'));
    expect(r).toEqual(['@font-face{font-family:icons;src:url("https://site.example/wp/fonts/i.woff2") format("woff2")}']);
  });
});
