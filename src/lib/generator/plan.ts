/**
 * Generation v3: a visible plan before generating.
 *
 * - "single": one kit, chosen for the business (AI picks among the best
 *   word matches and says why; falls back to the word score).
 * - "mix": the base kit gives header, footer, colours and fonts; the page
 *   body takes the best section of each type from any kit. Mixed sections
 *   keep their colour/font references, so they take the base kit's palette
 *   and fonts → one consistent look (hard-coded colours inside a section stay).
 * - pages: extra pages to create with AI text (About, Services, Contact, Booking…).
 */
import { z } from 'zod';
import type { Project } from '@prisma/client';
import { prisma } from '../prisma';
import { generateJson } from '../ai/router';
import { profileFromProject, scoreKit } from './v2';
import type { BusinessProfile } from './fill';
import { feedTone } from '../social/store';

export type PlanMode = 'single' | 'mix' | 'url';

export interface PlanSection {
  id: string;
  role: string;
  title: string;
  kitName: string;
  /** URL plans: the website part this section stands in for. */
  matchedTo?: string;
}

export interface SitePlan {
  mode: PlanMode;
  kitId: string;
  kitName: string;
  reason: string;
  /** Mix only: the body of the home page, in order. */
  sections: PlanSection[];
  /** Extra pages to create after the home page. */
  pages: string[];
  aiUsed: boolean;
  /** The user picked the kit in the list (no AI asked). */
  kitChosen?: boolean;
  /** URL plans: the copied site's colours/fonts (used when you set no brand) and address. */
  siteStyle?: { colors: Record<string, string | undefined>; fonts: Record<string, string | undefined> };
  sourceUrl?: string;
}

/** Section types of a mixed home page, in reading order. */
export const MIX_ROLES = ['hero', 'about', 'services', 'features', 'stats', 'testimonials', 'cta', 'contact'] as const;

const BOOKING_BUSINESS = /salon|spa|clinic|dental|dentist|doctor|restaurant|caf[eé]|hotel|barber|beauty|fitness|gym|yoga|consult|photograph|tour|massage|therap|coach|tutor|law|lawyer|repair/i;

export function defaultPages(profile: BusinessProfile): string[] {
  const pages = ['About', 'Services', 'Contact'];
  if (BOOKING_BUSINESS.test(`${profile.industry ?? ''} ${profile.description ?? ''} ${profile.mainService ?? ''}`)) pages.push('Booking');
  return pages;
}

const KitChoice = z.object({ kit: z.string(), reason: z.string(), pages: z.array(z.string()).max(6).optional() });

/** A kit's tone from its home page sections' labels: clearly more light than dark sections → light, and the other way round. */
export function kitToneFrom(counts: { light: number; dark: number } | undefined): 'light' | 'dark' | null {
  if (!counts || counts.light + counts.dark < 2) return null;
  if (counts.light >= counts.dark * 2) return 'light';
  if (counts.dark >= counts.light * 2) return 'dark';
  return null;
}

/** Light/dark section counts of each kit's home page (one small grouped query; labels from the library import). */
async function kitTones(): Promise<Map<string, 'light' | 'dark' | null>> {
  const rows = await prisma.$queryRaw<{ kitId: string; light: number; dark: number }[]>`
    SELECT t."kitId" AS "kitId",
      COUNT(*) FILTER (WHERE ts.metadata->'features'->>'tone' = 'light')::int AS light,
      COUNT(*) FILTER (WHERE ts.metadata->'features'->>'tone' = 'dark')::int AS dark
    FROM "TemplateSection" ts JOIN "Template" t ON t.id = ts."templateId"
    WHERE t.category = 'home' AND t."kitId" IS NOT NULL
    GROUP BY t."kitId"`;
  return new Map(rows.map((r) => [r.kitId, kitToneFrom(r)]));
}

