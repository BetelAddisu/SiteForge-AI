/**
 * Turning the user's inputs into page text.
 * - `deterministicFill` works without AI (and is the fallback when AI fails):
 *   name, description, services, contact details and footer go where they belong.
 * - `enforceFacts` runs after AI too, so real contact details always win.
 * - Testimonials are never invented: they get clearly marked placeholders.
 */
import type { EditorNode } from '../editor/tree';
import { setSettingPath } from '../editor/tree';
import type { Slot } from './slots';
import type { SectionRole } from '../library/sections';
import { isPhoneLike } from '../text/phone';

export interface BusinessProfile {
  businessName: string;
  industry?: string;
  description?: string;
  mainService?: string;
  services?: string[];
  tagline?: string;
  contact?: { email?: string; phone?: string; address?: string; city?: string; state?: string; zipCode?: string };
  socialLinks?: Partial<Record<'facebook' | 'twitter' | 'instagram' | 'linkedin' | 'youtube' | 'tiktok', string>>;
  stylePreset?: string;
  tone?: string;
  language?: string;
}

export const PLACEHOLDER = {
  quote: 'Add a real customer quote here.',
  name: 'Customer name',
  role: 'Customer role',
  member: 'Team member name',
  phone: 'Add your phone number',
  year: 'Year',
  email: 'Add your email address',
};

/**
 * Headings for sections when there is nothing specific to say (no services, no AI): short,
 * neutral phrases per kind of section, so the business name isn't repeated in every heading.
 */
const ROLE_HEADINGS: Record<SectionRole, string[]> = {
  header: [],
  hero: ['Welcome', 'Made with care'],
  about: ['Our story', 'Who we are', 'What we believe'],
  services: ['What we offer', 'How we work', 'Why choose us'],
  features: ['Why choose us', 'What makes us different', 'How we work'],
  stats: ['In numbers', 'Our journey'],
  team: ['Meet the team', 'The people behind it'],
  testimonials: ['What our customers say', 'Kind words'],
  pricing: ['Prices', 'Choose what suits you'],
  faq: ['Questions and answers', 'Good to know'],
  cta: ['Ready when you are', 'Get in touch'],
  contact: ['Get in touch', 'Visit us', 'Opening hours'],
  gallery: ['Gallery', 'A closer look'],
  blog: ['Latest news', 'From our blog'],
  footer: ['Quick links', 'Contact', 'Follow us'],
  other: ['Our approach', 'What we do', 'Why choose us', 'Our promise', 'Get to know us'],
};
/** Card titles (icon boxes etc.) when there are no services to list. */
const ITEM_TITLES = ['Quality', 'Care', 'Experience', 'Value', 'Service', 'Trust', 'Reliability', 'Support'];

/** Numbers, years and prices ("1989", "$13.35", "100+"): layout, not words (see neutralNumber). */
const NUMBERISH = /^[\s\d.,:%+\-–$€£¥₹/]*\d[\s\d.,:%+\-–$€£¥₹/kKmM]*$/;

/**
 * Numbers in headings keep the layout but are not the template's facts: a year (someone else's
 * history) becomes "Year", a price keeps its currency with 0; counts like "100+" or "24/7" stay.
 */
export function neutralNumber(text: string): string {
  if (/^\s*(1[89]|20)\d\d\s*$/.test(text)) return PLACEHOLDER.year;
  if (isPrice(text)) return text.replace(/\d+([.,]\d+)*/g, '0').replace(/\s+/g, ' ').trim();
  return text;
}

/** A short price, also with a unit: "$29", "€ 13.35", "$29/mo", "$29 / month". */
export function isPrice(text: string): boolean {
  return text.trim().length <= 20 && /[$€£¥₹]/.test(text) && /\d/.test(text) && !/\p{L}{7,}/u.test(text);
}

