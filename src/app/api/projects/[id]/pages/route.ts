/**
 * /api/projects/:id/pages — the pages of a multi-page site.
 *  GET                               list (Home first)
 *  POST   { title, start }           add a page; start = 'kit' | 'blank' | 'contact' | 'booking'
 *  PATCH  { slug, title } | { order } rename / reorder
 *  DELETE ?slug=…                    remove a page (not Home)
 */
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireUser } from '@/lib/auth/server';
import { withUsage } from '@/lib/usage/guard';
import type { EditorNode } from '@/lib/editor/tree';
import { HOME, PAGE_SUGGESTIONS, slugify } from '@/lib/pages/site';
import { createPage, deletePage, listPages, renamePage, reorderPages } from '@/lib/pages/store';
import { formSection } from '@/lib/forms/siteforge-form';
import { buildKitPage, profileFromProject } from '@/lib/generator/v2';

async function owned(id: string) {
  const auth = await requireUser();
  if (auth instanceof NextResponse) return { error: auth };
  const project = await prisma.project.findFirst({ where: { id, userId: auth.appUser.id } });
  if (!project) return { error: NextResponse.json({ error: 'Project not found' }, { status: 404 }) };
  return { project, auth };
}

const MAX_PAGES = 12;
const rid = () => Math.floor(Math.random() * 0xfffffff).toString(16).padStart(7, '0');
const titleBlock = (title: string): EditorNode => ({
  id: rid(), elType: 'container', settings: { content_width: 'boxed', padding: { unit: 'px', top: '80', right: '20', bottom: '40', left: '20', isLinked: false } },
  elements: [{ id: rid(), elType: 'widget', widgetType: 'heading', settings: { title, header_size: 'h1', align: 'center' } }],
});

export const maxDuration = 300; // big kit pages + AI text can take over a minute (library import uses 300 too)

export async function GET(_r: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const r = await owned(id);
  if (r.error) return r.error;
  const [pages, rows, deployments] = await Promise.all([
    listPages(id),
    prisma.projectPage.findMany({ where: { projectId: id }, select: { slug: true, updatedAt: true } }),
    prisma.deployment.findMany({ where: { projectId: id }, orderBy: { createdAt: 'desc' }, select: { logs: true, createdAt: true } }),
  ]);
  // Publish tab: when each page was last sent, and whether it changed since.
  const lastSent = new Map<string, Date>();
  for (const d of deployments) { const slug = (d.logs as { slug?: string } | null)?.slug ?? HOME; if (!lastSent.has(slug)) lastSent.set(slug, d.createdAt); }
  const edited = new Map<string, Date>([[HOME, r.project.updatedAt], ...rows.map((x) => [x.slug, x.updatedAt] as [string, Date])]);
  return NextResponse.json({
    pages: pages.map((p) => {
      const sent = lastSent.get(p.slug);
      const changed = edited.get(p.slug);
      return { ...p, lastSent: sent?.toISOString() ?? null, editedSinceSent: !sent || Boolean(changed && changed.getTime() > sent.getTime() + 5000) };
    }),
    suggestions: PAGE_SUGGESTIONS.map((s) => s.title),
  });
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const r = await owned(id);
  if (r.error) return r.error;
  const body = await request.json().catch(() => ({}));
  const title = String(body?.title ?? '').trim().slice(0, 60);
  if (!title) return NextResponse.json({ error: 'Give the page a name.' }, { status: 400 });
  if ((await listPages(id)).length >= MAX_PAGES) return NextResponse.json({ error: `A site can have up to ${MAX_PAGES} pages for now.` }, { status: 400 });

  const start = ['kit', 'blank', 'contact', 'booking'].includes(body?.start) ? body.start : 'kit';
  const build = async () => {
    const profile = profileFromProject(r.project);
    let elements: EditorNode[] | null = null;
    let note: string | undefined;
    if (start === 'kit') {
      const match = PAGE_SUGGESTIONS.find((s) => s.kinds.test(title))?.kinds ?? new RegExp(slugify(title).replace(/-/g, '.?') || 'x^', 'i');
      elements = await buildKitPage(r.project, title, match, { photos: body?.photos !== false });
      if (!elements) note = 'The kit has no page like this, so it starts with a title. Add sections from the library.';
    }
    if (!elements) {
      elements = [titleBlock(title)];
      const booking = start === 'booking' || (start === 'kit' && /book|appointment|reserv/i.test(title));
      const contact = start === 'contact' || (start === 'kit' && /contact/i.test(title));
      if (booking) elements.push(formSection('booking', { businessName: profile.businessName, services: profile.services }) as EditorNode);
      else if (contact) elements.push(formSection('contact', { businessName: profile.businessName }) as EditorNode);
    }
    const page = await createPage(r.project, { title, elements });
    return NextResponse.json({ page, note });
  };
  // Building a page from a kit counts against the daily page limit; a blank or form page doesn't.
  return start === 'kit' ? withUsage(r.auth!, 'page', build) : build();
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const r = await owned(id);
  if (r.error) return r.error;
  const body = await request.json().catch(() => ({}));
  if (Array.isArray(body?.order)) {
    await reorderPages(id, body.order.map(String));
    return NextResponse.json({ pages: await listPages(id) });
  }
  if (typeof body?.slug !== 'string' || typeof body?.title !== 'string' || body.slug === HOME) return NextResponse.json({ error: 'slug and title required (Home cannot be renamed)' }, { status: 400 });
  if (!(await renamePage(id, body.slug, body.title))) return NextResponse.json({ error: 'Page not found' }, { status: 404 });
  return NextResponse.json({ pages: await listPages(id) });
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const r = await owned(id);
  if (r.error) return r.error;
  const slug = new URL(request.url).searchParams.get('slug') ?? '';
  if (!slug || slug === HOME) return NextResponse.json({ error: 'Home cannot be removed.' }, { status: 400 });
  if (!(await deletePage(id, slug))) return NextResponse.json({ error: 'Page not found' }, { status: 404 });
  return NextResponse.json({ pages: await listPages(id) });
}
