/**
 * Multi-page sites (pure helpers, no database).
 *
 * - The home page lives in Project.elementorData (slug "").
 * - Extra pages live in ProjectPage rows.
 * - Project.siteParts { header, footer } holds the header and footer shown on
 *   every page; when it is set, pages store only their own sections.
 * - The editor edits header/footer as pseudo pages "__header" / "__footer".
 */
import type { EditorNode } from '../editor/tree';
import { classifySection } from '../library/sections';

export const HOME = '';
export const HEADER = '__header';
export const FOOTER = '__footer';
export const RESERVED = new Set([HEADER, FOOTER, 'api', 'wp-admin', 'wp-json', 'wp-content', 'feed']);

export interface SiteParts {
  header: EditorNode[];
  footer: EditorNode[];
}

export interface PageInfo {
  slug: string;
  title: string;
}

export function slugify(title: string): string {
  return title.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '').slice(0, 50);
}

/** A free slug for a new page title ("about", "about-2", …). */
export function uniqueSlug(title: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  const base = slugify(title) || 'page';
  let slug = RESERVED.has(base) ? `${base}-page` : base;
  for (let i = 2; used.has(slug) || slug === HOME; i++) slug = `${base}-${i}`;
  return slug;
}

export function asSiteParts(raw: unknown): SiteParts | null {
  const r = raw as Partial<SiteParts> | null;
  if (!r || typeof r !== 'object') return null;
  return { header: Array.isArray(r.header) ? r.header : [], footer: Array.isArray(r.footer) ? r.footer : [] };
}

/** What the visitor sees: shared header + the page's own sections + shared footer. */
export function composePage(body: EditorNode[], parts: SiteParts | null): EditorNode[] {
  if (!parts) return body;
  return [...parts.header, ...body, ...parts.footer];
}

const isBlock = (n: EditorNode) => n && (n.elType === 'container' || n.elType === 'section');

/**
 * Take the header (first block) and footer (last block) off a page when the
 * classifier is confident they are a header/footer.
 */
export function splitSiteParts(elements: EditorNode[]): { parts: SiteParts; body: EditorNode[] } {
  const body = [...elements];
  const parts: SiteParts = { header: [], footer: [] };
  const total = body.length;
  if (total > 1 && isBlock(body[0]) && classifySection(body[0], { index: 0, total, pageKind: 'other' }).role === 'header') parts.header.push(body.shift()!);
  const last = body[body.length - 1];
  if (body.length > 1 && isBlock(last) && classifySection(last, { index: total - 1, total, pageKind: 'other' }).role === 'footer') parts.footer.push(body.pop()!);
  return { parts, body };
}

/** Menu entries for nav widgets. `hrefFor` maps a slug to a link. */
export function buildMenu(pages: PageInfo[], current: string, hrefFor: (slug: string) => string): { label: string; href: string; active?: boolean }[] {
  return pages.map((p) => ({ label: p.title, href: hrefFor(p.slug), ...(p.slug === current ? { active: true } : {}) }));
}

/** Pages people often want, with the kit page names that fit them. */
export const PAGE_SUGGESTIONS: { title: string; kinds: RegExp }[] = [
  { title: 'About', kinds: /about/i },
  { title: 'Services', kinds: /service|what we do|solution|offer/i },
  { title: 'Contact', kinds: /contact/i },
  { title: 'Booking', kinds: /book|appointment|reserv/i },
  { title: 'Gallery', kinds: /gallery|portfolio|project|work/i },
  { title: 'Pricing', kinds: /pric|plan/i },
  { title: 'FAQ', kinds: /faq|question/i },
  { title: 'Team', kinds: /team/i },
  { title: 'Blog', kinds: /blog|news/i },
];