/** A short word for decorative text: the first word of the business name, cased like the original. */
export function decorativeWord(original: string, businessName: string): string {
  const word = (businessName.split(/\s+/).find((w) => /[\p{L}\p{N}]/u.test(w)) ?? businessName).replace(/[^\p{L}\p{N}&'-]/gu, '').slice(0, 14) || businessName.slice(0, 14);
  const letters = original.replace(/[^\p{L}]/gu, '');
  return letters && letters === letters.toUpperCase() ? word.toUpperCase() : word;
}

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const PHONE_RE = /(?:\+?\d[\d\s().-]{7,}\d)/g;

export function fullAddress(c: BusinessProfile['contact']): string {
  if (!c) return '';
  const cityLine = [c.city, [c.state, c.zipCode].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  return [c.address, cityLine].filter(Boolean).join(', ');
}

export function allServices(p: BusinessProfile): string[] {
  const list = [p.mainService, ...(p.services ?? [])].map((s) => (s ?? '').trim()).filter(Boolean);
  return [...new Set(list)];
}

function shorten(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '));
  return (end > max * 0.5 ? cut.slice(0, end + 1) : cut.replace(/\s+\S*$/, '') + '…').trim();
}

/**
 * After enforceFacts: phone numbers / emails still there are the template's (the user gave none).
 * They become a clear "add yours" instead of a stranger's details.
 */
export function withContactPlaceholders(text: string, p: BusinessProfile): string {
  let out = text;
  if (!p.contact?.email) out = out.replace(EMAIL_RE, PLACEHOLDER.email);
  if (!p.contact?.phone) out = out.replace(PHONE_RE, (m) => (isPhoneLike(m) ? PLACEHOLDER.phone : m));
  return out;
}

/** Replace any email/phone-looking text with the real ones (or leave as is if none given). */
export function enforceFacts(text: string, p: BusinessProfile): string {
  let out = text;
  if (p.contact?.email) out = out.replace(EMAIL_RE, p.contact.email);
  if (p.contact?.phone) out = out.replace(PHONE_RE, (m) => (isPhoneLike(m) ? p.contact!.phone! : m));
  return out;
}

/**
 * @param opts.replaceAll fill EVERY slot (used when AI is unavailable and for
 *   copied layouts, whose original text must never be kept).
 */
export function deterministicFill(slots: Slot[], p: BusinessProfile, year = new Date().getFullYear(), opts: { replaceAll?: boolean } = {}): Record<string, string> {
  const out: Record<string, string> = {};
  const services = allServices(p);
  const desc = (p.description ?? '').trim();
  const address = fullAddress(p.contact);
  const seenHeading = new Set<string>(); // first heading per section role
  const seenText = new Set<string>();
  let serviceIdx = 0;

  /** Slots that keep their text (numbers, years, prices). */
  const keep = new Set<string>();

  for (const s of slots) {
    // Never invent reviews.
    if (s.kind === 'testimonial') { out[s.key] = PLACEHOLDER.quote; continue; }
    if (s.role === 'testimonials' && s.kind === 'name') { out[s.key] = PLACEHOLDER.name; continue; }
    if (s.role === 'testimonials' && s.kind === 'label') { out[s.key] = PLACEHOLDER.role; continue; }
    // Never invent people either (team members etc.).
    if (s.kind === 'name') { out[s.key] = PLACEHOLDER.member; continue; }

    // Decoration (huge see-through words over the design): one short word, never a sentence.
    if (s.decorative) { out[s.key] = NUMBERISH.test(s.plain) || !/\p{L}/u.test(s.plain) ? neutralNumber(s.plain) : decorativeWord(s.plain, p.businessName); continue; }

    // Footer copyright line
    if (/©|copyright|all rights reserved/i.test(s.plain)) { out[s.key] = `© ${year} ${p.businessName}. All rights reserved.`; continue; }

    // Contact details anywhere: the real ones, or a clear "add yours" (never someone else's details,
    // and never the description in place of a phone number).
    if (EMAIL_RE.test(s.plain) || PHONE_RE.test(s.plain)) {
      EMAIL_RE.lastIndex = 0; PHONE_RE.lastIndex = 0;
      const fixed = withContactPlaceholders(enforceFacts(s.plain, p), p);
      // Keep the words around the number only when they are a short line ("Call us: …"); a longer
      // template paragraph (or filler text) must not survive just because it holds a phone number.
      const rest = fixed.replace(EMAIL_RE, '').replace(PHONE_RE, '').replace(PLACEHOLDER.phone, '').replace(PLACEHOLDER.email, '').trim();
      EMAIL_RE.lastIndex = 0; PHONE_RE.lastIndex = 0;
      const keepWords = !/lorem ipsum|dolor sit|consectetur/i.test(rest) && (!opts.replaceAll || rest.length <= 40);
      if (fixed !== s.plain && keepWords) { out[s.key] = fixed; continue; }
    }
    EMAIL_RE.lastIndex = 0; PHONE_RE.lastIndex = 0;
    // Numbers, years and prices are layout, not words: kept.
    if ((s.kind === 'heading' || s.kind === 'subheading' || s.kind === 'label' || s.kind === 'item-title' || s.kind === 'number') && (NUMBERISH.test(s.plain) || isPrice(s.plain) || !/\p{L}/u.test(s.plain))) {
      const n = neutralNumber(s.plain);
      if (n !== s.plain) out[s.key] = n; else keep.add(s.key);
      continue;
    }
    const firstHeadingInSection = (s.kind === 'heading' || s.kind === 'subheading') && !seenHeading.has(`${s.sectionIndex}`);
    if (s.kind === 'heading') seenHeading.add(`${s.sectionIndex}`);
    const firstTextInSection = s.kind === 'text' && !seenText.has(`${s.sectionIndex}`);
    if (s.kind === 'text') seenText.add(`${s.sectionIndex}`);
    if ((s.role === 'contact' || s.role === 'footer') && address && /\d+.*(street|st\.|avenue|ave|road|rd|blvd|parkway|lane|ln|drive|dr)\b|,\s*[A-Z]{2}\b|\b\d{5}\b/i.test(s.plain) && s.plain.length < 140) {
      out[s.key] = address; continue;
    }

    switch (s.role) {
      case 'hero':
        if (firstHeadingInSection) out[s.key] = p.tagline || p.businessName;
        else if (firstTextInSection && desc) out[s.key] = shorten(desc, Math.max(80, s.plain.length * 1.5));
        break;
      case 'about':
        if (firstHeadingInSection) out[s.key] = `About ${p.businessName}`;
        else if (firstTextInSection && desc) out[s.key] = shorten(desc, Math.max(120, s.plain.length * 1.5));
        break;
      case 'services':
      case 'features':
        if (firstHeadingInSection && services.length) out[s.key] = 'Our services';
        else if (s.kind === 'item-title' && services.length) out[s.key] = services[serviceIdx++ % services.length];
        else if (s.kind === 'item-text' && services.length) {
          const svc = services[(serviceIdx - 1 + services.length) % services.length];
          out[s.key] = shorten(`${svc}${p.industry ? ` for ${p.industry.toLowerCase()} clients` : ''}, delivered by the ${p.businessName} team.`, Math.max(60, s.plain.length * 1.3));
        }
        break;
      case 'contact':
        if (firstHeadingInSection) out[s.key] = `Contact ${p.businessName}`;
        break;
      case 'cta':
        if (firstHeadingInSection) out[s.key] = services.length ? `Ready to talk about ${services[0].toLowerCase()}?` : `Work with ${p.businessName}`;
        break;
      default:
        break;
    }
  }
  if (opts.replaceAll) {
    // The business name at most once per section; other headings get services, or neutral
    // phrases for that kind of section.
    const named = new Set<number>(slots.filter((s) => out[s.key]?.includes(p.businessName)).map((s) => s.sectionIndex));
    const phraseIdx = new Map<string, number>();
    const phrase = (role: SectionRole, list: string[]) => {
      const pool = list.length ? list : ROLE_HEADINGS.other;
      const i = phraseIdx.get(role) ?? 0;
      phraseIdx.set(role, i + 1);
      return pool[i % pool.length];
    };
    // Texts take turns through the description's sentences, so the same paragraph isn't
    // repeated in every section.
    // No description: a few plain, true sentences from the facts we have, also taking turns.
    const facts = [
      `${p.businessName}${p.industry ? ` — ${p.industry.toLowerCase()}` : ''}${p.contact?.city ? ` in ${p.contact.city}` : ''}.`,
      ...(services.length ? [`${p.businessName} offers ${services.slice(0, 4).join(', ').toLowerCase()}.`] : []),
      `Get in touch with ${p.businessName} to find out more.`,
    ];
    const sentences = desc ? (desc.match(/[^.!?]+[.!?]+(\s|$)|[^.!?]+$/g)?.map((x) => x.trim()).filter(Boolean) ?? [desc]) : facts;
    // The hero/about texts already used the start of the description: begin after it.
    let sentence = desc && sentences.length > 1 ? 1 : 0;
    const nextText = (len: number) => {
      const start = sentence++ % sentences.length;
      // One or two sentences per paragraph (more only for long original paragraphs).
      const count = len > 280 ? 3 : len > 120 ? 2 : 1;
      const picked = Array.from({ length: Math.min(count, sentences.length) }, (_, k) => sentences[(start + k) % sentences.length]).join(' ');
      return shorten(picked, Math.max(60, len * 1.2));
    };
    const labelled = new Set<number>();
    let i = 0;
    let item = 0;
    const firstHeadingOfHeader = new Set<number>();
    for (const s of slots) {
      if (out[s.key] || keep.has(s.key)) continue;
      // Services only in service sections (not in "about", the footer…), and only taken when used.
      const inServices = s.role === 'services' || s.role === 'features' || s.role === 'pricing';
      const usesService = inServices && (s.kind === 'heading' || s.kind === 'item-title' || s.kind === 'subheading' || s.kind === 'label' || s.kind === 'item-text');
      const svc = services.length && usesService ? services[i++ % services.length] : undefined;
      if (s.role === 'header' && (s.kind === 'heading' || s.kind === 'item-title') && !firstHeadingOfHeader.has(s.sectionIndex)) {
        firstHeadingOfHeader.add(s.sectionIndex);
        out[s.key] = p.businessName;
      } else if (s.kind === 'button') out[s.key] = s.role === 'contact' || s.role === 'cta' ? 'Contact us' : 'Learn more';
      else if (s.kind === 'heading') {
        if (svc) out[s.key] = svc;
        else if (!named.has(s.sectionIndex)) { named.add(s.sectionIndex); out[s.key] = p.businessName; }
        else out[s.key] = phrase(s.role, ROLE_HEADINGS[s.role]);
      } else if (s.kind === 'item-title') out[s.key] = svc ?? ITEM_TITLES[item++ % ITEM_TITLES.length];
      else if (s.kind === 'subheading' || s.kind === 'label') {
        if (svc) out[s.key] = svc;
        else if (p.industry && !labelled.has(s.sectionIndex)) { labelled.add(s.sectionIndex); out[s.key] = p.industry; }
        else out[s.key] = phrase(s.role, ROLE_HEADINGS[s.role]);
      } else if (s.plain.length <= 20 && !s.html) out[s.key] = ITEM_TITLES[item++ % ITEM_TITLES.length]; // badges, tiny labels: a word, not a paragraph
      else if (s.kind === 'item-text' && svc) out[s.key] = `${svc} from ${p.businessName}.`;
      else out[s.key] = nextText(s.plain.length);
    }
  }
  // Never leave template filler text: anything still "lorem ipsum" gets
  // neutral text from the user's own facts (AI may overwrite it later).
  let loremIdx = 0;
  for (const s of slots) {
    if (out[s.key] || keep.has(s.key) || !/lorem ipsum|dolor sit|consectetur adipiscing/i.test(s.plain)) continue;
    const svc = services.length ? services[loremIdx++ % services.length] : undefined;
    if (s.kind === 'heading' || s.kind === 'item-title') out[s.key] = svc ?? p.businessName;
    else if (s.kind === 'subheading' || s.kind === 'label' || s.kind === 'button') out[s.key] = svc ?? p.industry ?? p.businessName;
    else out[s.key] = desc ? shorten(desc, Math.max(60, s.plain.length * 1.2)) : `${p.businessName}${p.industry ? ` — ${p.industry.toLowerCase()}` : ''}.`;
  }
  return out;
}

const SOCIAL_KEYS: Array<[keyof NonNullable<BusinessProfile['socialLinks']>, RegExp]> = [
  ['facebook', /facebook/], ['twitter', /twitter|x-twitter|\bx\b/], ['instagram', /instagram/], ['linkedin', /linkedin/], ['youtube', /youtube/], ['tiktok', /tiktok/],
];

/** Point social-icon links at the user's profiles; hide icons for networks they don't use. */
export function applySocialLinks(tree: EditorNode[], social: BusinessProfile['socialLinks']): EditorNode[] {
  if (!social || !Object.values(social).some(Boolean)) return tree;
  const walk = (nodes: EditorNode[]): EditorNode[] =>
    nodes.map((n) => {
      let next = n;
      const list = n.settings?.social_icon_list;
      if (n.widgetType === 'social-icons' && Array.isArray(list)) {
        const kept = list
          .map((item) => {
            const icon = JSON.stringify((item as Record<string, unknown>).social_icon ?? (item as Record<string, unknown>).social ?? '').toLowerCase();
            const hit = SOCIAL_KEYS.find(([, re]) => re.test(icon));
            if (!hit) return item;
            const url = social[hit[0]];
            return url ? setSettingPath(item as Record<string, unknown>, 'link.url', url) : null;
          })
          .filter(Boolean);
        next = { ...n, settings: { ...n.settings, social_icon_list: kept } };
      }
      if (n.elements?.length) next = { ...next, elements: walk(n.elements) };
      return next;
    });
  return walk(tree);
}

/**
 * Last sweep: any "lorem ipsum" left anywhere in the settings (widget fields the
 * slot finder doesn't know, repeater items…) becomes a short true sentence
 * about the business. Keys that are not text (urls, ids, css) are left alone.
 */
export function sweepLorem(tree: EditorNode[], p: BusinessProfile): { tree: EditorNode[]; replaced: number } {
  const services = allServices(p);
  const lines = [
    ...services.map((s) => `${s} by ${p.businessName}.`),
    p.description ? p.description.split(/(?<=[.!?])\s/)[0].slice(0, 160) : '',
    `Quality service from ${p.businessName}.`,
  ].filter(Boolean);
  let i = 0;
  let replaced = 0;
  const LOREM = /lorem ipsum|dolor sit am|consectetur adipisc|sed do eiusmod|ame consect/i;
  const fix = (v: unknown, key = ''): unknown => {
    if (typeof v === 'string') {
      if (!LOREM.test(v) || /url|link|id$|css|class|_id/i.test(key)) return v;
      replaced++;
      const line = lines[i++ % lines.length];
      return /<p[\s>]/i.test(v) ? `<p>${line.replace(/</g, '&lt;')}</p>` : line;
    }
    if (Array.isArray(v)) return v.map((x) => fix(x, key));
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, fix(x, k)]));
    return v;
  };
  const walk = (nodes: EditorNode[]): EditorNode[] => nodes.map((n) => ({ ...n, ...(n.settings ? { settings: fix(n.settings) as Record<string, unknown> } : {}), ...(n.elements ? { elements: walk(n.elements) } : {}) }));
  const out = walk(tree);
  return { tree: out, replaced };
}
