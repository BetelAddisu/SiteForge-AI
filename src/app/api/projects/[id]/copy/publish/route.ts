/**
 * POST /api/projects/:id/copy/publish { page, status, keepScripts? }
 * Sends one exact-copy page to WordPress (Connector 1.4+), shown as captured.
 * Links between copied pages are filled in by WordPress; forms post to the plugin.
 * The original site's scripts are removed unless keepScripts is true (the user trusts that site).
 */
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getWordPressConnection, WordPressClient, WordPressError, EncryptionKeyMissingError } from '@/lib/wordpress';
import { UnsafeUrlError } from '@/lib/security/safe-url';
import { sameSite } from '@/lib/wordpress/client';
import { applyEdits, type SnapshotEdits } from '@/lib/snapshot/apply';
import { getCopyPage, listCopyPages, ownedProject } from '@/lib/snapshot/store';
import { profileFromProject } from '@/lib/generator/v2';

export const maxDuration = 120;

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const r = await ownedProject(id);
  if ('error' in r) return r.error;
  const body = await request.json().catch(() => ({}));
  const slug = typeof body?.page === 'string' ? body.page : '';
  const page = await getCopyPage(id, slug);
  if (!page) return NextResponse.json({ error: 'Page not found' }, { status: 404 });
  try {
    const connection = await getWordPressConnection(r.project.userId);
    if (!connection) return NextResponse.json({ error: 'No WordPress site connected. Add it in Settings → WordPress first.' }, { status: 400 });
    const client = new WordPressClient(connection);
    const status = await client.connectorStatus();
    if (!status?.rawPages) return NextResponse.json({ error: 'Update the SiteForge Connector plugin to 1.4 or newer (Settings → WordPress → download, then Plugins → Add New → Upload → Replace).', code: 'connector_outdated' }, { status: 409 });
    const pages = await listCopyPages(id);
    const html = applyEdits(page.html, (page.edits ?? {}) as SnapshotEdits, { mode: 'publish', pages: pages.map((p) => ({ slug: p.slug, sourceUrl: p.sourceUrl })), texts: page.texts as unknown as { id: number; text: string }[], linkFor: (s) => `{{SF_PAGE:${s}}}`, keepScripts: body?.keepScripts === true });
    const host = new URL(connection.siteUrl).host;
    const deployments = await prisma.deployment.findMany({ where: { projectId: id }, orderBy: { createdAt: 'desc' }, take: 50 });
    const prev = deployments.find((d) => { const l = d.logs as { slug?: string; kind?: string } | null; return l?.kind === 'copy' && l.slug === slug && sameSite(d.wordpressUrl, connection.siteUrl); });
    const profile = profileFromProject(r.project);
    const result = await client.saveRawPage({
      id: prev?.pageId ? Number(prev.pageId) || undefined : undefined,
      title: slug === '' ? r.project.businessName : page.title,
      slug: slug === '' ? r.project.businessName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '').slice(0, 60) : slug,
      status: body?.status === 'publish' ? 'publish' : 'draft',
      html, group: `sf${id.toLowerCase().replace(/[^a-z0-9]/g, '').slice(-12)}`, key: slug,
      notifyEmail: profile.contact?.email || '', copyAssets: true,
    });
    await prisma.deployment.create({ data: { projectId: id, wordpressUrl: result.link, pageId: String(result.id), status: 'COMPLETE', logs: { slug, kind: 'copy' } } });
    return NextResponse.json({ success: true, page: result });
  } catch (error) {
    if (error instanceof WordPressError) return NextResponse.json({ error: error.message, code: error.code }, { status: 502 });
    if (error instanceof UnsafeUrlError) return NextResponse.json({ error: `That site address can't be used: ${error.message}` }, { status: 400 });
    if (error instanceof EncryptionKeyMissingError) return NextResponse.json({ error: 'Server is missing its encryption key.' }, { status: 503 });
    console.error('[copy publish] failed', error);
    return NextResponse.json({ error: 'Publishing failed. Try again in a minute.' }, { status: 500 });
  }
}
