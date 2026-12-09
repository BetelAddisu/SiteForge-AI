/**
 * Social import use cases (what the API routes call): the Social tab's data, and the three
 * "use it" actions. Routes only check access and input; the logic lives here and in the pure
 * modules (apply.ts, aesthetic.ts).
 */
import { Prisma, type Project } from '@prisma/client';
import { prisma } from '../prisma';
import { applyBrandToSite } from '../brand/apply-site';
import { kitDemoHosts } from '../photos/demo-hosts';
import { brandOf } from '../brand/server';
import { asSiteParts, splitSiteParts } from '../pages/site';
import type { EditorNode } from '../editor/tree';
import { mergeDetails, otherImageHosts, placeSocialPhotos, profileSuggestions, type CurrentDetails, type SuggestionField } from './apply';
import { listSocial, lookOf, selectedPhotos } from './store';
import type { BrandColors, ColorSnapshot, ImportedProfile } from './types';

const str = (v: unknown) => (typeof v === 'string' ? v : '');

export function currentDetails(project: Pick<Project, 'description' | 'businessInfo'>): CurrentDetails {
  const info = (project.businessInfo as Record<string, unknown> | null) ?? {};
  const contact = (info.contact as Record<string, unknown> | null) ?? {};
  const social = (info.socialLinks as Record<string, unknown> | null) ?? {};
  return { description: project.description ?? '', email: str(contact.email), phone: str(contact.phone), website: str(info.website), instagram: str(social.instagram) };
}

/** Everything the Social tab shows. */
export async function socialOverview(project: Project) {
  const { sources, photos } = await listSocial(project.id);
  const { look, brand } = lookOf(photos);
  // Profiles: newest source first wins per field.
  const profile: ImportedProfile = {};
  let platform = 'upload';
  for (const s of [...sources].reverse()) {
    const p = (s.profile as ImportedProfile | null) ?? {};
    for (const [k, v] of Object.entries(p)) if (v && !profile[k as keyof ImportedProfile]) profile[k as keyof ImportedProfile] = v;
    if (s.platform !== 'upload' && platform === 'upload') platform = s.platform;
  }
  return {
    sources: sources.map((s) => ({ id: s.id, platform: s.platform, method: s.method, handle: s.handle, createdAt: s.createdAt, photoCount: photos.filter((p) => p.sourceId === s.id).length })),
    photos: photos.map((p) => ({ id: p.id, sourceId: p.sourceId, width: p.width, height: p.height, caption: p.caption, takenAt: p.takenAt, selected: p.selected, colors: p.colors })),
    look,
    brand,
    suggestions: profileSuggestions(profile, currentDetails(project), platform),
    siteReady: Boolean((project.elementorData as { elements?: unknown[] } | null)?.elements?.length),
  };
}

const elementsOf = (data: unknown): EditorNode[] => ((data as { elements?: EditorNode[] } | null)?.elements ?? []);

/**
 * Put the ticked photos on the site: the home page and every added page, as one sequence, so the
 * best photos go to the first sections and are not repeated on every page. Shared header/footer
 * (and, on single-page sites, the first/last block when it is a header/footer) are left alone.
 */
