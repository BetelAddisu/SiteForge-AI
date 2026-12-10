import { describe, it, expect } from 'vitest';
import { contrast, fontFormat, googleFontsUrl, hexToCmyk, normalizeBrand, rating, textOn, tint } from './guide';
import { knockout, recolor, removeBackground, visibleBox } from './logo-variants';

describe('brand colours', () => {
  it('converts to CMYK', () => {
    expect(hexToCmyk('#000000')).toEqual([0, 0, 0, 100]);
    expect(hexToCmyk('#ff0000')).toEqual([0, 100, 100, 0]);
    expect(hexToCmyk('#6d28d9')).toEqual([50, 82, 0, 15]);
  });
  it('makes tints and checks contrast', () => {
    expect(tint('#000000', 0.2)).toBe('#cccccc');
    expect(contrast('#ffffff', '#000000')).toBe(21);
    expect(rating(contrast('#ffffff', '#777777'))).toBe('AA large');
    expect(textOn('#111827')).toBe('#ffffff');
    expect(textOn('#fde047')).toBe('#111111');
  });
});

describe('brand data', () => {
  it('fills gaps from the project and rejects bad values', () => {
    const b = normalizeBrand({ template: 'nope', colors: { primary: 'red', accent: '#123456' }, fonts: { heading: { family: 'Evil<script>', source: 'upload', key: '../../etc' } } }, { businessName: 'Addis Bloom', brandColors: { primary: '#e11d48' }, description: 'Flowers' });
    expect(b.template).toBe('minimal');
    expect(b.colors.primary).toBe('#e11d48');
    expect(b.colors.accent).toBe('#123456');
    expect(b.fonts.heading).toEqual({ family: 'Evilscript', source: 'google' });
    expect(b.texts.mission).toBe('Flowers');
    expect(b.name).toBe('Addis Bloom');
  });
  it('builds a Google Fonts link for Google fonts plus Ethiopic letters', () => {
    const b = normalizeBrand({ fonts: { heading: { family: 'Playfair Display' }, body: { family: 'Mine', source: 'upload', key: 'brand-fonts/p1/abc.woff2' } } }, { businessName: 'X' });
    const url = googleFontsUrl(b)!;
    expect(url).toContain('family=Playfair+Display:wght@300');
    expect(url).toContain('family=Noto+Sans+Ethiopic:');
    expect(url).not.toContain('Mine');
    expect(b.fonts.body.source).toBe('upload');
  });
  it("keeps an uploaded font only when it is in this project's own folder", () => {
    const raw = { fonts: { body: { family: 'Mine', source: 'upload', key: 'brand-fonts/p1/abc.woff2' } } };
    expect(normalizeBrand(raw, { id: 'p1', businessName: 'X' }).fonts.body.source).toBe('upload');
    const other = normalizeBrand(raw, { id: 'p2', businessName: 'X' }).fonts.body;
    expect(other).toEqual({ family: 'Mine', source: 'google' });
    expect(normalizeBrand({ fonts: { body: { family: 'M', source: 'upload', key: 'other/p1/abc.woff2' } } }, { id: 'p1', businessName: 'X' }).fonts.body.source).toBe('google');
  });
  it('recognises font files by their first bytes', () => {
    expect(fontFormat(new TextEncoder().encode('wOF2xxxx'))).toBe('woff2');
    expect(fontFormat(new Uint8Array([0, 1, 0, 0, 9]))).toBe('ttf');
    expect(fontFormat(new TextEncoder().encode('<html>'))).toBeNull();
  });
});

describe('logo versions', () => {
  // 4x3 image: white background, a red pixel block in the middle (with a white "hole" that must stay).
  const W = 5, H = 5;
  const px = new Uint8ClampedArray(W * H * 4).fill(255);
  const set = (x: number, y: number, r: number, g: number, b: number) => { const i = (y * W + x) * 4; px[i] = r; px[i + 1] = g; px[i + 2] = b; px[i + 3] = 255; };
  for (let y = 1; y < 4; y++) for (let x = 1; x < 4; x++) set(x, y, 200, 0, 0);
  set(2, 2, 255, 255, 255); // inner white, enclosed by red
  it('removes the plain background but keeps enclosed parts', () => {
    const { pixels, removed } = removeBackground(px, W, H);
    expect(removed).toBe(true);
    expect(pixels[3]).toBe(0); // corner transparent
    expect(pixels[(2 * W + 2) * 4 + 3]).toBe(255); // inner white kept
    expect(visibleBox(pixels, W, H)).toEqual({ x: 1, y: 1, w: 3, h: 3 });
  });
  it('recolours keeping transparency', () => {
    const out = recolor(new Uint8ClampedArray([10, 20, 30, 128, 0, 0, 0, 0]), '#ffffff');
    expect([...out]).toEqual([255, 255, 255, 128, 255, 255, 255, 0]);
  });
});

describe('one-colour logo knockout', () => {
  const px = (list: number[][]) => new Uint8ClampedArray(list.flat());
  it('opens holes in the paper colour so a one-colour logo is not a solid blob', () => {
    // brown, brown, white hole, transparent
    const out = knockout(px([[124, 45, 18, 255], [124, 45, 18, 255], [255, 255, 255, 255], [0, 0, 0, 0]]));
    expect([out[3], out[7], out[11], out[15]]).toEqual([255, 255, 0, 0]);
  });
  it('keeps a logo that is mostly white (already a white logo)', () => {
    const out = knockout(px([[255, 255, 255, 255], [250, 250, 250, 255], [124, 45, 18, 255]]));
    expect([out[3], out[7], out[11]]).toEqual([255, 255, 255]);
  });
});
