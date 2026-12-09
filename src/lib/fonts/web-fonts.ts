/**
 * Fonts for the website (preview + WordPress): Amharic letters and uploaded brand fonts.
 *
 * Amharic (and Tigrinya) are written in Ethiopic letters that most Latin fonts (Poppins, Inter…)
 * don't have. Instead of changing every font stack, we add an extra @font-face for each font
 * family the page uses, under the SAME family name, limited to the Ethiopic letters
 * (unicode-range) and pointing at Noto Sans Ethiopic. The browser then takes English letters
 * from the brand font and Amharic letters from Noto — and only downloads Noto when the page
 * really contains Amharic.
 *
 * Uploaded brand fonts (not on Google Fonts) get normal @font-face rules and must never be put
 * in a Google Fonts link (Google answers 400 for unknown families and then NO font loads).
 */

/** Languages the AI can write the website texts in (stored in businessInfo.contentPreferences.language). */
export const SITE_LANGUAGES = ['English', 'Amharic', 'Afaan Oromo', 'Tigrinya', 'French', 'Arabic'];

/** Ethiopic, Ethiopic Supplement, Ethiopic Extended, Ethiopic Extended-A, Ethiopic Extended-B. */
export const ETHIOPIC_RANGE = 'U+1200-139F, U+2D80-2DDF, U+AB00-AB2F, U+1E7E0-1E7FF';
export const ETHIOPIC_FAMILY = 'Noto Sans Ethiopic';
/** Bundled copy (SIL Open Font License, see public/fonts/noto-sans-ethiopic-OFL.txt). Variable weight 100–900. */
export const ETHIOPIC_FILE = '/fonts/noto-sans-ethiopic.woff2';

const ETHIOPIC_RE = /[\u1200-\u139F\u2D80-\u2DDF\uAB00-\uAB2F]/;
export const hasEthiopic = (text: string): boolean => ETHIOPIC_RE.test(text);

const GENERIC = new Set(['serif', 'sans-serif', 'monospace', 'cursive', 'fantasy', 'system-ui', 'ui-sans-serif', 'ui-serif', 'ui-monospace', 'emoji', 'math', 'fangsong', 'inherit', 'initial', 'unset', 'revert', '-apple-system', 'blinkmacsystemfont']);

/** A family name safe to put inside quotes in CSS. */
export const cleanFamily = (f: string): string => f.replace(/["'\\<>;{}]/g, '').trim().slice(0, 80);

/** Font family names used in a stylesheet (every name in every font-family list, no generic ones). */
export function fontFamiliesInCss(css: string): string[] {
  const out = new Set<string>();
  for (const m of css.matchAll(/font-family\s*:\s*([^;}]+)/gi)) {
    for (const part of m[1].split(',')) {
      const name = cleanFamily(part.replace(/!important/i, ''));
      if (name && !name.startsWith('var(') && !name.startsWith('$') && !GENERIC.has(name.toLowerCase())) out.add(name);
    }
  }
  return [...out];
}

/** Font family names in Elementor settings (any key ending in font_family, e.g. typography_font_family). */
export function fontFamiliesInElementor(value: unknown, out = new Set<string>()): Set<string> {
  if (Array.isArray(value)) value.forEach((v) => fontFamiliesInElementor(v, out));
  else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      if (typeof v === 'string' && /font_family$/.test(k) && v.trim()) out.add(cleanFamily(v));
      else if (v && typeof v === 'object') fontFamiliesInElementor(v, out);
    }
  }
  return out;
}

/** Amharic letters for every listed family (plus Noto itself), from one font file. */
export function ethiopicFaces(families: Iterable<string>, src: string): string {
  const names = new Set([ETHIOPIC_FAMILY, ...[...families].map(cleanFamily).filter(Boolean)]);
  const url = src.replace(/["\\<>]/g, '');
  return [...names].map((f) => `@font-face{font-family:"${f}";src:url("${url}") format("woff2");font-weight:100 900;font-style:normal;font-display:swap;unicode-range:${ETHIOPIC_RANGE};}`).join('\n');
}

/**
 * The same as ethiopicFaces for a preview frame, with the font included once: a small script turns
 * one base64 copy into a FontFace per family (FontFace accepts the bytes and a unicode-range).
 */
export function ethiopicFontScript(families: Iterable<string>, dataUrl: string): string {
  const b64 = dataUrl.slice(dataUrl.indexOf(',') + 1).replace(/[^A-Za-z0-9+/=]/g, '');
  const names = JSON.stringify([...new Set([ETHIOPIC_FAMILY, ...[...families].map(cleanFamily).filter(Boolean)])]).replace(/</g, '\\u003c');
  return `<script id="sf-ethiopic">(function(){try{var s=atob("${b64}"),a=new Uint8Array(s.length);for(var i=0;i<s.length;i++)a[i]=s.charCodeAt(i);${names}.forEach(function(f){try{var ff=new FontFace(f,a.buffer.slice(0),{unicodeRange:"${ETHIOPIC_RANGE}",weight:"100 900",display:"swap"});document.fonts.add(ff);ff.load();}catch(e){}});}catch(e){}})();</script>`;
}

export interface FontFace { family: string; src: string; format?: string }

const FORMAT: Record<string, string> = { woff2: 'woff2', woff: 'woff', ttf: 'truetype', otf: 'opentype' };

/** @font-face rules for uploaded brand fonts (one file per family, used for all weights). */
export function uploadedFaces(faces: FontFace[]): string {
  return faces
    .filter((f) => cleanFamily(f.family) && f.src)
    .map((f) => {
      const fmt = FORMAT[f.format ?? ''] ? ` format("${FORMAT[f.format!]}")` : '';
      return `@font-face{font-family:"${cleanFamily(f.family)}";src:url("${f.src.replace(/["\\<>]/g, '')}")${fmt};font-weight:100 900;font-style:normal;font-display:swap;}`;
    })
    .join('\n');
}

/** Google Fonts stylesheet link for these families, leaving out uploaded ones. */
export function googleFontsHref(families: Iterable<string>, exclude: Iterable<string> = [], weights = '400;500;600;700'): string {
  const skip = new Set([...exclude].map((f) => cleanFamily(f).toLowerCase()));
  const list = [...new Set([...families].map((f) => f.trim()))].filter((f) => /^[A-Za-z0-9 ]+$/.test(f) && !skip.has(f.toLowerCase()) && !GENERIC.has(f.toLowerCase()));
  if (!list.length) return '';
  return `https://fonts.googleapis.com/css2?${list.map((f) => `family=${encodeURIComponent(f).replace(/%20/g, '+')}:wght@${weights}`).join('&')}&display=swap`;
}
