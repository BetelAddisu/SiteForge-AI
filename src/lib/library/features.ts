/**
 * Extra labels for a section, read from its Elementor data (no AI):
 * layout (columns, image side, cards), background tone, what it contains
 * (form, slider, video, buttons) and which plugins its widgets need.
 * Used to match sections to a website's structure and to warn about plugins.
 */
import type { EditorNode } from '../editor/tree';

export type Tone = 'dark' | 'light' | 'image' | 'unknown';

export interface SectionFeatures {
  tone: Tone;
  /** Columns side by side in the main row (1 = stacked). */
  columns: number;
  imageSide: 'left' | 'right' | 'none';
  /** Repeated similar items (service cards, team members…); 0 if none. */
  cards: number;
  hasImage: boolean;
  hasForm: boolean;
  hasSlider: boolean;
  hasVideo: boolean;
  hasButton: boolean;
  /** Plugins the widgets need besides free Elementor. */
  plugins: string[];
}

/** Widget name → plugin. Free Elementor widgets need nothing. */
const PLUGIN_RULES: [RegExp, string][] = [
  [/^(ekit|elementskit)/, 'ElementsKit Lite'],
  [/^(mf-|metform)/, 'MetForm'],
  [/^jkit/, 'Jeg Elementor Kit'],
  [/^(hfe|uael|uae-)/, 'Ultimate Addons / Header Footer Elementor'],
  [/^premium-/, 'Premium Addons for Elementor'],
  [/^eael-/, 'Essential Addons for Elementor'],
  [/^tp-/, 'The Plus Addons for Elementor'],
  [/^(rkit|rtm|rometheme)/, 'RomethemeKit'],
  [/^qi_|^qi-/, 'Qi Addons'],
  [/^pp-/, 'PowerPack for Elementor'],
  [/^(ha-|happy)/, 'Happy Addons'],
  [/^bdt-|^prime-slider/, 'Element Pack / Prime Slider'],
  [/^wpforms/, 'WPForms'],
  [/^(contact-form-7|cf7)/, 'Contact Form 7'],
  [/^(woocommerce-|wc-)/, 'WooCommerce + Elementor Pro'],
  [/^(tf-|themesflat)/, 'Themesflat Addons'],
  [/^gum/, 'Gum Elementor Addon'],
  [/^(skb|skyboot)/, 'Skyboot Icons'],
];
const PRO_WIDGETS = new Set(['form', 'slides', 'posts', 'portfolio', 'gallery', 'flip-box', 'call-to-action', 'price-table', 'price-list', 'countdown', 'share-buttons', 'animated-headline', 'blockquote', 'media-carousel', 'testimonial-carousel', 'reviews', 'table-of-contents', 'nav-menu', 'hotspot', 'loop-grid', 'loop-carousel', 'login', 'sitemap', 'mega-menu', 'off-canvas', 'paypal-button', 'stripe-button', 'progress-tracker', 'code-highlight', 'lottie']);

export function pluginFor(widgetType: string): string | null {
  if (PRO_WIDGETS.has(widgetType) || widgetType.startsWith('theme-')) return 'Elementor Pro';
  for (const [re, name] of PLUGIN_RULES) if (re.test(widgetType)) return name;
  return null;
}

function luminance(hex: string): number | null {
  const m = hex.trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})/i);
  if (!m) return null;
  const h = m[1].length === 3 ? m[1].split('').map((c) => c + c).join('') : m[1];
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** The kit's colour palette (id → hex), to resolve background colours set as kit references. */
export function kitColorMap(globalSettings: Record<string, unknown> | null | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const key of ['system_colors', 'custom_colors']) {
    const list = (globalSettings?.[key] ?? []) as { _id?: string; color?: string }[];
    if (Array.isArray(list)) for (const c of list) if (c?._id && typeof c.color === 'string') out[c._id] = c.color;
  }
  return out;
}

function toneOf(s: Record<string, unknown>, colors: Record<string, string> = {}): Tone {
  const g = (s.__globals__ ?? {}) as Record<string, string>;
  const ref = (k: string) => { const m = typeof g[k] === 'string' ? g[k].match(/id=([\w-]+)/) : null; return m ? colors[m[1]] : undefined; };
  s = { ...s, ...(ref('background_color') ? { background_color: ref('background_color') } : {}), ...(ref('background_overlay_color') ? { background_overlay_color: ref('background_overlay_color') } : {}) };
  const bgType = String(s.background_background ?? '');
  const img = (s.background_image as { url?: string } | undefined)?.url;
  const overlay = typeof s.background_overlay_color === 'string' ? luminance(s.background_overlay_color) : null;
  if (overlay !== null && overlay < 0.35) return 'dark';
  if (img && (bgType === 'classic' || !bgType)) return 'image';
  const color = typeof s.background_color === 'string' ? luminance(s.background_color) : null;
  if (color !== null) return color < 0.4 ? 'dark' : 'light';
  if (bgType === 'gradient') {
    const a = typeof s.background_color_b === 'string' ? luminance(s.background_color_b) : null;
    if (a !== null) return a < 0.4 ? 'dark' : 'light';
  }
  // No background of its own (and no kit reference we can read) → the page's (usually white) background.
  return g.background_color ? 'unknown' : 'light';
}

