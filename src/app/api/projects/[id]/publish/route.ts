/**
 * POST /api/projects/:id/publish  { status?: 'draft' | 'publish', importImages?: boolean }
 * Publishes the project's page to the user's WordPress site through the
 * SiteForge Connector plugin. The kit's colours/fonts are baked into the page
 * so it looks right whatever kit/theme the site uses.
 */
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireUser } from '@/lib/auth/server';
import { getWordPressConnection, recordDeployment, WordPressClient, WordPressError, EncryptionKeyMissingError } from '@/lib/wordpress';
import { UnsafeUrlError } from '@/lib/security/safe-url';
import { sameSite } from '@/lib/wordpress/client';
import { bakeGlobals } from '@/lib/generator/kit-style';
import { kitStylesForPublish } from '@/lib/preview/render';
import type { EditorNode } from '@/lib/editor/tree';
import { convertForms, hasForms } from '@/lib/forms/siteforge-form';
import { profileFromProject } from '@/lib/generator/v2';
import { HOME, asSiteParts } from '@/lib/pages/site';
import { getComposedPage, listPages } from '@/lib/pages/store';
import { hasOwnHeader, setNavMenus, siteMenuSlug } from '@/lib/pages/publish';
import { publishFonts } from '@/lib/fonts/server';
import { embedMediaForPublish } from '@/lib/social/store';

export const maxDuration = 120;

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireUser();
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;
  const body = await request.json().catch(() => ({}));

  const project = await prisma.project.findFirst({ where: { id, userId: auth.appUser.id } });
  if (!project) return NextResponse.json({ error: 'Project not found' }, { status: 404 });
  const pageSlug = typeof body?.page === 'string' ? body.page : HOME;
  const pages = await listPages(id);
  const pageInfo = pages.find((p) => p.slug === pageSlug);
  const composed = pageInfo ? await getComposedPage(project, pageSlug) : null;
  if (!pageInfo || !composed) return NextResponse.json({ error: 'Page not found' }, { status: 404 });
  // Multi-page sites: nav menus point at the WordPress menu SiteForge keeps for this project.
  const multi = pages.length > 1;
  const elements = multi ? setNavMenus(composed, siteMenuSlug(id)) : composed;
  if (!elements.length) return NextResponse.json({ error: 'No page yet. Generate the website first.' }, { status: 400 });

  try {
    const connection = await getWordPressConnection(auth.appUser.id);
    if (!connection) return NextResponse.json({ error: 'No WordPress site connected. Add it in Settings → WordPress first.' }, { status: 400 });

    const client = new WordPressClient(connection);
    const status = await client.connectorStatus();
    if (!status) {
      return NextResponse.json({ error: 'The SiteForge Connector plugin is not active on your WordPress site. Download it from Settings → WordPress and install it (Plugins → Add New → Upload).', code: 'connector_missing' }, { status: 409 });
    }
    if (!status.elementor) return NextResponse.json({ error: 'Elementor is not active on your WordPress site.' }, { status: 409 });

    const kitSettings = (project.kitSettings as Record<string, unknown> | null) ?? null;
    const profile = profileFromProject(project);
    // Kit forms that can't work on this site (Elementor Pro missing, demo Contact Form 7 ids…) become working SiteForge forms.
    const forms = convertForms(elements, { hasElementorPro: Boolean(status.elementorPro), services: profile.services });
    const pageElements = forms.elements as EditorNode[];
    const withForms = hasForms(pageElements);
    if (withForms && !status.forms) {
      return NextResponse.json({ error: 'This page has a form. Update the SiteForge Connector plugin on your WordPress site (Settings → WordPress → download, then Plugins → Add New → Upload → Replace) so forms can send messages.', code: 'connector_outdated' }, { status: 409 });
    }
    const bakedRefs = kitSettings ? pageElements.map((n) => bakeGlobals(n, kitSettings)) : pageElements;
    // The client's imported photos go along embedded; the connector saves them to the Media Library.
    const baked = await embedMediaForPublish(id, bakedRefs);
    // Only update a page we published earlier ON THIS SITE (the user may have switched sites).
    const siteHost = new URL(connection.siteUrl).host;
    const deployments = await prisma.deployment.findMany({ where: { projectId: id }, orderBy: { createdAt: 'desc' }, take: 50 });
    const slugOf = (d: { logs: unknown }) => ((d.logs as { slug?: string } | null)?.slug ?? HOME);
    const previous = deployments.find((d) => { try { return d.wordpressUrl && sameSite(d.wordpressUrl, connection.siteUrl) && slugOf(d) === pageSlug; } catch { return false; } });
    const wantPublish = body?.status === 'publish';
    // Uploaded brand fonts and the Amharic font travel with the page (connector 1.5+ saves them in the site).
    const pf = await publishFonts(project, baked);
    const fontsNeedUpdate = pf.fonts.length > 0 && !status.fonts;
    const result = await client.publishPage({
      id: previous?.pageId ? Number(previous.pageId) || undefined : undefined,
      title: pageSlug === HOME ? project.businessName : pageInfo.title,
      slug: pageSlug === HOME ? project.businessName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '').slice(0, 60) : pageSlug,
      // The page brings its own header/footer → hide the theme's (no double header).
      fullPage: Boolean(asSiteParts(project.siteParts)?.header.length) || hasOwnHeader(composed),
      status: wantPublish ? 'publish' : 'draft',
      elementorData: baked,
      importImages: body?.importImages !== false,
      // Form messages from this page go to the business email (else WordPress's admin email).
      notifyEmail: profile.contact?.email || '',
      // The kit's colours/fonts/theme styles, so the page doesn't take the WordPress site's own kit look.
      ...(kitSettings ? kitStylesForPublish(kitSettings, pf.families) : {}),
      ...(status.fonts ? { fonts: pf.fonts, fontCss: pf.fontCss } : {}),
    });
    await recordDeployment(id, result.id, result.link, pageSlug);
    if (result.status === 'publish' && pageSlug === HOME) await prisma.project.update({ where: { id }, data: { status: 'PUBLISHED' } });
    return NextResponse.json({ success: true, page: result, connector: { version: status.version, elementorPro: Boolean(status.elementorPro), ...(fontsNeedUpdate ? { fontsNeedUpdate: true } : {}) }, slug: pageSlug, forms: { onPage: withForms, converted: forms.converted, notifyEmail: profile.contact?.email || null } });
  } catch (error) {
    if (error instanceof WordPressError) return NextResponse.json({ error: error.message, code: error.code }, { status: 502 });
    if (error instanceof UnsafeUrlError) return NextResponse.json({ error: `That site address can't be used: ${error.message}` }, { status: 400 });
    if (error instanceof EncryptionKeyMissingError) return NextResponse.json({ error: 'Server is missing its encryption key; ask the admin to set ENCRYPTION_KEY.' }, { status: 503 });
    console.error('[publish] failed', error);
    return NextResponse.json({ error: 'Publishing failed. Try again in a minute.' }, { status: 500 });
  }
}
