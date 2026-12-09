/**
 * Copy a website's layout (PRD: Phase 6, decided 1 Dec 2026: layout + style
 * only; text and images are replaced). Turns fetched HTML into editable
 * Elementor containers/widgets and extracts the site's main colours/fonts.
 * Pure functions: fetching happens in the API route.
 */
import { parse, type HTMLElement } from 'node-html-parser';
import type { EditorNode } from '../editor/tree';
import { newElementId } from '../editor/tree';
import { classifySection, type SectionRole } from '../library/sections';
import { blockBackground, imageSrc, inlineImage, type CssIndex } from './css-backgrounds';

/**
 * What to keep from the original page (Betel, 9 Dec: "copy the text, the images,
 * the background colours"). Text and images only for sites the user owns or
 * has a licence for; the API checks that confirmation.
 */
export interface ConvertOptions {
  /** Original image addresses instead of placeholders. */
  keepImages?: boolean;
  /** Section background colours / pictures from the site's stylesheets. */
  keepBackgrounds?: boolean;
  /** Page address, to make image links absolute. */
  base?: URL;
  css?: CssIndex;
}

export interface ImportedSection { role: SectionRole; node: EditorNode }
export interface SiteStyle {
  colors: { primary?: string; secondary?: string; text?: string; background?: string };
  fonts: { heading?: string; body?: string };
}

const PLACEHOLDER_IMG =
  'data:image/svg+xml;charset=utf-8,' +
  encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><rect width="100%" height="100%" fill="#e2e8f0"/><text x="50%" y="50%" font-family="Arial" font-size="28" fill="#94a3b8" text-anchor="middle" dominant-baseline="middle">Your image</text></svg>');

// ---- tiny Elementor builders -------------------------------------------------
type Ids = Set<string>;
const id = (ids: Ids) => newElementId(ids);
const container = (ids: Ids, settings: Record<string, unknown>, elements: EditorNode[]): EditorNode => ({ id: id(ids), elType: 'container', settings, elements, isInner: false });
const widget = (ids: Ids, widgetType: string, settings: Record<string, unknown>): EditorNode => ({ id: id(ids), elType: 'widget', widgetType, settings, elements: [] });
const headingW = (ids: Ids, title: string, tag: string) => widget(ids, 'heading', { title, header_size: tag });
const textW = (ids: Ids, text: string) => widget(ids, 'text-editor', { editor: `<p>${escapeHtml(text)}</p>` });
const buttonW = (ids: Ids, text: string) => widget(ids, 'button', { text, link: { url: '#', is_external: '', nofollow: '' } });
const imageW = (ids: Ids, url?: string, alt?: string) => widget(ids, 'image', { image: { url: url ?? PLACEHOLDER_IMG, id: '', ...(alt ? { alt } : {}) }, image_size: 'full' });

export function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

const clean = (s: string) => s.replace(/\s+/g, ' ').trim();
const SKIP = 'script,style,noscript,svg,template,iframe,form select,head';
const HIDDEN = '.skip-link,.screen-reader-text,.sr-only,.visually-hidden,.elementor-screen-only,[aria-hidden="true"]:not(:has(img)),a[href="#content"],a[href="#main"],a[href="#primary"]';

function textOf(el: HTMLElement): string {
  return clean(el.text);
}

