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
import { detailChanges, mergeDetails, otherImageHosts, placeSocialPhotos, profileSuggestions, restoreDetails, type CurrentDetails, type DetailChange, type SuggestionField } from './apply';
import { diffValues, undoChanges, type ValueChange } from './undo';
import { CaptionReading, captionPrompt, captionsForAi, profileFromReading } from './captions';
import { generateJson } from '../ai/router';
import { createSource, listSocial, lookOf, selectedPhotos } from './store';
import type { BrandColors, ColorSnapshot, ImportedProfile } from './types';

const str = (v: unknown) => (typeof v === 'string' ? v : '');

export function currentDetails(project: Pick<Project, 'description' | 'businessInfo'>): CurrentDetails {
  const info = (project.businessInfo as Record<string, unknown> | null) ?? {};
  const contact = (info.contact as Record<string, unknown> | null) ?? {};
  const social = (info.socialLinks as Record<string, unknown> | null) ?? {};
  const services = Array.isArray(info.services) ? info.services.filter((x): x is string => typeof x === 'string').join('\n') : '';
  return {
    description: project.description ?? '', services, email: str(contact.email), phone: str(contact.phone), website: str(info.website),
    instagram: str(social.instagram), tiktok: str(social.tiktok), linkedin: str(social.linkedin), facebook: str(social.facebook),
  };
}

/** Everything the Social tab shows. */
export async function socialOverview(project: Project) {
  const { sources, photos } = await listSocial(project.id);
  const { look, brand } = lookOf(photos);
  // Profiles: newest source first wins per field; links merge per platform.
  const profile: ImportedProfile = {};
  for (const s of [...sources].reverse()) {
    const p = { ...((s.profile as ImportedProfile | null) ?? {}) };
    // An Instagram import's username is its Instagram link.
    if (s.platform === 'instagram' && p.username && /^[\w.]{1,30}$/.test(p.username)) p.links = { instagram: `https://www.instagram.com/${p.username}/`, ...p.links };
    for (const [k, v] of Object.entries(p)) {
      if (k === 'links') profile.links = { ...(v as ImportedProfile['links']), ...profile.links };
      else if (v && !profile[k as keyof ImportedProfile]) (profile as Record<string, unknown>)[k] = v;
    }
  }
  return {
    sources: sources.map((s) => ({ id: s.id, platform: s.platform, method: s.method, handle: s.handle, createdAt: s.createdAt, photoCount: photos.filter((p) => p.sourceId === s.id).length })),
    photos: photos.map((p) => ({ id: p.id, sourceId: p.sourceId, width: p.width, height: p.height, caption: p.caption, takenAt: p.takenAt, selected: p.selected, colors: p.colors })),
    look,
    brand,
    suggestions: profileSuggestions(profile, currentDetails(project)),
    siteReady: Boolean((project.elementorData as { elements?: unknown[] } | null)?.elements?.length),
  };
}

const elementsOf = (data: unknown): EditorNode[] => ((data as { elements?: EditorNode[] } | null)?.elements ?? []);

/**
 * Put the ticked photos on the site: the home page and every added page, as one sequence, so the
 * best photos go to the first sections and are not repeated on every page. Shared header/footer
 * (and, on single-page sites, the first/last block when it is a header/footer) are left alone.
 */
export async function applyPhotosToSite(project: Project, opts: { replaceOwn?: boolean } = {}): Promise<{ replaced: number; photos: number; changes: ValueChange[] }> {
  const photos = await selectedPhotos(project.id);
  if (!photos.length) return { replaced: 0, photos: 0, changes: [] };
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
  if (!result.replaced) return { replaced: 0, photos: photos.length, changes: [] };
  const placed = all.map((s, i) => ({ ...s, node: result.nodes[i] }));
  const nodesOf = (page: number) => placed.filter((s) => s.page === page).map((s) => s.node);
  // What changed, for Undo: only these values are put back later.
  const changes = [
    ...diffValues(home, nodesOf(-1), 'home'),
    ...pages.flatMap((p, i) => diffValues(elementsOf(p.elementorData), nodesOf(i), p.id)),
  ];

  await prisma.$transaction([
    prisma.project.update({ where: { id: project.id }, data: { elementorData: { ...((project.elementorData as object | null) ?? {}), elements: nodesOf(-1) } as unknown as Prisma.InputJsonValue } }),
    ...pages.map((p, i) => prisma.projectPage.update({ where: { id: p.id }, data: { elementorData: { ...((p.elementorData as object | null) ?? {}), elements: nodesOf(i) } as unknown as Prisma.InputJsonValue } })),
  ]);
  return { replaced: result.replaced, photos: photos.length, changes };
}

