/**
 * Section backgrounds of a copied page, read from its stylesheets.
 *
 * Most sites set section colours in CSS by class (Elementor writes rules such
 * as `.elementor-12 .elementor-element.elementor-element-ab12cd{background-color:#0f1d2b}`),
 * not inline. This builds a small index of the plain (non-media, non-hover)
 * rules that set a background, resolves `var(--x)` colours, and finds the
 * rule that matches an element by its classes / id.
 */
import type { HTMLElement } from 'node-html-parser';

export interface Background { color?: string; image?: string }
interface Rule { classes: string[]; id?: string; tag?: string; bg: Background; order: number }

export interface CssIndex { byClass: Map<string, Rule[]>; byId: Map<string, Rule[]> }

/** Top-level rules only (skips @media, @supports, @keyframes …: desktop look). */
export function topLevelRules(css: string): { selector: string; body: string }[] {
  const s = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const out: { selector: string; body: string }[] = [];
  let depth = 0, start = 0, selStart = 0;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '{') {
      if (depth === 0) { selStart = start; start = i + 1; }
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0) {
        const selector = s.slice(selStart, start - 1).trim();
        if (!selector.startsWith('@')) out.push({ selector, body: s.slice(start, i) });
        start = i + 1;
      } else if (depth < 0) { depth = 0; start = i + 1; }
    } else if (depth === 0 && ch === ';') {
      start = i + 1; // e.g. @import / @charset lines
    }
  }
  return out;
}