// ---- section discovery -------------------------------------------------------
/** Top-level visual blocks of the page (header, sections…, footer). */
export function findBlocks(root: HTMLElement): HTMLElement[] {
  root.querySelectorAll(SKIP).forEach((n) => n.remove());
  // Text only screen readers see ("Skip to content" links, hidden labels) is not part of the design.
  root.querySelectorAll(HIDDEN).forEach((n) => n.remove());
  const body = root.querySelector('body') ?? root;
  let container: HTMLElement = body.querySelector('main') ? body : body;
  // Descend through single-child wrapper divs.
  for (let i = 0; i < 6; i++) {
    const kids = container.childNodes.filter((n): n is HTMLElement => (n as HTMLElement).tagName !== undefined && textOf(n as HTMLElement).length > 0);
    if (kids.length === 1 && ['DIV', 'MAIN'].includes(kids[0].tagName)) container = kids[0];
    else break;
  }
  const blocks: HTMLElement[] = [];
  const consider = (el: HTMLElement) => {
    if (el.tagName === 'MAIN') {
      el.childNodes.forEach((c) => { if ((c as HTMLElement).tagName) consider(c as HTMLElement); });
      return;
    }
    const t = textOf(el);
    const hasImg = el.querySelector('img') !== null;
    if (t.length < 15 && !hasImg && !el.querySelector('form')) return; // forms have little text but matter
    blocks.push(el);
  };
  container.childNodes.forEach((c) => { if ((c as HTMLElement).tagName) consider(c as HTMLElement); });
  return blocks.slice(0, 20);
}

/** The element whose children look like a repeated set of cards (≥3 similar children). */
export function findCards(el: HTMLElement): HTMLElement[] {
  let best: HTMLElement[] = [];
  const visit = (node: HTMLElement, depth: number) => {
    if (depth > 6) return;
    const kids = node.childNodes.filter((n): n is HTMLElement => (n as HTMLElement).tagName !== undefined);
    if (kids.length >= 3) {
      const tag = kids[0].tagName;
      const similar = kids.filter((k) => k.tagName === tag && (k.querySelector('h2,h3,h4,h5,strong,p,img') !== null) && textOf(k).length > 3);
      if (similar.length >= 3 && similar.length >= kids.length * 0.6 && similar.length > best.length) best = similar;
    }
    kids.forEach((k) => visit(k, depth + 1));
  };
  visit(el, 0);
  return best.slice(0, 8);
}

function firstText(el: HTMLElement, selector: string, exclude: Set<HTMLElement>): string | null {
  for (const n of el.querySelectorAll(selector)) {
    if ([...exclude].some((x) => x === n || isInside(n, x))) continue;
    const t = textOf(n);
    if (t) return t;
  }
  return null;
}
function isInside(n: HTMLElement, ancestor: HTMLElement): boolean {
  for (let p = n.parentNode as HTMLElement | null; p; p = p.parentNode as HTMLElement | null) if (p === ancestor) return true;
  return false;
}

