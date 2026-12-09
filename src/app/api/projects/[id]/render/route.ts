import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { createServerSupabaseClient } from '@/lib/database/server-supabase';
import { renderElementorToHtml, type ElementorNode } from '@/lib/preview/render';
import { HOME, buildMenu } from '@/lib/pages/site';
import { getComposedPage, listPages } from '@/lib/pages/store';
import { previewFonts } from '@/lib/fonts/server';
import { embedMedia } from '@/lib/social/store';

/**
 * Renders a project's actual generated Elementor content as a live HTML
 * page. This is what "preview" should mean - the Preview tab embeds this
 * in an <iframe>, replacing the old fake previewImage <img> that pointed
 * at a URL that never existed.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const supabase = await createServerSupabaseClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();

    if (authError || !user) {
      return new NextResponse('Unauthorized', { status: 401 });
    }

    const appUser = await prisma.user.findUnique({ where: { supabaseId: user.id } });
    if (!appUser) {
      return new NextResponse('User not found', { status: 404 });
    }

    const project = await prisma.project.findFirst({
      where: { id, userId: appUser.id },
    });

    if (!project) {
      return new NextResponse('Project not found', { status: 404 });
    }

    const url = new URL(request.url);
    const slug = url.searchParams.get('page') ?? HOME;
    const stored = await getComposedPage(project, slug);
    if (stored === null) return new NextResponse('Page not found', { status: 404 });
    // The client's imported photos, embedded (the preview frame can't load files from this app).
    const elements = await embedMedia(project.id, stored, 'preview');
    const pages = await listPages(project.id);
    // Menu links stay inside this preview (each page is ?page=<slug>).
    const menu = pages.length > 1 ? buildMenu(pages, slug, (s) => `?page=${encodeURIComponent(s)}`) : undefined;
    const brandTokens = project.brandTokens as
      | { colors?: { primary?: string; secondary?: string }; typography?: { headingFont?: string; bodyFont?: string } }
      | undefined;

    const html = renderElementorToHtml(elements as ElementorNode[], {
      menu,
      title: project.businessName,
      brandTokens,
      // Kit colours/fonts (with the user's brand applied) — without this the
      // page falls back to generic colours and fonts.
      globalKitPageSettings: (project.kitSettings as Record<string, unknown> | null) ?? undefined,
      // Uploaded brand fonts + Amharic letters.
      fonts: await previewFonts(project, elements),
    });

    const download = url.searchParams.get('download');
    const filename = `${slug ? `${slug}-` : ''}${project.businessName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') || 'website'}.html`;
    return new NextResponse(html, {
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        // Opened directly, the page still runs in an isolated origin (can't touch the app or its session).
        'Content-Security-Policy': 'sandbox allow-scripts allow-popups allow-forms',
        ...(download ? { 'Content-Disposition': `attachment; filename="${filename}"` } : {}),
      },
    });
  } catch (error) {
    console.error('Error rendering preview:', error);
    return new NextResponse('<p>Failed to render preview.</p>', {
      status: 500,
      headers: { 'Content-Type': 'text/html; charset=utf-8' },
    });
  }
}
