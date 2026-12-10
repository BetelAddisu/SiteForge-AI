/**
 * Brand guideline: the brand data (one per project) and the colour maths the
 * slides use (HEX/RGB/CMYK, tints, contrast). Pure, so it is unit-tested.
 */

export type FontRef = { family: string; source: 'google' | 'upload'; key?: string; format?: string };

export interface BrandGuide {
  template: TemplateId;
  name: string;
  tagline: string;
  colors: { primary: string; secondary: string; accent: string; dark: string; light: string };
  fonts: { heading: FontRef; body: FontRef };
  texts: { mission: string; values: string[]; tone: string; contact: string };
  /** Logo shown on dark backgrounds: the uploaded logo turned white, or the original. */
  logoOnDark: 'white' | 'original';
  updatedAt?: string;
}

export const TEMPLATE_IDS = ['minimal', 'bold', 'editorial', 'corporate', 'playful', 'luxury', 'tech', 'organic', 'monochrome', 'retro'] as const;
export type TemplateId = (typeof TEMPLATE_IDS)[number];

/** How each template looks. The slides read these; colours come from the brand. */
export interface TemplateStyle {
  id: TemplateId;
  name: string;
  description: string;
  /** Slide background / text, as brand colour roles. */
  bg: 'light' | 'dark' | 'primary' | 'cream';
  coverBg: 'primary' | 'dark' | 'light' | 'split' | 'accent' | 'gradient';
  radius: number;
  headingCase: 'none' | 'upper';
  headingWeight: number;
  headingScale: number;
  /** Decorative element on slides. */
  ornament: 'none' | 'line' | 'block' | 'circle' | 'grid' | 'blob' | 'badge' | 'number';
  /** Small labels above headings. */
  label: 'none' | 'number' | 'mono' | 'caps';
  /** Suggested fonts when the user hasn't chosen any. */
  defaultFonts: { heading: string; body: string };
}

export const TEMPLATES: Record<TemplateId, TemplateStyle> = {
  minimal: { id: 'minimal', name: 'Minimal', description: 'Lots of white space, thin lines, quiet type.', bg: 'light', coverBg: 'light', radius: 0, headingCase: 'none', headingWeight: 500, headingScale: 1, ornament: 'line', label: 'caps', defaultFonts: { heading: 'Inter', body: 'Inter' } },
  bold: { id: 'bold', name: 'Bold', description: 'Big colour blocks and huge headlines.', bg: 'light', coverBg: 'primary', radius: 0, headingCase: 'upper', headingWeight: 900, headingScale: 1.35, ornament: 'block', label: 'number', defaultFonts: { heading: 'Archivo Black', body: 'Archivo' } },
  editorial: { id: 'editorial', name: 'Editorial', description: 'Magazine feel with elegant serif headings.', bg: 'cream', coverBg: 'split', radius: 0, headingCase: 'none', headingWeight: 600, headingScale: 1.2, ornament: 'line', label: 'caps', defaultFonts: { heading: 'Playfair Display', body: 'Source Serif 4' } },
  corporate: { id: 'corporate', name: 'Corporate', description: 'Structured, numbered, clear and trustworthy.', bg: 'light', coverBg: 'dark', radius: 4, headingCase: 'none', headingWeight: 700, headingScale: 1, ornament: 'number', label: 'number', defaultFonts: { heading: 'Montserrat', body: 'Open Sans' } },
  playful: { id: 'playful', name: 'Playful', description: 'Rounded shapes and bright accents.', bg: 'light', coverBg: 'accent', radius: 28, headingCase: 'none', headingWeight: 800, headingScale: 1.15, ornament: 'circle', label: 'caps', defaultFonts: { heading: 'Fredoka', body: 'Nunito' } },
  luxury: { id: 'luxury', name: 'Luxury', description: 'Dark, refined, wide spacing and fine details.', bg: 'dark', coverBg: 'dark', radius: 0, headingCase: 'upper', headingWeight: 400, headingScale: 1, ornament: 'line', label: 'caps', defaultFonts: { heading: 'Cormorant Garamond', body: 'Jost' } },
  tech: { id: 'tech', name: 'Tech', description: 'Grid lines, monospace labels, dark mode.', bg: 'dark', coverBg: 'gradient', radius: 8, headingCase: 'none', headingWeight: 700, headingScale: 1.05, ornament: 'grid', label: 'mono', defaultFonts: { heading: 'Space Grotesk', body: 'IBM Plex Sans' } },
  organic: { id: 'organic', name: 'Organic', description: 'Soft colours and natural, flowing shapes.', bg: 'cream', coverBg: 'primary', radius: 24, headingCase: 'none', headingWeight: 600, headingScale: 1.1, ornament: 'blob', label: 'caps', defaultFonts: { heading: 'Fraunces', body: 'DM Sans' } },
  monochrome: { id: 'monochrome', name: 'Monochrome', description: 'Black and white with one strong accent.', bg: 'light', coverBg: 'dark', radius: 0, headingCase: 'upper', headingWeight: 800, headingScale: 1.2, ornament: 'block', label: 'number', defaultFonts: { heading: 'Bebas Neue', body: 'Work Sans' } },
  retro: { id: 'retro', name: 'Retro', description: 'Warm tones, badges and friendly type.', bg: 'cream', coverBg: 'accent', radius: 16, headingCase: 'upper', headingWeight: 700, headingScale: 1.15, ornament: 'badge', label: 'caps', defaultFonts: { heading: 'Righteous', body: 'Karla' } },
};