/** Rank kits by word match (and, with client photos, by matching tone); ties shuffled so repeated plans can differ. */
async function candidateKits(profile: BusinessProfile, feed: 'light' | 'dark' | null = null, limit = 40) {
  const kits = await prisma.templateKit.findMany({ where: { importStatus: 'COMPLETE', templates: { some: { category: 'home' } } }, select: { id: true, name: true, industry: true } });
  const tones = feed ? await kitTones().catch(() => new Map<string, 'light' | 'dark' | null>()) : new Map<string, 'light' | 'dark' | null>();
  return kits
    // the kit's category (industry) counts too, when the kit has one
    // Tone only breaks ties between kits that fit the business equally (a word match counts 1).
    .map((k) => {
      const nameScore = scoreKit(`${k.name} ${k.industry ?? ''}`, profile);
      return { ...k, tone: tones.get(k.id) ?? null, nameScore, score: nameScore + 0.4 * toneBonus(feed, tones.get(k.id)) + Math.random() * 0.3 };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

/** Pick the best scoring section of each role across all kits (metadata only, no section content). */
export function pickBest<T extends { kitName: string; confidence: number; kitScore: number; sameKit: boolean }>(rows: T[]): T | null {
  let best: T | null = null;
  let bestScore = -Infinity;
  for (const r of rows) {
    const s = r.kitScore * 2 + r.confidence * 3 + (r.sameKit ? 1 : 0) + Math.random();
    if (s > bestScore) { best = r; bestScore = s; }
  }
  return best;
}

/**
 * Sections whose background tone matches the client's photos (Social tab: mostly light or mostly
 * dark feed) rank a little higher; the opposite tone a little lower. No feed → no effect.
 */
export function toneBonus(feed: 'light' | 'dark' | null, sectionTone: unknown): number {
  if (!feed || (sectionTone !== 'light' && sectionTone !== 'dark')) return 0;
  return sectionTone === feed ? 1 : -0.5;
}

async function mixSections(profile: BusinessProfile, baseKitName: string, feed: 'light' | 'dark' | null = null): Promise<PlanSection[]> {
  const out: PlanSection[] = [];
  for (const role of MIX_ROLES) {
    const rows = await prisma.templateSection.findMany({
      where: { type: role, template: { kit: { importStatus: 'COMPLETE' }, category: { notIn: ['header', 'footer', 'error', 'coming-soon', 'global-styles'] } } },
      select: { id: true, title: true, metadata: true, template: { select: { kit: { select: { name: true } } } } },
      take: 400,
    });
    const scored = rows
      .map((r) => {
        const m = (r.metadata ?? {}) as { confidence?: number; widgetCount?: number; summary?: string; features?: { tone?: string } };
        return { id: r.id, title: r.title ?? role, kitName: r.template.kit?.name ?? '', confidence: Number(m.confidence ?? 0.5), widgets: Number(m.widgetCount ?? 0), summary: `${r.title ?? ''} ${m.summary ?? ''}`, tone: m.features?.tone };
      })
      // skip near-empty or huge sections, and uncertain guesses
      .filter((r) => r.confidence >= 0.5 && r.widgets >= 2 && r.widgets <= 60)
      // relevance: business words in the kit name and in the section's own text
      .map((r) => ({ ...r, kitScore: scoreKit(r.kitName, profile) + Math.min(3, scoreKit(r.summary, profile)) + toneBonus(feed, r.tone), sameKit: r.kitName === baseKitName }));
    const best = pickBest(scored);
    if (best) out.push({ id: best.id, role, title: best.title, kitName: best.kitName });
  }
  return out;
}

export async function makePlan(project: Project, mode: PlanMode, chosenKitId?: string): Promise<SitePlan | null> {
  const profile = profileFromProject(project);
  // The client's photos (Social tab): mostly light or dark → kits and sections of that tone are preferred.
  const feed = mode === 'url' ? null : await feedTone(project.id).catch(() => null);
  const kits = await candidateKits(profile, feed);
  if (!kits.length) return null;
  const toneNote = feed ? ` Sections with ${feed} backgrounds are preferred, to match the client's photos.` : '';
  const toneKits = feed ? kits.filter((k) => k.tone === feed).map((k) => k.name) : [];

  let kit = kits[0];
  let reason = kit.nameScore >= 1 ? `Its name matches your business (${profile.industry || profile.mainService || 'your details'}).` : 'A well-structured kit from the library (no kit name matched your business closely).';
  let pages = defaultPages(profile);
  let aiUsed = false;

  // The user picked a kit: use it; AI only suggests pages.
  const chosen = chosenKitId ? await prisma.templateKit.findFirst({ where: { id: chosenKitId, importStatus: 'COMPLETE' }, select: { id: true, name: true, industry: true } }) : null;
  if (chosen) {
    const sections = mode === 'mix' ? await mixSections(profile, chosen.name, feed) : [];
    return { mode, kitId: chosen.id, kitName: chosen.name, reason: mode === 'mix' ? `You chose this kit. Header, footer, colours and fonts come from it; the page sections are the best matches from ${new Set(sections.map((s) => s.kitName)).size} kits.${toneNote}` : 'You chose this kit.', sections, pages, aiUsed: false, kitChosen: true };
  }

  const ai = await generateJson(KitChoice, `You help choose a website template kit for a small business.
Business: ${profile.businessName}${profile.industry ? `, industry: ${profile.industry}` : ''}${profile.mainService ? `, main service: ${profile.mainService}` : ''}.
${profile.description ? `Description: ${profile.description.slice(0, 400)}` : ''}
Kits (choose exactly one name from this list; prefer a kit made for this kind of business, else a general business/agency kit whose style suits it — never a kit for an unrelated industry): ${kits.map((k) => k.name).join(' | ')}${toneKits.length ? `\nThe client's own photos are mostly ${feed}. Kits with mostly ${feed} pages (prefer one of these when it suits the business equally well): ${toneKits.slice(0, 20).join(' | ')}` : ''}
Also suggest 2–5 extra pages this business needs (short names like About, Services, Menu, Booking, Gallery, Contact).
Answer as JSON: {"kit": "<exact kit name>", "reason": "<one short sentence for the business owner>", "pages": ["..."]}`, { timeoutMs: 20_000 }).catch(() => null);
  if (ai?.success && ai.data) {
    const hit = kits.find((k) => k.name.toLowerCase() === ai.data!.kit.toLowerCase().trim());
    if (hit) {
      kit = hit;
      reason = ai.data.reason.slice(0, 240);
      aiUsed = true;
    }
    const aiPages = (ai.data.pages ?? []).map((p) => p.trim().slice(0, 30)).filter((p) => p && !/^home$/i.test(p));
    if (aiPages.length) pages = [...new Set(aiPages)].slice(0, 5);
  }

  if (feed && kit.tone === feed) reason = `${reason} Its pages are mostly ${feed}, like the client's photos.`;
  const sections = mode === 'mix' ? await mixSections(profile, kit.name, feed) : [];
  if (mode === 'mix') reason = `${reason} Header, footer, colours and fonts come from this kit; the page sections are the best matches from ${new Set(sections.map((s) => s.kitName)).size} kits.${toneNote}`;
  return { mode, kitId: kit.id, kitName: kit.name, reason, sections, pages, aiUsed };
}

/** Validate a plan coming back from the browser before generating from it. */
const HEXV = z.string().regex(/^#[0-9a-f]{3,8}$/i);
export const PlanInput = z.object({
  mode: z.enum(['single', 'mix', 'url']),
  kitId: z.string().min(1).max(64),
  sections: z.array(z.object({ id: z.string().min(1).max(64), role: z.string().max(30) })).max(14).default([]),
  siteStyle: z.object({
    colors: z.object({ primary: HEXV.optional(), secondary: HEXV.optional(), text: HEXV.optional(), background: HEXV.optional() }).partial().default({}),
    fonts: z.object({ heading: z.string().regex(/^[\p{L}\p{N} \-]{1,60}$/u).optional(), body: z.string().regex(/^[\p{L}\p{N} \-]{1,60}$/u).optional() }).partial().default({}),
  }).optional(),
});

/** "Copy the structure of a website": parts → closest library sections, site colours/fonts, the site's own pages. */
export async function makeUrlPlan(project: Project, url: string): Promise<SitePlan | { error: string }> {
  const { fetchSite } = await import('../url-import/fetch-site');
  const { analyseSite, matchParts } = await import('../url-import/rebuild');
  const { extractStyle, toHex } = await import('../url-import/convert');
  const { menuLinks } = await import('../url-import/fetch-site');
  const profile = profileFromProject(project);
  const { html, cssTexts, base } = await fetchSite(url);
  const parts = analyseSite(html);
  if (parts.length < 2) return { error: "Couldn't find a page layout there. The site may build its content with JavaScript only; try another page." };
  const { picks, baseKitId, baseKitName } = await matchParts(parts, profile);
  if (!picks.length || !baseKitId) return { error: 'No matching sections in the library yet.' };
  const style = extractStyle(html, cssTexts);
  const colors = Object.fromEntries(Object.entries(style.colors).map(([k, v]) => [k, v ? toHex(v) ?? undefined : undefined]).filter(([, v]) => v));
  const sitePages = menuLinks(html, base, 6).map((l) => l.label).filter((l) => !/^home$/i.test(l));
  const kits = new Set(picks.map((p) => p.kitName)).size;
  return {
    mode: 'url',
    kitId: baseKitId,
    kitName: baseKitName ?? '',
    reason: `${base.hostname} has ${parts.length} parts; each is rebuilt with the closest section from your library (${kits} kit${kits === 1 ? '' : 's'}). Header, footer${Object.keys(colors).length ? '' : ', colours and fonts'} come from ${baseKitName}${Object.keys(colors).length ? `; colours and fonts follow ${base.hostname} unless you set your own brand` : ''}.`,
    sections: picks.map((p) => ({ id: p.id, role: p.role, title: p.title, kitName: p.kitName, matchedTo: p.matchedTo })),
    pages: sitePages.length ? [...new Set(sitePages)].slice(0, 5) : defaultPages(profile),
    aiUsed: false,
    siteStyle: { colors, fonts: style.fonts },
    sourceUrl: base.origin + base.pathname,
  };
}

/** All kits that can build a site, for the "choose a kit" list. */
export async function listPlanKits() {
  const kits = await prisma.templateKit.findMany({ where: { importStatus: 'COMPLETE', templates: { some: { category: 'home' } } }, select: { id: true, name: true, industry: true }, orderBy: { name: 'asc' } });
  return kits.map((k) => ({ id: k.id, name: k.name.replace(/\s*[-–|]?\s*Elementor( Pro)? Template Kit\s*$/i, '').replace(/\s*Template Kit\s*$/i, ''), industry: k.industry }));
}