function inlineBackground(el: HTMLElement): string | undefined {
  const style = el.getAttribute('style') ?? '';
  const m = style.match(/background(?:-color)?\s*:\s*(#[0-9a-f]{3,8}|rgba?\([^)]+\))/i);
  // Only a colour we can read becomes a setting (anything else could carry markup into the page).
  return m ? toHex(m[1]) ?? undefined : undefined;
}

/** Convert one HTML block into an Elementor section. */
export function convertBlock(el: HTMLElement, index: number, total: number, ids: Ids, headerFirst = false, opts: ConvertOptions = {}): ImportedSection {
  const tag = el.tagName;
  const isHeader = tag === 'HEADER' || (index === 0 && el.querySelector('nav') !== null);
  const isFooter = tag === 'FOOTER' || (index === total - 1 && /©|copyright|all rights/i.test(textOf(el)));
  const cards = isHeader ? [] : findCards(el);
  // Dark sections are often marked by class names only (no inline colour we can read).
  const fromCss = opts.keepBackgrounds && opts.css ? blockBackground(el, opts.css) : undefined;
  const bgImage = opts.keepBackgrounds ? inlineImage(el, opts.base) ?? fromCss?.image : undefined;
  const bg = inlineBackground(el) ?? fromCss?.color ?? (/(^|[\s_-])(dark|bg-dark|black|inverse|bg-black|bg-primary|section-dark)([\s_-]|$)/i.test(el.getAttribute('class') ?? '') ? '#111827' : undefined);
  const sectionSettings: Record<string, unknown> = {
    content_width: 'boxed',
    flex_direction: 'column',
    padding: { unit: 'px', top: isHeader ? '20' : '80', right: '20', bottom: isHeader ? '20' : '80', left: '20', isLinked: false },
    ...(bg || bgImage ? { background_background: 'classic' } : {}),
    ...(bg ? { background_color: bg } : {}),
    ...(bgImage ? { background_image: { url: bgImage, id: '' }, background_position: 'center center', background_size: 'cover', background_repeat: 'no-repeat' } : {}),
  };
  const img = (scope: HTMLElement, skip?: Set<HTMLElement>) => {
    if (!opts.keepImages) return imageW(ids);
    const found = scope.querySelectorAll('img').find((i) => !skip || ![...skip].some((x) => isInside(i, x)));
    const url = found ? imageSrc(found, opts.base) : undefined;
    return imageW(ids, url, found?.getAttribute('alt')?.slice(0, 120) || undefined);
  };

  if (isHeader) {
    const brand = firstText(el, '.logo,.brand,[class*=logo],h1,strong,a', new Set()) ?? 'Logo';
    const items = el.querySelectorAll('nav a').map(textOf).filter(Boolean).slice(0, 6);
    const nav = widget(ids, 'nav-menu', { menu_items: items });
    const row = container(ids, { content_width: 'full', flex_direction: 'row', flex_justify_content: 'space-between', flex_align_items: 'center' }, [headingW(ids, brand.slice(0, 40), 'h3'), nav]);
    return { role: 'header', node: container(ids, sectionSettings, [row]) };
  }

  const exclude = new Set<HTMLElement>(cards);
  const heading = firstText(el, 'h1,h2', exclude) ?? firstText(el, 'h3', exclude);
  const sub = firstText(el, 'h3,h4,.subtitle,[class*=eyebrow]', exclude);
  const paras = el.querySelectorAll('p').filter((p) => ![...exclude].some((x) => isInside(p, x))).map(textOf).filter((t) => t.length > 20).slice(0, 2);
  const buttons = el.querySelectorAll('a,button').filter((a) => /btn|button|cta/i.test(a.getAttribute('class') ?? '') || a.tagName === 'BUTTON').filter((a) => ![...exclude].some((x) => isInside(a, x))).map(textOf).filter((t) => t && t.length < 40).slice(0, 2);
  const hasImage = el.querySelectorAll('img').some((img) => ![...exclude].some((x) => isInside(img, x)));

  const textCol: EditorNode[] = [];
  if (sub && sub !== heading) textCol.push(headingW(ids, sub.slice(0, 80), 'h5'));
  if (heading) textCol.push(headingW(ids, heading.slice(0, 140), index === 0 || (index === 1 && total > 2) ? 'h1' : 'h2'));
  for (const p of paras) textCol.push(textW(ids, p.slice(0, 400)));
  if (buttons.length) textCol.push(container(ids, { content_width: 'full', flex_direction: 'row', flex_gap: { unit: 'px', size: 12, column: '12', row: '12' } }, buttons.map((b) => buttonW(ids, b))));

  const children: EditorNode[] = [];
  if (hasImage && !cards.length && textCol.length) {
    // Keep the original's side: image first in the page → image on the left.
    const html = el.toString();
    const imgAt = html.search(/<img[\s>]/i);
    const headAt = html.search(/<h[1-3][\s>]/i);
    const imageLeft = imgAt >= 0 && headAt >= 0 && imgAt < headAt;
    const textBox = container(ids, { content_width: 'full', width: { unit: '%', size: 50 }, width_mobile: { unit: '%', size: 100 } }, textCol);
    const imageBox = container(ids, { content_width: 'full', width: { unit: '%', size: 50 }, width_mobile: { unit: '%', size: 100 } }, [img(el, exclude)]);
    children.push(container(ids, { content_width: 'full', flex_direction: 'row', flex_align_items: 'center', flex_gap: { unit: 'px', size: 40, column: '40', row: '40' } }, imageLeft ? [imageBox, textBox] : [textBox, imageBox]));
  } else {
    children.push(...textCol);
    if (hasImage && !cards.length) children.push(img(el, exclude));
  }

  if (cards.length) {
    const perRow = Math.min(cards.length, cards.length === 4 ? 4 : 3);
    const cardNodes = cards.map((c) => {
      const items: EditorNode[] = [];
      if (c.querySelector('img')) items.push(img(c));
      const t = firstText(c, 'h2,h3,h4,h5,strong,b', new Set()) ?? textOf(c).slice(0, 40);
      items.push(headingW(ids, t.slice(0, 80), 'h4'));
      const p = c.querySelectorAll('p').map(textOf).find((x) => x.length > 10 && x !== t);
      if (p) items.push(textW(ids, p.slice(0, 240)));
      return container(ids, { content_width: 'full', width: { unit: '%', size: Math.floor(100 / perRow) - 2 }, width_mobile: { unit: '%', size: 100 }, padding: { unit: 'px', top: '24', right: '24', bottom: '24', left: '24', isLinked: true } }, items);
    });
    children.push(container(ids, { content_width: 'full', flex_direction: 'row', flex_wrap: 'wrap', flex_gap: { unit: 'px', size: 24, column: '24', row: '24' } }, cardNodes));
  }

  if (el.querySelector('form') && el.querySelectorAll('input, textarea').length >= 2) {
    children.push(widget(ids, 'shortcode', { shortcode: '[siteforge_form type="contact"]' }));
  }
  if (!children.length) children.push(textW(ids, textOf(el).slice(0, 300)));
  const node = container(ids, sectionSettings, children);
  // The first block after the header is the page's hero.
  const firstContent = index === 0 || (index === 1 && headerFirst);
  const role: SectionRole = isFooter ? 'footer' : firstContent ? 'hero' : classifySection(node, { index, total, pageKind: 'home' }).role;
  return { role, node };
}

export function htmlToSections(html: string, opts: ConvertOptions = {}): ImportedSection[] {
  const root = parse(html, { blockTextElements: { script: false, style: false, noscript: false, pre: true } });
  const blocks = findBlocks(root);
  const ids: Ids = new Set();
  const out: ImportedSection[] = [];
  blocks.forEach((b, i) => out.push(convertBlock(b, i, blocks.length, ids, out[0]?.role === 'header', opts)));
  return out;
}

// ---- style extraction --------------------------------------------------------
const COLOR_RE = /#(?:[0-9a-f]{3}){1,2}\b|rgba?\(\s*\d+\s*,\s*\d+\s*,\s*\d+(?:\s*,\s*[\d.]+)?\s*\)/gi;

export function toHex(c: string): string | null {
  const s = c.trim().toLowerCase();
  if (s.startsWith('#')) {
    if (s.length === 4) return '#' + [...s.slice(1)].map((x) => x + x).join('');
    return s.length === 7 ? s : null;
  }
  const m = s.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?/);
  if (!m) return null;
  if (m[4] !== undefined && Number(m[4]) < 0.5) return null;
  return '#' + [m[1], m[2], m[3]].map((n) => Math.min(255, Number(n)).toString(16).padStart(2, '0')).join('');
}

function saturation(hex: string): { s: number; l: number } {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const s = max === min ? 0 : l > 0.5 ? (max - min) / (2 - max - min) : (max - min) / (max + min);
  return { s, l };
}

export function extractStyle(html: string, cssTexts: string[]): SiteStyle {
  const css = cssTexts.join('\n') + '\n' + [...html.matchAll(/style="([^"]*)"/gi)].map((m) => m[1]).join(';');
  const counts = new Map<string, number>();
  const accentCounts = new Map<string, number>();
  const textCounts = new Map<string, number>();
  for (const rule of css.split('}')) {
    const [selector = '', body = ''] = rule.split('{');
    const isAccentSel = /\b(a|button)\b|btn|button|cta|primary|accent/i.test(selector);
    for (const decl of body.split(';')) {
      const [prop, val] = decl.split(':').map((x) => x?.trim().toLowerCase());
      if (!prop || !val) continue;
      if (!/^(color|background|background-color|border-color|fill)$/.test(prop)) continue;
      for (const raw of val.match(COLOR_RE) ?? []) {
        const hex = toHex(raw);
        if (!hex) continue;
        counts.set(hex, (counts.get(hex) ?? 0) + 1);
        if (isAccentSel && prop !== 'color') accentCounts.set(hex, (accentCounts.get(hex) ?? 0) + 2);
        if (prop === 'color') textCounts.set(hex, (textCounts.get(hex) ?? 0) + 1);
      }
    }
  }
  const ranked = (m: Map<string, number>, ok: (h: string) => boolean) => [...m].filter(([h]) => ok(h)).sort((a, b) => b[1] - a[1]).map(([h]) => h);
  const colourful = (h: string) => { const { s, l } = saturation(h); return s > 0.35 && l > 0.15 && l < 0.85; };
  const dark = (h: string) => saturation(h).l < 0.35;
  const accents = [...new Set([...ranked(accentCounts, colourful), ...ranked(counts, colourful)])];

  const fontRule = (sel: RegExp) => {
    for (const rule of css.split('}')) {
      const [selector = '', body = ''] = rule.split('{');
      if (!sel.test(selector)) continue;
      const m = body.match(/font-family\s*:\s*([^;]+)/i);
      if (m) return m[1].split(',')[0].replace(/["']/g, '').trim();
    }
    return undefined;
  };
  const googleFamilies = [...html.matchAll(/fonts\.googleapis\.com\/css2?\?([^"'\s>]+)/gi)].flatMap((m) => [...m[1].matchAll(/family=([^:&]+)/g)].map((f) => decodeURIComponent(f[1].replace(/\+/g, ' '))));
  const body = fontRule(/(^|,|\s)(body|html)(\s*,|\s*$)/) ?? googleFamilies[googleFamilies.length - 1];
  const heading = fontRule(/(^|,|\s)h1\b/) ?? googleFamilies[0] ?? body;
  const generic = /^(inherit|initial|sans-serif|serif|system-ui|-apple-system|var\()/i;
  const plainName = /^[\p{L}\p{N} \-]{1,60}$/u; // never let CSS/markup through as a "font name"

  return {
    colors: {
      primary: accents[0],
      secondary: accents[1],
      text: ranked(textCounts, dark)[0],
    },
    fonts: {
      heading: heading && !generic.test(heading) && plainName.test(heading) ? heading : undefined,
      body: body && !generic.test(body) && plainName.test(body) ? body : undefined,
    },
  };
}

/** Kit settings (Elementor globals) built from the copied site's style. */
export function styleToKitSettings(style: SiteStyle): Record<string, unknown> {
  const colors = [
    style.colors.primary && { _id: 'primary', title: 'Primary', color: style.colors.primary },
    style.colors.secondary && { _id: 'secondary', title: 'Secondary', color: style.colors.secondary },
    style.colors.text && { _id: 'text', title: 'Text', color: style.colors.text },
    style.colors.primary && { _id: 'accent', title: 'Accent', color: style.colors.primary },
  ].filter(Boolean);
  const typo = [
    style.fonts.heading && { _id: 'primary', title: 'Primary', typography_typography: 'custom', typography_font_family: style.fonts.heading, typography_font_weight: '700' },
    style.fonts.body && { _id: 'text', title: 'Text', typography_typography: 'custom', typography_font_family: style.fonts.body, typography_font_weight: '400' },
  ].filter(Boolean);
  return {
    system_colors: colors,
    system_typography: typo,
    ...(style.colors.primary ? { button_background_color: style.colors.primary, link_normal_color: style.colors.primary } : {}),
    ...(style.colors.text ? { body_color: style.colors.text } : {}),
    ...(style.fonts.body ? { body_typography_typography: 'custom', body_typography_font_family: style.fonts.body } : {}),
  };
}
