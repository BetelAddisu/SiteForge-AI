/**
 * Multi-page sites: database access (server only). See site.ts for the model.
 */
import type { Prisma, Project } from '@prisma/client';
import { prisma } from '../prisma';
import type { EditorNode } from '../editor/tree';
import { FOOTER, HEADER, HOME, asSiteParts, composePage, splitSiteParts, uniqueSlug, type PageInfo, type SiteParts } from './site';

type ProjectLike = Pick<Project, 'id' | 'elementorData' | 'siteParts'>;
const elementsOf = (data: unknown): EditorNode[] => {
  const d = data as { elements?: unknown } | unknown[] | null;
  if (Array.isArray(d)) return d as EditorNode[];
  return Array.isArray((d as { elements?: unknown })?.elements) ? ((d as { elements: EditorNode[] }).elements) : [];
};

export async function listPages(projectId: string): Promise<PageInfo[]> {
  const rows = await prisma.projectPage.findMany({ where: { projectId }, orderBy: [{ position: 'asc' }, { createdAt: 'asc' }], select: { slug: true, title: true } });
  return [{ slug: HOME, title: 'Home' }, ...rows];
}

/** Elements stored for a page (without shared header/footer), or null if the page doesn't exist. */
export async function getPageElements(project: ProjectLike, slug: string): Promise<EditorNode[] | null> {
  if (slug === HOME) return elementsOf(project.elementorData);
  const parts = asSiteParts(project.siteParts);
  if (slug === HEADER) return parts?.header ?? null;
  if (slug === FOOTER) return parts?.footer ?? null;
  const row = await prisma.projectPage.findUnique({ where: { projectId_slug: { projectId: project.id, slug } }, select: { elementorData: true } });
  return row ? elementsOf(row.elementorData) : null;
}

/** The full page a visitor sees. */
export async function getComposedPage(project: ProjectLike, slug: string): Promise<EditorNode[] | null> {
  const body = await getPageElements(project, slug);
  if (body === null || slug === HEADER || slug === FOOTER) return body;
  return composePage(body, asSiteParts(project.siteParts));
}

export async function savePageElements(project: ProjectLike, slug: string, elements: EditorNode[], meta: Record<string, unknown> = {}): Promise<boolean> {
  if (slug === HOME) {
    // An editor opened before the header/footer became shared still holds them: drop those blocks.
    const parts = asSiteParts(project.siteParts);
    if (parts) {
      const shared = new Set([...parts.header, ...parts.footer].map((n) => n.id));
      elements = elements.filter((n) => !shared.has(n.id));
    }
    const prev = (project.elementorData as Record<string, unknown> | null) ?? {};
    await prisma.project.update({ where: { id: project.id }, data: { elementorData: { ...prev, ...meta, elements } as unknown as Prisma.InputJsonValue, status: 'PREVIEW' } });
    return true;
  }
  if (slug === HEADER || slug === FOOTER) {
    const parts = asSiteParts(project.siteParts) ?? { header: [], footer: [] };
    const next: SiteParts = slug === HEADER ? { ...parts, header: elements } : { ...parts, footer: elements };
    await prisma.project.update({ where: { id: project.id }, data: { siteParts: next as unknown as Prisma.InputJsonValue } });
    return true;
  }
  const r = await prisma.projectPage.updateMany({ where: { projectId: project.id, slug }, data: { elementorData: { version: '0.4', elements } as unknown as Prisma.InputJsonValue } });
  return r.count > 0;
}

/**
 * Turn a single-page project into a multi-page one: move the home page's
 * header and footer into the shared site parts (once).
 */
export async function ensureSiteParts(project: ProjectLike): Promise<SiteParts> {
  const existing = asSiteParts(project.siteParts);
  if (existing) return existing;
  const { parts, body } = splitSiteParts(elementsOf(project.elementorData));
  const prev = (project.elementorData as Record<string, unknown> | null) ?? {};
  await prisma.project.update({
    where: { id: project.id },
    data: { siteParts: parts as unknown as Prisma.InputJsonValue, elementorData: { ...prev, elements: body } as unknown as Prisma.InputJsonValue },
  });
  return parts;
}

export async function createPage(project: ProjectLike, input: { title: string; elements?: EditorNode[]; slug?: string }): Promise<PageInfo> {
  await ensureSiteParts(project);
  const pages = await listPages(project.id);
  const slug = uniqueSlug(input.slug || input.title, pages.map((p) => p.slug));
  const title = input.title.trim().slice(0, 60) || 'New page';
  const data = (sl: string) => ({ projectId: project.id, slug: sl, title, position: pages.length, elementorData: { version: '0.4', elements: (input.elements ?? []) as unknown as Prisma.InputJsonValue } as Prisma.InputJsonValue });
  try {
    await prisma.projectPage.create({ data: data(slug) });
    return { slug, title };
  } catch {
    // Two "Add page" clicks at once can pick the same slug: take the next free one.
    const again = uniqueSlug(input.slug || input.title, (await listPages(project.id)).map((p) => p.slug));
    await prisma.projectPage.create({ data: data(again) });
    return { slug: again, title };
  }
}

export async function renamePage(projectId: string, slug: string, title: string): Promise<boolean> {
  const r = await prisma.projectPage.updateMany({ where: { projectId, slug }, data: { title: title.trim().slice(0, 60) || 'Page' } });
  return r.count > 0;
}

export async function deletePage(projectId: string, slug: string): Promise<boolean> {
  const r = await prisma.projectPage.deleteMany({ where: { projectId, slug } });
  return r.count > 0;
}

export async function reorderPages(projectId: string, slugs: string[]): Promise<void> {
  await prisma.$transaction(slugs.filter((s) => s !== HOME).map((slug, i) => prisma.projectPage.updateMany({ where: { projectId, slug }, data: { position: i + 1 } })));
}