const HEX = /^#[0-9a-f]{6}$/i;
export const isHex = (v: unknown): v is string => typeof v === 'string' && HEX.test(v);

export function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgbToHex(r: number, g: number, b: number): string {
  return `#${[r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')}`;
}

/** Simple (device) CMYK, rounded to whole percent: what guidelines usually list. */
export function hexToCmyk(hex: string): [number, number, number, number] {
  const [r, g, b] = hexToRgb(hex).map((v) => v / 255);
  const k = 1 - Math.max(r, g, b);
  if (k >= 1) return [0, 0, 0, 100];
  const f = (c: number) => Math.round(((1 - c - k) / (1 - k)) * 100);
  return [f(r), f(g), f(b), Math.round(k * 100)];
}

/** Mix with white: amount 0.2 = 20 % colour (a light tint). */
export function tint(hex: string, amount: number): string {
  const [r, g, b] = hexToRgb(hex);
  return rgbToHex(255 - (255 - r) * amount, 255 - (255 - g) * amount, 255 - (255 - b) * amount);
}

export function shade(hex: string, amount: number): string {
  const [r, g, b] = hexToRgb(hex);
  return rgbToHex(r * (1 - amount), g * (1 - amount), b * (1 - amount));
}

function luminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio (1–21). */
export function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m);
  return Math.round(((x + 0.05) / (y + 0.05)) * 100) / 100;
}

/** WCAG rating for normal text. */
export function rating(ratio: number): 'AAA' | 'AA' | 'AA large' | 'Fail' {
  return ratio >= 7 ? 'AAA' : ratio >= 4.5 ? 'AA' : ratio >= 3 ? 'AA large' : 'Fail';
}

/** Black or white, whichever reads better on this colour. */
export const textOn = (bg: string) => (contrast(bg, '#ffffff') >= contrast(bg, '#111111') ? '#ffffff' : '#111111');

const str = (v: unknown, max = 600) => (typeof v === 'string' ? v.slice(0, max) : '');

/** An uploaded font must live under this project's own folder (`brand-fonts/<projectId>/…`). */
function font(v: unknown, fallback: string, projectId?: string): FontRef {
  const o = v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
  const family = str(o.family, 80).replace(/[^\w\s-]/g, '').trim() || fallback;
  const m = typeof o.key === 'string' ? /^brand-fonts\/([\w-]+)\/[\w-]+\.(woff2|woff|ttf|otf)$/.exec(o.key) : null;
  if (o.source === 'upload' && m && (!projectId || m[1] === projectId)) {
    return { family, source: 'upload', key: m[0], format: str(o.format, 10) };
  }
  return { family, source: 'google' };
}

