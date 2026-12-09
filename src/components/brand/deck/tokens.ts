import { ETHIOPIC_SANS, ETHIOPIC_SERIF, TEMPLATES, contrast, shade, textOn, tint, type BrandGuide, type TemplateStyle } from '@/lib/brand/guide';

export interface Tokens {
  style: TemplateStyle;
  bg: string;
  fg: string;
  muted: string;
  line: string;
  card: string;
  heading: string;
  body: string;
  c: BrandGuide['colors'];
  hTransform: 'none' | 'uppercase';
  hWeight: number;
  hScale: number;
  radius: number;
  /** Colour behind the white logo. */
  onDark: string;
  /** Brand colour for small text that still reads on the slide background. */
  ink: string;
}

/** Brand font first, then an Ethiopic font for Amharic letters, then the system fonts. */
export const fontStack = (family: string, serifish = false) =>
  `'${family.replace(/'/g, '')}', ${serifish ? `'${ETHIOPIC_SERIF}', '${ETHIOPIC_SANS}', Georgia, serif` : `'${ETHIOPIC_SANS}', system-ui, -apple-system, Segoe UI, sans-serif`}`;

export function tokens(b: BrandGuide): Tokens {
  const style = TEMPLATES[b.template];
  const c = b.colors;
  const bg = style.bg === 'dark' ? c.dark : style.bg === 'primary' ? c.primary : style.bg === 'cream' ? mixCream(c.primary) : '#ffffff';
  const fg = textOn(bg) === '#ffffff' ? '#ffffff' : c.dark;
  const dark = fg === '#ffffff';
  return {
    style, bg, fg, c,
    muted: dark ? 'rgba(255,255,255,0.68)' : 'rgba(17,24,39,0.62)',
    line: dark ? 'rgba(255,255,255,0.16)' : 'rgba(17,24,39,0.12)',
    card: dark ? 'rgba(255,255,255,0.06)' : style.bg === 'cream' ? 'rgba(255,255,255,0.7)' : '#f6f7f9',
    heading: fontStack(b.fonts.heading.family, /serif|playfair|garamond|fraunces|lora|merriweather|baskerville/i.test(b.fonts.heading.family)),
    body: fontStack(b.fonts.body.family),
    hTransform: style.headingCase === 'upper' ? 'uppercase' : 'none',
    hWeight: style.headingWeight,
    hScale: style.headingScale,
    radius: style.radius,
    onDark: dark ? shade(c.primary, 0.1) : c.dark,
    ink: [c.primary, c.accent, dark ? tint(c.primary, 0.6) : shade(c.primary, 0.4)].find((x) => contrast(x, bg) >= 3) ?? fg,
  };
}

/** Warm paper colour with a hint of the brand. */
function mixCream(primary: string): string {
  const t = tint(primary, 0.05);
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(t.slice(i, i + 2), 16));
  const w = [250, 246, 238];
  return `#${[r, g, b].map((v, i) => Math.round(v * 0.5 + w[i] * 0.5).toString(16).padStart(2, '0')).join('')}`;
}
