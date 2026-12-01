/**
 * GET /api/library/sections/:id               → section JSON, ready to insert
 *     ?style=own (default)  its kit's colours/fonts baked in (keeps its look on any page)
 *     ?style=site           keeps kit references, so it adopts the page's own kit styles
 * GET /api/library/sections/:id?preview=1     → small HTML page rendering just this section
 */
import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth/server';
import { prisma } from '@/lib/prisma';
import { bakeGlobals } from '@/lib/generator/kit-style';
import { renderElementorToHtml, type ElementorNode } from '@/lib/preview/render';
import type { EditorNode } from '@/lib/editor/tree';

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireUser();
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;
  const url = new URL(request.url);

  const section = await prisma.templateSection.findUnique({
    where: { id },
    select: { id: true, type: true, title: true, content: true, template: { select: { name: true, kitName: true, kit: { select: { id: true, globalStyles: true } } } } },
  });
  if (!section || !section.content) return NextResponse.json({ error: 'Section not found' }, { status: 404 });

  const kitSettings = (section.template.kit?.globalStyles as Record<string, unknown> | null) ?? null;
  const node = section.content as unknown as EditorNode;

  if (url.searchParams.get('preview')) {
    const html = renderElementorToHtml([node] as ElementorNode[], { title: section.title ?? 'Section', globalKitPageSettings: kitSettings ?? undefined });
    // Previews are shown in a sandboxed iframe; disallow everything but styles/images/fonts.
    return new NextResponse(html, {
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'private, max-age=3600',
        'Content-Security-Policy': "default-src 'none'; img-src * data:; style-src 'unsafe-inline' https:; font-src https: data:; script-src 'unsafe-inline' https://cdnjs.cloudflare.com",
      },
    });
  }

  const style = url.searchParams.get('style') === 'site' ? 'site' : 'own';
  const content = style === 'own' ? bakeGlobals(node, kitSettings) : node;
  return NextResponse.json({
    id: section.id,
    role: section.type,
    title: section.title,
    kitName: section.template.kitName,
    page: section.template.name,
    style,
    content,
  });
}