const isStructure = (n: EditorNode) => n.elType === 'container' || n.elType === 'section' || n.elType === 'column';
const has = (n: EditorNode, test: (w: string) => boolean): boolean =>
  (n.elType === 'widget' && test(n.widgetType || '')) || (n.elements ?? []).some((c) => has(c, test));
const isImage = (w: string) => /^(image|image-box)$|image$/.test(w) && !/carousel|gallery/.test(w);
const isText = (w: string) => /heading|text-editor|title|text/.test(w);

/** The main row: the first level (going down through single wrappers) that has several structural children. */
function mainRow(node: EditorNode): EditorNode[] {
  let cur = node;
  for (let depth = 0; depth < 4; depth++) {
    const kids = (cur.elements ?? []).filter(isStructure);
    const s = (cur.settings ?? {}) as Record<string, unknown>;
    const row = cur.elType === 'section' || s.flex_direction === 'row' || s.container_type === 'grid';
    if (kids.length >= 2 && (row || kids.every((k) => k.elType === 'column'))) return kids;
    if (kids.length === 1) { cur = kids[0]; continue; }
    break;
  }
  return [];
}

export function sectionFeatures(node: EditorNode, kitColors: Record<string, string> = {}): SectionFeatures {
  const s = (node.settings ?? {}) as Record<string, unknown>;
  const row = mainRow(node);
  let imageSide: SectionFeatures['imageSide'] = 'none';
  if (row.length === 2) {
    const [a, b] = row;
    const aImg = has(a, isImage) && !has(a, (w) => w === 'heading');
    const bImg = has(b, isImage) && !has(b, (w) => w === 'heading');
    if (aImg && has(b, isText)) imageSide = 'left';
    else if (bImg && has(a, isText)) imageSide = 'right';
  }
  // Cards: 3+ siblings that each hold a heading (or an icon/image box).
  let cards = 0;
  const findCards = (n: EditorNode) => {
    const kids = (n.elements ?? []).filter(isStructure);
    if (kids.length >= 3 && kids.filter((k) => has(k, (w) => /heading|icon-box|image-box|title/.test(w))).length >= 3) cards = Math.max(cards, kids.length);
    const boxes = (n.elements ?? []).filter((k) => k.elType === 'widget' && /icon-box|image-box|service|feature|team|testimonial|price/.test(k.widgetType || ''));
    if (boxes.length >= 3) cards = Math.max(cards, boxes.length);
    (n.elements ?? []).forEach(findCards);
  };
  findCards(node);

  const plugins = new Set<string>();
  const walk = (n: EditorNode) => { if (n.elType === 'widget' && n.widgetType) { const p = pluginFor(n.widgetType); if (p) plugins.add(p); } (n.elements ?? []).forEach(walk); };
  walk(node);

  return {
    tone: toneOf(s, kitColors),
    columns: Math.max(1, row.length),
    imageSide,
    cards,
    hasImage: has(node, (w) => /image|gallery|carousel/.test(w)),
    hasForm: has(node, (w) => /form|mf-|wpforms|contact-form|shortcode/.test(w)),
    hasSlider: has(node, (w) => /slide|carousel|swiper|slider/.test(w)),
    hasVideo: has(node, (w) => /video|youtube|vimeo/.test(w)),
    hasButton: has(node, (w) => /button|cta|call-to-action/.test(w)),
    plugins: [...plugins].sort(),
  };
}

/** How well two feature sets match (higher is better; used to pick a library section for a website's block). */
export function featureMatch(want: Partial<SectionFeatures>, have: Partial<SectionFeatures>): number {
  let score = 0;
  if (want.columns && have.columns) score += want.columns === have.columns ? 2 : Math.abs(want.columns - have.columns) === 1 ? 0.5 : -0.5;
  if (want.imageSide && want.imageSide !== 'none') score += have.imageSide === want.imageSide ? 2.5 : have.imageSide && have.imageSide !== 'none' ? 1 : -1;
  if (want.cards) score += have.cards ? (Math.abs((have.cards ?? 0) - want.cards) <= 1 ? 2.5 : 1) : -1.5;
  else if (have.cards) score -= 0.5;
  if (want.tone && want.tone !== 'unknown' && have.tone && have.tone !== 'unknown') score += want.tone === have.tone ? 1.5 : -0.5;
  if (want.hasForm) score += have.hasForm ? 2 : -2;
  if (want.hasSlider) score += have.hasSlider ? 1 : 0;
  if (want.hasImage === false && have.hasImage) score -= 0.5;
  return score;
}
