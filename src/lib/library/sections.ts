/**
 * Section library: split a kit page into its top-level sections and label
 * each with a role (hero, services, contact, …) so sections from different
 * kits can be browsed and combined. Pure functions; no I/O.
 */
import type { EditorNode } from '../editor/tree';

export type SectionRole =
  | 'header' | 'hero' | 'about' | 'services' | 'features' | 'stats' | 'team' | 'testimonials'
  | 'pricing' | 'faq' | 'cta' | 'contact' | 'gallery' | 'blog' | 'footer' | 'other';

export const SECTION_ROLES: SectionRole[] = [
  'header', 'hero', 'about', 'services', 'features', 'stats', 'team', 'testimonials',
  'pricing', 'faq', 'cta', 'contact', 'gallery', 'blog', 'footer', 'other',
];

export type PageKind = 'home' | 'about' | 'services' | 'contact' | 'header' | 'footer' | 'pricing' | 'team' | 'blog' | 'portfolio' | 'faq' | 'error' | 'coming-soon' | 'global-styles' | 'other';

export function pageKindFromName(name: string, templateType?: string): PageKind {
  const n = name.toLowerCase();
  if (templateType === 'global-styles' || /global kit|kit styles/.test(n)) return 'global-styles';
  if (templateType === 'header' || /\bheader\b/.test(n)) return 'header';
  if (templateType === 'footer' || /\bfooter\b/.test(n)) return 'footer';
  if (/\b(home|homepage|landing|front)\b/.test(n)) return 'home';
  if (/about|who we are|our story/.test(n)) return 'about';
  if (/contact|visit us|get in touch|location/.test(n)) return 'contact';
  if (/pricing|price|plans|membership/.test(n)) return 'pricing';
  if (/team|staff|people/.test(n)) return 'team';
  if (/blog|news|article|post/.test(n)) return 'blog';
  if (/portfolio|project|work|case stud/.test(n)) return 'portfolio';
  if (/faq|question/.test(n)) return 'faq';
  if (/404|not found|error/.test(n)) return 'error';
  if (/coming soon|maintenance/.test(n)) return 'coming-soon';
  if (/service|solution|what we do|product/.test(n)) return 'services';
  return 'other';
}

// ---- text & widget statistics ---------------------------------------------

const TEXT_KEYS = ['title', 'editor', 'text', 'title_text', 'description_text', 'heading', 'sg_title_before', 'sg_title_focused', 'sg_title_after', 'sg_subtitle_heading', 'sg_member_name', 'ekit_progressbar_title', 'counter-title', 'button_text'];

export function sectionText(node: EditorNode, limit = 4000): string {
  const out: string[] = [];
  let size = 0;
  const visit = (n: EditorNode) => {
    if (size > limit) return;
    const s = n.settings ?? {};
    for (const k of TEXT_KEYS) {
      const v = s[k];
      if (typeof v === 'string' && v.trim()) {
        const t = v.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
        out.push(t);
        size += t.length;
      }
    }
    for (const listKey of ['icon_list', 'tabs', 'slides', 'items']) {
      const list = s[listKey];
      if (Array.isArray(list)) {
        for (const item of list) {
          if (item && typeof item === 'object') {
            for (const k of ['text', 'tab_title', 'heading', 'title', 'content', 'description']) {
              const v = (item as Record<string, unknown>)[k];
              if (typeof v === 'string' && v.trim()) out.push(v.replace(/<[^>]*>/g, ' ').trim());
            }
          }
        }
      }
    }
    n.elements?.forEach(visit);
  };
  visit(node);
  return out.join(' · ').slice(0, limit);
}

export function widgetCounts(node: EditorNode): Map<string, number> {
  const counts = new Map<string, number>();
  const visit = (n: EditorNode) => {
    if (n.elType === 'widget' && n.widgetType) counts.set(n.widgetType, (counts.get(n.widgetType) ?? 0) + 1);
    n.elements?.forEach(visit);
  };
  visit(node);
  return counts;
}

const count = (c: Map<string, number>, re: RegExp) => [...c].reduce((sum, [t, n]) => (re.test(t) ? sum + n : sum), 0);

// ---- classification ---------------------------------------------------------

export interface ClassifyContext {
  index: number;
  total: number;
  pageKind: PageKind;
}

export interface RoleGuess {
  role: SectionRole;
  /** 0–1, how sure the classifier is. */
  confidence: number;
  reasons: string[];
}

