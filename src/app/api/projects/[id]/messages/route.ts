/**
 * GET /api/projects/:id/messages
 * Form messages (contact, booking, newsletter) sent on this project's
 * published WordPress pages. They are stored on the WordPress site by the
 * SiteForge Connector; we read them through its REST route.
 */
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireUser } from '@/lib/auth/server';
import { sameSite } from '@/lib/wordpress/client';
import { getWordPressConnection, WordPressClient, WordPressError, EncryptionKeyMissingError } from '@/lib/wordpress';
import { UnsafeUrlError } from '@/lib/security/safe-url';

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireUser();
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;
  const project = await prisma.project.findFirst({ where: { id, userId: auth.appUser.id }, select: { id: true } });
  if (!project) return NextResponse.json({ error: 'Project not found' }, { status: 404 });

  try {
    const connection = await getWordPressConnection(auth.appUser.id);
    if (!connection) return NextResponse.json({ messages: [], note: 'Connect your WordPress site in Settings to receive form messages.' });
    const host = new URL(connection.siteUrl).host;
    const deployments = await prisma.deployment.findMany({ where: { projectId: id }, select: { pageId: true, wordpressUrl: true } });
    const pageIds = new Set(deployments.filter((d) => { return sameSite(d.wordpressUrl, connection.siteUrl); }).map((d) => Number(d.pageId)).filter(Boolean));
    if (!pageIds.size) return NextResponse.json({ messages: [], note: 'Publish this site to WordPress first; messages sent on it will show here.' });

    const client = new WordPressClient(connection);
    const status = await client.connectorStatus();
    if (!status?.forms) return NextResponse.json({ messages: [], note: 'Update the SiteForge Connector plugin on your WordPress site to receive form messages.' });
    const all = await client.entries(100);
    return NextResponse.json({ messages: all.filter((e) => pageIds.has(e.page?.id)), site: connection.siteUrl });
  } catch (error) {
    if (error instanceof WordPressError) return NextResponse.json({ error: error.message }, { status: 502 });
    if (error instanceof UnsafeUrlError) return NextResponse.json({ error: error.message }, { status: 400 });
    if (error instanceof EncryptionKeyMissingError) return NextResponse.json({ error: 'Server is missing its encryption key.' }, { status: 503 });
    console.error('[messages] failed', error);
    return NextResponse.json({ error: 'Could not load messages. Try again in a minute.' }, { status: 500 });
  }
}
