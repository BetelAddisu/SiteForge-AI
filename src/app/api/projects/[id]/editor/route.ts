/**
 * GET/PUT /api/projects/:id/editor?page=<slug>
 * Load/save one page of the project for the editor. No page = home page.
 * "__header" / "__footer" are the header and footer shared by all pages.
 */
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireUser } from '@/lib/auth/server';
import { validateElementorJson, type ElementorNode } from '@/lib/elementor/parser';
import type { EditorNode } from '@/lib/editor/tree';
import { FOOTER, HEADER, HOME, asSiteParts, buildMenu } from '@/lib/pages/site';
import { getPageElements, listPages, savePageElements } from '@/lib/pages/store';
import { brandFontLinks } from '@/lib/fonts/server';

async function load(id: string) {
  const auth = await requireUser();
  if (auth instanceof NextResponse) return { error: auth };
  const project = await prisma.project.findFirst({ where: { id, userId: auth.appUser.id } });
  if (!project) return { error: NextResponse.json({ error: 'Project not found' }, { status: 404 }) };
  return { project };
}

const pageParam = (request: Request) => new URL(request.url).searchParams.get('page') ?? HOME;

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const r = await load(id);
    if (r.error) return r.error;
    const { project } = r;
    const slug = pageParam(request);
    const elements = await getPageElements(project, slug);
    if (elements === null) return NextResponse.json({ error: 'Page not found' }, { status: 404 });
    const pages = await listPages(project.id);
    const parts = asSiteParts(project.siteParts);
    const raw = (project.elementorData as Record<string, unknown> | null) ?? {};
    const isShared = slug === HEADER || slug === FOOTER;
    return NextResponse.json({
      elementorData: { version: (raw.version as string) || '0.4', elements, templateId: raw.templateId ?? null, templateName: raw.templateName ?? null },
      project: { id: project.id, businessName: project.businessName, status: project.status },
      page: { slug, title: slug === HEADER ? 'Header (all pages)' : slug === FOOTER ? 'Footer (all pages)' : pages.find((p) => p.slug === slug)?.title ?? 'Page' },
      pages,
      hasSharedParts: Boolean(parts),
      // Shared header/footer shown around the page on the canvas (edited separately).
      frame: parts && !isShared ? { before: parts.header, after: parts.footer } : null,
      menu: pages.length > 1 ? buildMenu(pages, slug, () => '#') : null,
      renderOptions: {
        title: project.businessName,
        brandTokens: project.brandTokens ?? undefined,
        globalKitPageSettings: project.kitSettings ?? undefined,
        fontFiles: brandFontLinks(project),
      },
    });
  } catch (error) {
    console.error('Error getting project for editor:', error);
    return NextResponse.json({ error: 'Failed to load project' }, { status: 500 });
  }
}

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const r = await load(id);
    if (r.error) return r.error;
    const body = await request.json().catch(() => null);
    const raw = body?.elementorData;
    const elements = Array.isArray(raw) ? raw : raw?.elements;
    if (!Array.isArray(elements)) return NextResponse.json({ error: 'Missing elementor data' }, { status: 400 });
    if (!validateElementorJson(elements as ElementorNode[])) {
      return NextResponse.json({ error: 'Invalid Elementor structure', details: 'Elements must be a valid array of Elementor nodes with id and elType fields' }, { status: 400 });
    }
    const slug = pageParam(request);
    const ok = await savePageElements(r.project, slug, elements as EditorNode[], slug === HOME && raw?.version ? { version: raw.version } : {});
    if (!ok) return NextResponse.json({ error: 'Page not found' }, { status: 404 });
    return NextResponse.json({ success: true, message: 'Changes saved successfully' });
  } catch (error) {
    console.error('Error saving editor changes:', error);
    return NextResponse.json({ error: 'Failed to save changes' }, { status: 500 });
  }
}
