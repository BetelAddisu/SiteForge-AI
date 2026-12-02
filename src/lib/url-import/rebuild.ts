/**
 * "Rebuild with my templates": read a website's structure (its parts, in order,
 * with layout labels) and pick, for each part, the closest section from the
 * library. Header, footer, colours and fonts come from one base kit (the kit
 * most of the picks come from), so the result looks like one design.
 */
import { prisma } from '../prisma';
import { htmlToSections } from './convert';
import { featureMatch, sectionFeatures, type SectionFeatures } from '../library/features';
import { scoreKit } from '../generator/v2';
import type { BusinessProfile } from '../generator/fill';

export interface SitePart {
  role: string;
  features: SectionFeatures;
  /** Short description for the plan, e.g. "image right · dark". */
  describe: string;
}

export interface RebuildPick {
  id: string;
  role: string;
  title: string;
  kitId: string;
  kitName: string;
  /** What it was matched to. */
  matchedTo: string;
}

export function describeFeatures(f: Partial<SectionFeatures>): string {
  const bits: string[] = [];
  if (f.cards) bits.push(`${f.cards} cards`);
  else if (f.columns && f.columns > 1) bits.push(`${f.columns} columns`);
  if (f.imageSide && f.imageSide !== 'none') bits.push(`image ${f.imageSide}`);
  if (f.hasForm) bits.push('form');
  if (f.hasSlider) bits.push('slider');
  if (f.tone === 'dark' || f.tone === 'image') bits.push(f.tone === 'dark' ? 'dark' : 'photo background');
  return bits.join(' · ') || 'simple';
}

/** The site's parts (without header/footer: those come from the base kit). */
/** Parts the classifier couldn't name get a likely type from their layout. */
export function guessRole(role: string, f: SectionFeatures): string {
  if (role !== 'other') return role;
  if (f.hasForm) return 'contact';
  if (f.cards >= 3) return 'services';
  if (f.imageSide !== 'none') return 'about';
  if (f.columns >= 3) return 'features';
  if (f.hasButton) return 'cta';
  return 'about';
}

export function analyseSite(html: string): SitePart[] {
  return htmlToSections(html)
    .filter((s) => s.role !== 'header' && s.role !== 'footer')
    .slice(0, 12)
    .map((s) => {
      const features = sectionFeatures(s.node);
      return { role: guessRole(s.role, features), features, describe: describeFeatures(features) };
    });
}

type Candidate = { id: string; title: string; kitId: string; kitName: string; confidence: number; widgets: number; features: Partial<SectionFeatures> };

async function candidates(role: string): Promise<Candidate[]> {
  const rows = await prisma.templateSection.findMany({
    where: { type: role, template: { kit: { importStatus: 'COMPLETE' }, category: { notIn: ['header', 'footer', 'error', 'coming-soon', 'global-styles'] } } },
    select: { id: true, title: true, metadata: true, template: { select: { kit: { select: { id: true, name: true } } } } },
    take: 500,
  });
  return rows
    .map((r) => {
      const m = (r.metadata ?? {}) as { confidence?: number; widgetCount?: number; features?: Partial<SectionFeatures> };
      return { id: r.id, title: r.title ?? role, kitId: r.template.kit?.id ?? '', kitName: r.template.kit?.name ?? '', confidence: Number(m.confidence ?? 0.5), widgets: Number(m.widgetCount ?? 0), features: m.features ?? {} };
    })
    .filter((c) => c.kitId && c.widgets >= 2 && c.widgets <= 70);
}

/**
 * Pick a library section for every part. Sections from the same kit as the
 * earlier picks get a bonus, so most of the page comes from 1–2 kits.
 */
export async function matchParts(parts: SitePart[], profile: BusinessProfile): Promise<{ picks: RebuildPick[]; baseKitId: string | null; baseKitName: string | null }> {
  const cache = new Map<string, Candidate[]>();
  const kitCount = new Map<string, number>();
  const used = new Set<string>();
  const usedTitles = new Set<string>();
  const picks: RebuildPick[] = [];
  for (const part of parts) {
    if (!cache.has(part.role)) cache.set(part.role, await candidates(part.role));
    let pool = cache.get(part.role)!;
    if (!pool.length && part.role !== 'other') {
      if (!cache.has('other')) cache.set('other', await candidates('other'));
      pool = cache.get('other')!;
    }
    let best: Candidate | null = null;
    let bestScore = -Infinity;
    for (const c of pool) {
      if (used.has(c.id) || usedTitles.has(c.title.trim().toLowerCase())) continue;
      const labelled = Object.keys(c.features).length > 0;
      const score = (labelled ? featureMatch(part.features, c.features) : -1) + c.confidence * 2 + Math.min(2, scoreKit(c.kitName, profile)) * 0.5 + (kitCount.get(c.kitId) ?? 0) * 1.2 + Math.random() * 0.3;
      if (score > bestScore) { best = c; bestScore = score; }
    }
    if (!best) continue;
    used.add(best.id);
    usedTitles.add(best.title.trim().toLowerCase());
    kitCount.set(best.kitId, (kitCount.get(best.kitId) ?? 0) + 1);
    picks.push({ id: best.id, role: part.role, title: best.title, kitId: best.kitId, kitName: best.kitName, matchedTo: part.describe });
  }
  const base = [...kitCount.entries()].sort((a, b) => b[1] - a[1])[0];
  return { picks, baseKitId: base?.[0] ?? null, baseKitName: picks.find((p) => p.kitId === base?.[0])?.kitName ?? null };
}
