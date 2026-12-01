/**
 * GET /api/library/sections?role=hero&kit=<kitId>&q=<text>&page=0
 * Section library for the editor: metadata only (no Elementor JSON), paged.
 * Also returns the roles and kits available for filtering.
 */
import { NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import { requireUser } from '@/lib/auth/server';
import { prisma } from '@/lib/prisma';
import { SECTION_ROLES } from '@/lib/library/sections';

const PAGE_SIZE = 24;

export async function GET(request: Request) {
  const auth = await requireUser();
  if (auth instanceof NextResponse) return auth;

  const url = new URL(request.url);
  const role = url.searchParams.get('role') || '';
  const kit = url.searchParams.get('kit') || '';
  const q = (url.searchParams.get('q') || '').trim().slice(0, 80);
  const page = Math.max(0, Math.min(200, Number(url.searchParams.get('page') || 0) || 0));

  // Only sections from the section-by-section importer (they record their page kind).
  const where: Prisma.TemplateSectionWhereInput = {
    metadata: { path: ['pageKind'], string_contains: '' },
    // Error / coming-soon pages aren't useful building blocks.
    NOT: [{ metadata: { path: ['pageKind'], equals: 'error' } }, { metadata: { path: ['pageKind'], equals: 'coming-soon' } }],
    ...(role && SECTION_ROLES.includes(role as never) ? { type: role } : {}),
    ...(kit ? { template: { kitId: kit } } : {}),
    ...(q ? { OR: [{ title: { contains: q, mode: 'insensitive' } }, { template: { kitName: { contains: q, mode: 'insensitive' } } }] } : {}),
  };

  try {
    const [rows, total] = await Promise.all([
      prisma.templateSection.findMany({
        where,
        orderBy: [{ templateId: 'asc' }, { order: 'asc' }],
        skip: page * PAGE_SIZE,
        take: PAGE_SIZE,
        select: { id: true, type: true, title: true, order: true, metadata: true, template: { select: { name: true, kitId: true, kitName: true } } },
      }),
      prisma.templateSection.count({ where }),
    ]);
    const kits = page === 0 && !kit
      ? await prisma.templateKit.findMany({ where: { importStatus: 'COMPLETE', templates: { some: { category: { not: 'global-styles' } } } }, select: { id: true, name: true }, orderBy: { name: 'asc' } })
      : undefined;
    return NextResponse.json({
      sections: rows.map((r) => {
        const m = (r.metadata ?? {}) as { summary?: string; widgetCount?: number; confidence?: number };
        return { id: r.id, role: r.type, title: r.title, kitId: r.template.kitId, kitName: r.template.kitName, page: r.template.name, summary: m.summary ?? '', widgets: m.widgetCount ?? 0, confidence: m.confidence ?? null };
      }),
      total,
      page,
      pageSize: PAGE_SIZE,
      roles: SECTION_ROLES,
      kits,
    });
  } catch (error) {
    console.error('[library] list failed', error);
    return NextResponse.json({ error: 'Could not load the section library' }, { status: 500 });
  }
}
