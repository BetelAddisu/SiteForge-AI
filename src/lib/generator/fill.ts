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
};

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

/** Replace any email/phone-looking text with the real ones (or leave as is if none given). */
export function enforceFacts(text: string, p: BusinessProfile): string {
  let out = text;
  if (p.contact?.email) out = out.replace(EMAIL_RE, p.contact.email);
  if (p.contact?.phone) out = out.replace(PHONE_RE, (m) => (m.replace(/\D/g, '').length >= 7 ? p.contact!.phone! : m));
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

  for (const s of slots) {
    const firstHeadingInSection = (s.kind === 'heading' || s.kind === 'subheading') && !seenHeading.has(`${s.sectionIndex}`);
    if (s.kind === 'heading') seenHeading.add(`${s.sectionIndex}`);
    const firstTextInSection = s.kind === 'text' && !seenText.has(`${s.sectionIndex}`);
    if (s.kind === 'text') seenText.add(`${s.sectionIndex}`);

    // Never invent reviews.
    if (s.kind === 'testimonial') { out[s.key] = PLACEHOLDER.quote; continue; }
    if (s.role === 'testimonials' && s.kind === 'name') { out[s.key] = PLACEHOLDER.name; continue; }
    if (s.role === 'testimonials' && s.kind === 'label') { out[s.key] = PLACEHOLDER.role; continue; }
    // Never invent people either (team members etc.).
    if (s.kind === 'name') { out[s.key] = PLACEHOLDER.member; continue; }

    // Footer copyright line
    if (/©|copyright|all rights reserved/i.test(s.plain)) { out[s.key] = `© ${year} ${p.businessName}. All rights reserved.`; continue; }

    // Contact details anywhere
    if (EMAIL_RE.test(s.plain) || PHONE_RE.test(s.plain)) {
      EMAIL_RE.lastIndex = 0; PHONE_RE.lastIndex = 0;
      const fixed = enforceFacts(s.plain, p);
      if (fixed !== s.plain) { out[s.key] = fixed; continue; }
    }
    EMAIL_RE.lastIndex = 0; PHONE_RE.lastIndex = 0;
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
    let i = 0;
    const firstHeadingOfHeader = new Set<number>();
    for (const s of slots) {
      if (out[s.key]) continue;
      const svc = services.length ? services[i++ % services.length] : undefined;
      if (s.role === 'header' && (s.kind === 'heading' || s.kind === 'item-title') && !firstHeadingOfHeader.has(s.sectionIndex)) {
        firstHeadingOfHeader.add(s.sectionIndex);
        out[s.key] = p.businessName;
      } else if (s.kind === 'button') out[s.key] = s.role === 'contact' || s.role === 'cta' ? 'Contact us' : 'Learn more';
      else if (s.kind === 'heading' || s.kind === 'item-title') out[s.key] = svc ?? p.businessName;
      else if (s.kind === 'subheading' || s.kind === 'label') out[s.key] = svc ?? p.industry ?? p.businessName;
      else out[s.key] = desc ? shorten(desc, Math.max(60, s.plain.length * 1.2)) : `${p.businessName}${svc ? ` — ${svc}` : ''}.`;
    }
  }
  // Never leave template filler text: anything still "lorem ipsum" gets
  // neutral text from the user's own facts (AI may overwrite it later).
  let loremIdx = 0;
  for (const s of slots) {
    if (out[s.key] || !/lorem ipsum|dolor sit|consectetur adipiscing/i.test(s.plain)) continue;
    const svc = services.length ? services[loremIdx++ % services.length] : undefined;
    if (s.kind === 'heading' || s.kind === 'item-title') out[s.key] = svc ?? p.businessName;
    else if (s.kind === 'subheading' || s.kind === 'label' || s.kind === 'button') out[s.key] = svc ?? p.industry ?? p.businessName;
    else out[s.key] = desc ? shorten(desc, Math.max(60, s.plain.length * 1.2)) : `${p.businessName}${svc ? ` — ${svc}` : ''}.`;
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