/** A complete, safe brand from whatever was stored or sent (fills gaps from the project). */
export function normalizeBrand(raw: unknown, project: { id?: string; businessName: string; brandColors?: unknown; description?: string | null; fonts?: { heading?: string; body?: string } }): BrandGuide {
  const o = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const template = (TEMPLATE_IDS as readonly string[]).includes(o.template as string) ? (o.template as TemplateId) : 'minimal';
  const pc = (project.brandColors && typeof project.brandColors === 'object' ? project.brandColors : {}) as Record<string, unknown>;
  const c = (o.colors && typeof o.colors === 'object' ? o.colors : {}) as Record<string, unknown>;
  const pick = (k: string, ...alts: unknown[]) => [c[k], ...alts].find(isHex) as string | undefined;
  const primary = pick('primary', pc.primary) ?? '#6d28d9';
  const f = (o.fonts && typeof o.fonts === 'object' ? o.fonts : {}) as Record<string, unknown>;
  const t = (o.texts && typeof o.texts === 'object' ? o.texts : {}) as Record<string, unknown>;
  const def = TEMPLATES[template].defaultFonts;
  return {
    template,
    name: str(o.name, 80) || project.businessName,
    tagline: str(o.tagline, 140),
    colors: {
      primary,
      secondary: pick('secondary', pc.secondary) ?? shade(primary, 0.45),
      accent: pick('accent', pc.accent) ?? '#f59e0b',
      dark: pick('dark', pc.text) ?? '#111827',
      light: pick('light') ?? '#f8fafc',
    },
    fonts: { heading: font(f.heading, project.fonts?.heading || def.heading, project.id), body: font(f.body, project.fonts?.body || def.body, project.id) },
    texts: {
      mission: str(t.mission) || str(project.description, 400),
      values: Array.isArray(t.values) ? t.values.map((v) => str(v, 80)).filter(Boolean).slice(0, 6) : [],
      tone: str(t.tone),
      contact: str(t.contact, 200),
    },
    logoOnDark: o.logoOnDark === 'original' ? 'original' : 'white',
  };
}

/** Google Fonts stylesheet for the brand's Google fonts (uploaded fonts are loaded separately). */
/** Ethiopic (Amharic, Tigrinya) letters: Google serves these with a unicode-range, so English-only
 *  pages never download them. Used as the fallback after every brand font. */
export const ETHIOPIC_SANS = 'Noto Sans Ethiopic';
export const ETHIOPIC_SERIF = 'Noto Serif Ethiopic';

export function googleFontsUrl(b: Pick<BrandGuide, 'fonts'>): string | null {
  const fams = [...new Set([...[b.fonts.heading, b.fonts.body].filter((x) => x.source === 'google').map((x) => x.family), ETHIOPIC_SANS, ETHIOPIC_SERIF])];
  return `https://fonts.googleapis.com/css2?${fams.map((f) => `family=${encodeURIComponent(f).replace(/%20/g, '+')}:wght@300;400;500;600;700;800;900`).join('&')}&display=swap`;
}

/** Font file check by its first bytes: WOFF2, WOFF, TrueType or OpenType. */
export function fontFormat(bytes: Uint8Array): 'woff2' | 'woff' | 'ttf' | 'otf' | null {
  const sig = String.fromCharCode(...bytes.slice(0, 4));
  if (sig === 'wOF2') return 'woff2';
  if (sig === 'wOFF') return 'woff';
  if (sig === 'OTTO') return 'otf';
  if ((bytes[0] === 0 && bytes[1] === 1 && bytes[2] === 0 && bytes[3] === 0) || sig === 'true') return 'ttf';
  return null;
}
