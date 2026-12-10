/**
 * GET /api/projects/:id/brand  → { brand, logo, fontFiles, shareToken, siteReady }
 * PUT /api/projects/:id/brand  { brand?, logo? } → saves the brand guideline settings
 *   (the logo is only stored; "Use for my website" (apply-brand) puts it on the site)
 */
import { NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { ownedProject } from '@/lib/snapshot/store';
import { normalizeBrand } from '@/lib/brand/guide';
import { brandOf, brandPayload } from '@/lib/brand/server';
import { validLogo } from '@/lib/brand/logo';

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const r = await ownedProject(id);
  if ('error' in r) return r.error;
  const p = r.project;
  return NextResponse.json({ ...brandPayload(p), shareToken: p.brandShareToken, saved: Boolean(p.brand), siteReady: Boolean((p.elementorData as { elements?: unknown[] } | null)?.elements?.length) });
}

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const r = await ownedProject(id);
  if ('error' in r) return r.error;
  const body = await request.json().catch(() => ({}));
  const logo = body?.logo === undefined ? undefined : validLogo(body.logo);
  if (body?.logo !== undefined && logo === undefined) return NextResponse.json({ error: 'The logo must be a PNG, JPG or WebP image under 500 KB.' }, { status: 400 });
  const current = brandOf(r.project);
  const b = (body?.brand && typeof body.brand === 'object' ? body.brand : {}) as Record<string, Record<string, unknown> | unknown>;
  const merge = (k: 'colors' | 'fonts' | 'texts') => ({ ...current[k], ...((b[k] && typeof b[k] === 'object' ? b[k] : {}) as object) });
  const brand = { ...normalizeBrand({ ...current, ...b, colors: merge('colors'), fonts: merge('fonts'), texts: merge('texts') }, { id: r.project.id, businessName: r.project.businessName }), updatedAt: new Date().toISOString() };
  await prisma.project.update({ where: { id }, data: { brand: brand as unknown as Prisma.InputJsonValue, ...(logo !== undefined ? { logo } : {}) } });
  return NextResponse.json({ ...brandPayload({ ...r.project, brand: brand as unknown as Prisma.JsonValue, ...(logo !== undefined ? { logo } : {}) }) });
}