export function classifySection(node: EditorNode, ctx: ClassifyContext): RoleGuess {
  if (ctx.pageKind === 'header') return { role: 'header', confidence: 1, reasons: ['header template'] };
  if (ctx.pageKind === 'footer') return { role: 'footer', confidence: 1, reasons: ['footer template'] };

  const text = sectionText(node).toLowerCase();
  const w = widgetCounts(node);
  const scores = new Map<SectionRole, number>();
  const reasons = new Map<SectionRole, string[]>();
  const add = (role: SectionRole, pts: number, why: string) => {
    scores.set(role, (scores.get(role) ?? 0) + pts);
    reasons.set(role, [...(reasons.get(role) ?? []), why]);
  };

  // Widgets: strong signals
  if (count(w, /nav-menu|nav_menu|navmenu|menu-anchor|jkit_nav/)) add('header', 6, 'navigation menu');
  if (count(w, /testimonial|review/)) add('testimonials', 6, 'testimonial widget');
  if (count(w, /price-table|pricing|price_table|price-list/)) add('pricing', 6, 'pricing widget');
  if (count(w, /team|member/)) add('team', 5, 'team widget');
  if (count(w, /^(form|metform|mf-|wpforms|contact-form|ekit-contact|jkit_contact)/) || count(w, /google_maps|map/)) add('contact', 5, 'form or map');
  if (count(w, /accordion|toggle|faq/)) add('faq', 3, 'accordion');
  if (count(w, /counter|funfact|progress/) >= 2) add('stats', 4, 'counters');
  if (count(w, /gallery|portfolio|image-carousel|media-carousel/)) add('gallery', 4, 'gallery widget');
  if (count(w, /posts|post_block|post-grid|blog|archive/)) add('blog', 5, 'posts widget');
  const boxes = count(w, /icon-box|image-box|service|feature|info-box|ekit-icon-box|jkit_icon_box/);
  if (boxes >= 3) add('services', 3, `${boxes} icon/image boxes`);
  if (count(w, /social-icons|social/) && count(w, /icon-list/) >= 2) add('footer', 3, 'social + link lists');

  // Text: keywords
  const kw: Array<[SectionRole, RegExp, number]> = [
    ['testimonials', /testimonial|what (our )?(clients|customers) say|client review|happy clients say|success stor/, 4],
    ['pricing', /pricing|our plans|per month|\/mo\b|\/month|choose (your|a) plan|membership/, 4],
    ['team', /our team|meet the (team|experts)|our experts|team members/, 4],
    ['faq', /faq|frequently asked|questions/, 4],
    ['contact', /contact us|get in touch|reach (us|out)|send (us )?a message|our (office|location)|visit us|@[a-z0-9-]+\.[a-z]{2,}|\+?\d[\d\s().-]{7,}\d/, 3],
    ['footer', /all rights reserved|copyright|©|privacy policy|terms (of|&) (service|use|conditions)/, 5],
    ['about', /about us|who we are|our story|our mission|why choose|about (the )?company|our vision/, 3],
    ['services', /our services|what we (do|offer)|services we|our solutions|what we provide|how we help/, 3],
    ['features', /features|why (us|choose)|benefits|advantages/, 2],
    ['stats', /years of experience|projects completed|happy clients|satisfied/, 2],
    ['cta', /get started|ready to|let'?s (talk|work|start)|join (us|now)|sign up|book (a|your)|start (your|a) (free|project)/, 2],
    ['blog', /latest (news|posts|articles)|our blog|read more/, 2],
  ];
  for (const [role, re, pts] of kw) if (re.test(text)) add(role, pts, `keywords (${role})`);

  // Position
  const isFirst = ctx.index === 0;
  const isLast = ctx.index === ctx.total - 1;
  if (isFirst && ctx.pageKind !== 'other') add('hero', 3, 'first section of the page');
  if (isFirst && ctx.pageKind === 'home') add('hero', 5, 'top of the home page');
  if (isLast && ctx.total > 2) add('cta', 1, 'last section');

  // CTA shape: few widgets, a heading and a button
  const total = [...w.values()].reduce((a, b) => a + b, 0);
  if (total > 0 && total <= 6 && count(w, /button/) && count(w, /heading/) && !isFirst) add('cta', 2, 'short heading + button block');

  // Page kind hints
  const kindRole: Partial<Record<PageKind, SectionRole>> = { about: 'about', services: 'services', contact: 'contact', pricing: 'pricing', team: 'team', blog: 'blog', faq: 'faq', portfolio: 'gallery' };
  const hinted = kindRole[ctx.pageKind];
  if (hinted && !isFirst) add(hinted, 1, `on a ${ctx.pageKind} page`);

  let best: SectionRole = 'other';
  let bestScore = 0;
  for (const [role, score] of scores) {
    if (score > bestScore) {
      best = role;
      bestScore = score;
    }
  }
  if (bestScore < 2) return { role: 'other', confidence: 0.2, reasons: ['no clear signal'] };
  return { role: best, confidence: Math.min(1, bestScore / 8), reasons: reasons.get(best) ?? [] };
}

export interface LibrarySection {
  order: number;
  role: SectionRole;
  confidence: number;
  reasons: string[];
  title: string;
  summary: string;
  widgetCount: number;
  node: EditorNode;
}

/** Split a page's top-level elements into labelled sections. */
export function splitPage(elements: EditorNode[], pageName: string, templateType?: string): { kind: PageKind; sections: LibrarySection[] } {
  const kind = pageKindFromName(pageName, templateType);
  if (kind === 'global-styles') return { kind, sections: [] };
  const top = elements.filter((n) => n && (n.elType === 'container' || n.elType === 'section'));
  const sections = top.map((node, index) => {
    const guess = classifySection(node, { index, total: top.length, pageKind: kind });
    const text = sectionText(node, 600);
    const firstHeading = findFirstText(node);
    const widgets = [...widgetCounts(node).values()].reduce((a, b) => a + b, 0);
    return {
      order: index,
      role: guess.role,
      confidence: guess.confidence,
      reasons: guess.reasons,
      title: (firstHeading || `${pageName} section ${index + 1}`).slice(0, 120),
      summary: text.slice(0, 300),
      widgetCount: widgets,
      node,
    };
  });
  return { kind, sections };
}

function findFirstText(node: EditorNode): string | null {
  const s = node.settings ?? {};
  for (const k of ['title', 'title_text', 'sg_title_focused']) {
    const v = s[k];
    if (node.elType === 'widget' && typeof v === 'string' && v.trim()) return v.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  }
  for (const c of node.elements ?? []) {
    const t = findFirstText(c);
    if (t) return t;
  }
  return null;
}
