/**
 * POST /api/projects/:id/publish-menu
 * After the pages are published: create/update this project's WordPress menu
 * (in page order) so the nav menus on every page link to the real pages.
 */
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireUser } from '@/lib/auth/server';
import { getWordPressConnection, WordPressClient, WordPressError } from '@/lib/wordpress';
import { listPages } from '@/lib/pages/store';
import { siteMenuSlug } from '@/lib/pages/publish';
import { sameSite } from '@/lib/wordpress/client';

export async function POST(_r: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireUser();
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;
  const project = await prisma.project.findFirst({ where: { id, userId: auth.appUser.id }, select: { id: true, businessName: true } });
  if (!project) return NextResponse.json({ error: 'Project not found' }, { status: 404 });
  try {
    const connection = await getWordPressConnection(auth.appUser.id);
    if (!connection) return NextResponse.json({ error: 'No WordPress site connected.' }, { status: 400 });
    const client = new WordPressClient(connection);
    const status = await client.connectorStatus();
    if (!status?.menus) return NextResponse.json({ error: 'Update the SiteForge Connector plugin (1.2 or newer) so SiteForge can build the site menu.', code: 'connector_outdated' }, { status: 409 });
    const host = new URL(connection.siteUrl).host;
    const deployments = await prisma.deployment.findMany({ where: { projectId: id }, orderBy: { createdAt: 'desc' } });
    const latest = new Map<string, number>();
    for (const d of deployments) {
      if (!sameSite(d.wordpressUrl, connection.siteUrl)) continue;
      const slug = (d.logs as { slug?: string } | null)?.slug ?? '';
      if (!latest.has(slug) && Number(d.pageId)) latest.set(slug, Number(d.pageId));
    }
    const pages = await listPages(id);
    const items = pages.filter((p) => latest.has(p.slug)).map((p) => ({ pageId: latest.get(p.slug)!, title: p.title }));
    if (!items.length) return NextResponse.json({ error: 'Publish the pages first.' }, { status: 400 });
    const menu = await client.saveMenu({ slug: siteMenuSlug(id), name: `${project.businessName} (SiteForge)`, items });
    return NextResponse.json({ success: true, menu, missing: pages.filter((p) => !latest.has(p.slug)).map((p) => p.title) });
  } catch (error) {
    if (error instanceof WordPressError) return NextResponse.json({ error: error.message }, { status: 502 });
    console.error('[publish-menu] failed', error);
    return NextResponse.json({ error: 'Could not update the menu. Try again in a minute.' }, { status: 500 });
  }
}
