/**
 * Social import use cases (what the API routes call): the Social tab's data, and the three
 * "use it" actions. Routes only check access and input; the logic lives here and in the pure
 * modules (apply.ts, aesthetic.ts).
 */
import { Prisma, type Project } from '@prisma/client';
import { prisma } from '../prisma';
import { applyBrandToSite } from '../brand/apply-site';
import { brandOf } from '../brand/server';
import { asSiteParts, splitSiteParts } from '../pages/site';
import type { EditorNode } from '../editor/tree';
import { mergeDetails, placeSocialPhotos, profileSuggestions, type CurrentDetails, type SuggestionField } from './apply';
import { listSocial, lookOf, selectedPhotos } from './store';
import type { BrandColors, ImportedProfile } from './types';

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
export async function applyPhotosToSite(project: Project): Promise<{ replaced: number; photos: number }> {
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
  const result = placeSocialPhotos(all, photos, project.businessName);
  if (!result.replaced) return { replaced: 0, photos: photos.length };
  const placed = all.map((s, i) => ({ ...s, node: result.nodes[i] }));
  const nodesOf = (page: number) => placed.filter((s) => s.page === page).map((s) => s.node);

  await prisma.$transaction([
    prisma.project.update({ where: { id: project.id }, data: { elementorData: { ...((project.elementorData as object | null) ?? {}), elements: nodesOf(-1) } as unknown as Prisma.InputJsonValue } }),
    ...pages.map((p, i) => prisma.projectPage.update({ where: { id: p.id }, data: { elementorData: { ...((p.elementorData as object | null) ?? {}), elements: nodesOf(i) } as unknown as Prisma.InputJsonValue } })),
  ]);
  return { replaced: result.replaced, photos: photos.length };
}

/** Feed colours → brand guide colours, and onto the site when it exists. */
export async function applyColors(project: Project, colors: BrandColors): Promise<{ siteUpdated: boolean }> {
  const brand = brandOf(project);
  await prisma.project.update({ where: { id: project.id }, data: { brand: { ...brand, colors, updatedAt: new Date().toISOString() } as unknown as Prisma.InputJsonValue } });
  const fresh = await prisma.project.findUniqueOrThrow({ where: { id: project.id } });
  const r = await applyBrandToSite(fresh, { colors: { primary: colors.primary, secondary: colors.secondary, accent: colors.accent, text: colors.dark } });
  return { siteUpdated: r.ok && r.coloursApplied };
}

/** Accepted profile suggestions → business details (used by the AI and the page texts). */
export async function applyTexts(project: Project, accepted: { field: SuggestionField; value: string }[]): Promise<void> {
  const merged = mergeDetails((project.businessInfo as Record<string, unknown> | null) ?? {}, accepted);
  await prisma.project.update({
    where: { id: project.id },
    data: { businessInfo: merged.businessInfo as Prisma.InputJsonValue, ...(merged.description ? { description: merged.description } : {}) },
  });
}