/** Undo "Use photos": put back the pictures that were replaced, where nobody changed them since. */
export async function undoPhotos(project: Project, changes: ValueChange[]): Promise<{ undone: number; skipped: number }> {
  const byPage = new Map<string, ValueChange[]>();
  for (const c of changes) byPage.set(c.page, [...(byPage.get(c.page) ?? []), c]);
  const pageIds = [...byPage.keys()].filter((k) => k !== 'home');
  const pages = pageIds.length ? await prisma.projectPage.findMany({ where: { projectId: project.id, id: { in: pageIds } }, select: { id: true, elementorData: true } }) : [];
  let undone = 0;
  let skipped = 0;
  const writes: Prisma.PrismaPromise<unknown>[] = [];
  const home = byPage.get('home');
  if (home) {
    const r = undoChanges(elementsOf(project.elementorData), home);
    undone += r.undone; skipped += r.skipped;
    if (r.undone) writes.push(prisma.project.update({ where: { id: project.id }, data: { elementorData: { ...((project.elementorData as object | null) ?? {}), elements: r.tree } as unknown as Prisma.InputJsonValue } }));
  }
  for (const id of pageIds) {
    const page = pages.find((p) => p.id === id);
    const list = byPage.get(id)!;
    if (!page) { skipped += list.length; continue; } // page deleted since
    const r = undoChanges(elementsOf(page.elementorData), list);
    undone += r.undone; skipped += r.skipped;
    if (r.undone) writes.push(prisma.projectPage.update({ where: { id: page.id }, data: { elementorData: { ...((page.elementorData as object | null) ?? {}), elements: r.tree } as unknown as Prisma.InputJsonValue } }));
  }
  if (writes.length) await prisma.$transaction(writes);
  return { undone, skipped };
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

/** Accepted profile suggestions → business details (used by the AI and the page texts). Returns what changed, for Undo. */
export async function applyTexts(project: Project, accepted: { field: SuggestionField; value: string }[]): Promise<{ changes: DetailChange[] }> {
  const changes = detailChanges(currentDetails(project), accepted);
  const merged = mergeDetails((project.businessInfo as Record<string, unknown> | null) ?? {}, accepted);
  await prisma.project.update({
    where: { id: project.id },
    data: { businessInfo: merged.businessInfo as Prisma.InputJsonValue, ...(merged.description ? { description: merged.description } : {}) },
  });
  return { changes };
}

/** Undo "Save details" (fields edited since are kept). */
export async function restoreTexts(project: Project, changes: DetailChange[]): Promise<{ restored: number; skipped: number }> {
  const r = restoreDetails((project.businessInfo as Record<string, unknown> | null) ?? {}, currentDetails(project), changes);
  if (r.restored) {
    await prisma.project.update({
      where: { id: project.id },
      data: { businessInfo: r.businessInfo as Prisma.InputJsonValue, ...(r.description !== undefined ? { description: r.description } : {}) },
    });
  }
  return { restored: r.restored, skipped: r.skipped };
}

/**
 * Read the ticked photos' captions with AI (one request) → an import whose services and about
 * text show as suggestions. Says why when there is nothing to read or the AI failed.
 */
export async function readCaptions(project: Project): Promise<{ ok: true; services: number; about: boolean } | { ok: false; error: string; status?: number }> {
  const rows = await prisma.socialMedia.findMany({ where: { projectId: project.id, selected: true, caption: { not: null } }, orderBy: [{ takenAt: { sort: 'desc', nulls: 'last' } }], select: { caption: true }, take: 120 });
  const captions = captionsForAi(rows.map((r) => r.caption));
  if (captions.length < 2) return { ok: false, error: 'The ticked photos have too few captions to read. (Captions come with the Instagram export.)' };
  const ai = await generateJson(CaptionReading, captionPrompt(project.businessName, captions), { timeoutMs: 25_000 });
  if (!ai.success || !ai.data) return { ok: false, error: 'The AI could not read the captions right now (daily limit or no answer). Try again later.', status: 502 };
  const profile = profileFromReading(ai.data);
  if (!profile.services && !profile.bio) return { ok: false, error: 'The captions did not say clearly what the business offers.' };
  await createSource(project.id, { platform: 'instagram', method: 'captions', profile });
  return { ok: true, services: profile.services?.length ?? 0, about: Boolean(profile.bio) };
}
