/**
 * Design check: quick, free suggestions for a page (no AI call).
 * Each finding can point at an element so the editor can jump to it.
 */
import type { EditorNode } from './tree';
import { PLACEHOLDER } from '../generator/fill';

export interface Finding {
  level: 'fix' | 'tip';
  message: string;
  elementId?: string;
}

const text = (v: unknown) => (typeof v === 'string' ? v.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim() : '');
const words = (s: string) => (s ? s.split(' ').length : 0);

function walk(nodes: EditorNode[], fn: (n: EditorNode, top: EditorNode) => void, top?: EditorNode) {
  for (const n of nodes) {
    fn(n, top ?? n);
    if (n.elements?.length) walk(n.elements, fn, top ?? n);
  }
}

const PLACEHOLDERS = [/lorem ipsum/i, new RegExp(PLACEHOLDER.quote.replace(/[.]/g, '\\.'), 'i'), new RegExp(`^(${PLACEHOLDER.name}|${PLACEHOLDER.role}|${PLACEHOLDER.member})$`, 'i')];

export function designCheck(page: EditorNode[], opts: { isHome?: boolean; frame?: EditorNode[] } = {}): Finding[] {
  const out: Finding[] = [];
  const all = [...(opts.frame ?? []), ...page];
  let buttons = 0, contact = false, h1 = 0, images = 0;
  const placeholderTops = new Set<string>();

  walk(all, (n) => {
    const s = (n.settings || {}) as Record<string, unknown>;
    const w = n.widgetType || '';
    if (/button|cta|call-to-action|price-table/.test(w) || (typeof (s.link as { url?: string })?.url === 'string' && /button/.test(w))) buttons++;
    if (w === 'heading' && (s.header_size === 'h1')) h1++;
    if (/image|gallery|carousel/.test(w)) images++;
    if (/form|shortcode|contact|map|icon-list|social/.test(w)) contact = contact || w !== 'icon-list' || /@|\+?\d[\d\s-]{7,}/.test(JSON.stringify(s));
    if (/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(JSON.stringify(s))) contact = true;
  });

  walk(page, (n, top) => {
    const s = (n.settings || {}) as Record<string, unknown>;
    for (const v of Object.values(s)) {
      const t = text(v);
      if (t && PLACEHOLDERS.some((re) => re.test(t))) placeholderTops.add(top.id);
    }
    if (n.widgetType === 'text-editor') {
      const count = words(text(s.editor));
      if (count > 120) out.push({ level: 'tip', message: `Long text block (${count} words). Shorter paragraphs are easier to read; try "Rewrite with AI" with "shorter".`, elementId: n.id });
    }
    if (n.widgetType === 'heading' && !text(s.title)) out.push({ level: 'fix', message: 'Empty heading.', elementId: n.id });
  });

  for (const id of placeholderTops) out.push({ level: 'fix', message: 'Placeholder text left here (e.g. a customer quote or name to replace with a real one).', elementId: id });
  if (!buttons) out.push({ level: 'fix', message: 'No button on this page. Add a clear call to action (e.g. "Book now", "Contact us").' });
  if (!contact) out.push({ level: opts.isHome ? 'fix' : 'tip', message: 'Visitors can\'t see how to reach you. Add your email/phone or a form ("+ Add form…").' });
  if (opts.isHome && h1 === 0) out.push({ level: 'tip', message: 'No main headline (H1). The first big heading should say what you offer.', elementId: page[0]?.id });
  if (h1 > 1) out.push({ level: 'tip', message: `${h1} main headlines (H1). Use one H1 per page; make the others H2.` });
  if (!images) out.push({ level: 'tip', message: 'No images on this page. A photo of your work or team builds trust.' });
  if (page.length > 14) out.push({ level: 'tip', message: `${page.length} sections is a long page. Consider moving some to their own page.` });
  return out;
}