const decl = (body: string, prop: string) => {
  const m = body.match(new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*([^;]+)`, 'i'));
  return m ? m[1].replace(/!important/i, '').trim() : undefined;
};

function toHex(c: string): string | undefined {
  const s = c.trim().toLowerCase();
  if (/^#[0-9a-f]{3}$/.test(s)) return '#' + [...s.slice(1)].map((x) => x + x).join('');
  if (/^#[0-9a-f]{6}$/.test(s)) return s;
  if (/^#[0-9a-f]{8}$/.test(s)) return parseInt(s.slice(7), 16) >= 128 ? s.slice(0, 7) : undefined;
  const m = s.match(/^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/);
  if (!m) return undefined;
  if (m[4] !== undefined) { const a = m[4].endsWith('%') ? parseFloat(m[4]) / 100 : Number(m[4]); if (a < 0.5) return undefined; }
  return '#' + [m[1], m[2], m[3]].map((n) => Math.min(255, Number(n)).toString(16).padStart(2, '0')).join('');
}

/** CSS custom properties (e.g. Elementor's --e-global-color-primary). Later rules win. */
export function cssVariables(rules: { body: string }[]): Map<string, string> {
  const vars = new Map<string, string>();
  for (const r of rules) for (const m of r.body.matchAll(/(--[\w-]+)\s*:\s*([^;]+)/g)) vars.set(m[1], m[2].trim());
  return vars;
}

function resolveColor(v: string | undefined, vars: Map<string, string>, depth = 0): string | undefined {
  if (!v || depth > 4) return undefined;
  const m = v.match(/^var\(\s*(--[\w-]+)\s*(?:,\s*([^)]+))?\)$/);
  if (m) return resolveColor(vars.get(m[1]) ?? m[2], vars, depth + 1);
  return toHex(v);
}

function safeImageUrl(v: string | undefined, base?: URL): string | undefined {
  const m = v?.match(/url\(\s*["']?([^"')]+)["']?\s*\)/i);
  if (!m || /^data:/i.test(m[1])) return undefined;
  try {
    const u = new URL(m[1], base);
    return /^https?:$/.test(u.protocol) && /\.(jpe?g|png|webp|avif|gif)(\?|$)/i.test(u.pathname) ? u.toString() : undefined;
  } catch { return undefined; }
}

export function buildCssIndex(cssTexts: string[], base?: URL): CssIndex {
  const rules = cssTexts.flatMap(topLevelRules);
  const vars = cssVariables(rules);
  const byClass = new Map<string, Rule[]>(), byId = new Map<string, Rule[]>();
  let order = 0;
  for (const r of rules) {
    const bgShort = decl(r.body, 'background');
    const color = resolveColor(decl(r.body, 'background-color'), vars) ?? (bgShort ? resolveColor(bgShort.split(/\s+(?![^(]*\))/)[0], vars) ?? resolveColor(bgShort, vars) : undefined);
    const image = safeImageUrl(decl(r.body, 'background-image') ?? bgShort, base);
    if (!color && !image) continue;
    for (const sel of r.selector.split(',')) {
      if (/[:[>+~*]/.test(sel)) continue; // hover, attributes, children combinators: too specific
      const last = sel.trim().split(/\s+/).pop() ?? '';
      const m = last.match(/^([a-z][\w-]*)?((?:[.#][\w-]+)+)$/i);
      if (!m) continue;
      const classes = [...m[2].matchAll(/\.([\w-]+)/g)].map((x) => x[1]);
      const id = m[2].match(/#([\w-]+)/)?.[1];
      const rule: Rule = { classes, id, tag: m[1]?.toLowerCase(), bg: { color, image }, order: order++ };
      if (id) (byId.get(id) ?? byId.set(id, []).get(id)!).push(rule);
      else if (classes.length) {
        // Index by the rarest-looking class (Elementor ids are unique per element).
        const key = classes.find((c) => /elementor-element-|\d/.test(c)) ?? classes[classes.length - 1];
        (byClass.get(key) ?? byClass.set(key, []).get(key)!).push(rule);
      }
    }
  }
  return { byClass, byId };
}

function matchOne(el: HTMLElement, idx: CssIndex): Background | undefined {
  const cls = new Set((el.getAttribute('class') ?? '').split(/\s+/).filter(Boolean));
  const id = el.getAttribute('id') ?? undefined;
  const candidates = [...(id ? idx.byId.get(id) ?? [] : []), ...[...cls].flatMap((c) => idx.byClass.get(c) ?? [])];
  let best: Rule | undefined;
  for (const r of candidates) {
    if (r.id && r.id !== id) continue;
    if (r.tag && r.tag !== el.tagName.toLowerCase()) continue;
    if (!r.classes.every((c) => cls.has(c))) continue;
    if (!best || r.order > best.order) best = r; // later rule wins, like the browser (roughly)
  }
  return best?.bg;
}

/** Background of a page block: its own, or that of a wrapper just inside it. */
export function blockBackground(el: HTMLElement, idx: CssIndex): Background | undefined {
  const own = matchOne(el, idx);
  if (own) return own;
  let level: HTMLElement[] = [el];
  for (let depth = 0; depth < 2; depth++) {
    const kids = level.flatMap((n) => n.childNodes.filter((c): c is HTMLElement => (c as HTMLElement).tagName !== undefined));
    // Only wrappers that cover the block: the block's single child (or its few direct wrappers).
    if (kids.length !== 1) return undefined;
    const bg = matchOne(kids[0], idx);
    if (bg) return bg;
    level = kids;
  }
  return undefined;
}

/** Inline `background-image: url(...)` on the block (common for hero sections). */
export function inlineImage(el: HTMLElement, base?: URL): string | undefined {
  return safeImageUrl(el.getAttribute('style') ?? undefined, base) ?? safeImageUrl(el.getAttribute('data-bg') ? `url(${el.getAttribute('data-bg')})` : undefined, base);
}

/** The real address of an <img> (lazy-loading attributes first), absolute, http(s) only. */
export function imageSrc(img: HTMLElement, base?: URL): string | undefined {
  const pick = img.getAttribute('data-src') || img.getAttribute('data-lazy-src') || img.getAttribute('data-original')
    || (img.getAttribute('src') && !/^data:/i.test(img.getAttribute('src')!) ? img.getAttribute('src') : undefined)
    || (img.getAttribute('srcset') || img.getAttribute('data-srcset') || '').split(',')[0]?.trim().split(/\s+/)[0];
  if (!pick) return undefined;
  try {
    const u = new URL(pick, base);
    return /^https?:$/.test(u.protocol) ? u.toString() : undefined;
  } catch { return undefined; }
}