export async function applyPhotosToSite(project: Project, opts: { replaceOwn?: boolean } = {}): Promise<{ replaced: number; photos: number }> {
  const photos = await selectedPhotos(project.id);
  if (!photos.length) return { replaced: 0, photos: 0 };
  const pages = await prisma.projectPage.findMany({ where: { projectId: project.id }, orderBy: [{ position: 'asc' }, { createdAt: 'asc' }], select: { id: true, elementorData: true } });

  const home = elementsOf(project.elementorData);
  const shared = asSiteParts(project.siteParts);
  const homeEnds = shared ? { header: [] as EditorNode[], footer: [] as EditorNode[] } : splitSiteParts(home).parts;
  const roleOf = (n: EditorNode) => (homeEnds.header.includes(n) ? 'header' : homeEnds.footer.includes(n) ? 'footer' : undefined);

  const all: { node: EditorNode; role?: string; page: number }[] = [
    ...home.map((node) => ({ node, role: roleOf(node), page: -1 })),
    ...pages.flatMap((p, i) => elementsOf(p.elementorData).map((node) => ({ node, page: i }))),
  ];
  // Unless asked, only template demo pictures are replaced: find which of the site's picture hosts are the templates'.
  const candidates = opts.replaceOwn ? [] : otherImageHosts(all.filter((s) => !s.role).map((s) => s.node));
  const demoHosts = candidates.length ? await kitDemoHosts(candidates) : new Set<string>();
  const result = placeSocialPhotos(all, photos, project.businessName, { replaceOwn: opts.replaceOwn, demoHosts });
  if (!result.replaced) return { replaced: 0, photos: photos.length };
  const placed = all.map((s, i) => ({ ...s, node: result.nodes[i] }));
  const nodesOf = (page: number) => placed.filter((s) => s.page === page).map((s) => s.node);

  await prisma.$transaction([
    prisma.project.update({ where: { id: project.id }, data: { elementorData: { ...((project.elementorData as object | null) ?? {}), elements: nodesOf(-1) } as unknown as Prisma.InputJsonValue } }),
    ...pages.map((p, i) => prisma.projectPage.update({ where: { id: p.id }, data: { elementorData: { ...((p.elementorData as object | null) ?? {}), elements: nodesOf(i) } as unknown as Prisma.InputJsonValue } })),
  ]);
  return { replaced: result.replaced, photos: photos.length };
}

const HEX = /^#[0-9a-f]{6}$/i;
const hexOnly = <T extends string>(o: unknown, keys: readonly T[]): Partial<Record<T, string>> | null => {
  if (!o || typeof o !== 'object') return null;
  const out = Object.fromEntries(keys.filter((k) => HEX.test(String((o as Record<string, unknown>)[k] ?? ''))).map((k) => [k, (o as Record<string, string>)[k]]));
  return Object.keys(out).length ? (out as Partial<Record<T, string>>) : null;
};

export function colorSnapshot(project: Pick<Project, 'brandColors' | 'brand'>): ColorSnapshot {
  return {
    brandColors: hexOnly(project.brandColors, ['primary', 'secondary', 'accent', 'text'] as const),
    guideColors: hexOnly((project.brand as Record<string, unknown> | null)?.colors, ['primary', 'secondary', 'accent', 'dark', 'light'] as const),
  };
}

/** The stored brand guide JSON with its colours replaced (null = no colours of its own: they follow the site's). */
function guideWith(project: Project, colors: Partial<BrandColors> | null): Prisma.InputJsonValue {
  const raw = { ...((project.brand as Record<string, unknown> | null) ?? (brandOf(project) as unknown as Record<string, unknown>)) };
  if (colors) raw.colors = colors;
  else delete raw.colors;
  return { ...raw, updatedAt: new Date().toISOString() } as Prisma.InputJsonValue;
}

/**
 * Feed colours → brand guide colours, and onto the site when it exists, in one transaction.
 * Returns what was there before so the Social tab can undo it exactly.
 */
export async function applyColors(project: Project, colors: BrandColors): Promise<{ siteUpdated: boolean; previous: ColorSnapshot }> {
  const previous = colorSnapshot(project);
  const r = await applyBrandToSite(project, {
    colors: { primary: colors.primary, secondary: colors.secondary, accent: colors.accent, text: colors.dark },
    alsoSave: { brand: guideWith(project, colors) },
  });
  if (!r.ok) throw new Error(r.error);
  return { siteUpdated: r.coloursApplied, previous };
}

/** Undo "Use these colours": put back the snapshot (no brand colours before → back to the kit's own colours). */
export async function restoreColors(project: Project, previous: ColorSnapshot): Promise<{ siteUpdated: boolean }> {
  const r = await applyBrandToSite(project, {
    colors: previous.brandColors,
    alsoSave: { brand: guideWith(project, previous.guideColors) },
  });
  if (!r.ok) throw new Error(r.error);
  return { siteUpdated: r.coloursApplied };
}

/** Accepted profile suggestions → business details (used by the AI and the page texts). */
export async function applyTexts(project: Project, accepted: { field: SuggestionField; value: string }[]): Promise<void> {
  const merged = mergeDetails((project.businessInfo as Record<string, unknown> | null) ?? {}, accepted);
  await prisma.project.update({
    where: { id: project.id },
    data: { businessInfo: merged.businessInfo as Prisma.InputJsonValue, ...(merged.description ? { description: merged.description } : {}) },
  });
}
