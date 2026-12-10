/**
 * POST /api/projects/:id/duplicate { label? }
 * A copy of the project's details (business, brand, logo) without its pages,
 * e.g. to generate a second version and compare.
 */
import { NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { requireUser } from '@/lib/auth/server';
import { canCreateProject } from '@/lib/usage/store';

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireUser();
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;
  const p = await prisma.project.findFirst({ where: { id, userId: auth.appUser.id } });
  if (!p) return NextResponse.json({ error: 'Project not found' }, { status: 404 });
  const room = await canCreateProject({ id: auth.appUser.id, isAdmin: auth.isAdmin });
  if (!room.ok) return NextResponse.json({ error: room.message, code: 'limit' }, { status: 429 });
  const body = await request.json().catch(() => ({}));
  const label = typeof body?.label === 'string' ? body.label.replace(/[\r\n]/g, ' ').trim().slice(0, 40) : 'copy';
  const j = (v: Prisma.JsonValue | null) => (v === null ? Prisma.DbNull : (v as Prisma.InputJsonValue));
  const copy = await prisma.project.create({
    data: {
      userId: p.userId,
      businessName: `${p.businessName} (${label || 'copy'})`.slice(0, 120),
      industry: p.industry, description: p.description, logo: p.logo, stylePreset: p.stylePreset,
      brandColors: j(p.brandColors), brandTokens: j(p.brandTokens), businessInfo: j(p.businessInfo), status: 'DRAFT',
    },
  });
  return NextResponse.json({ project: { id: copy.id, businessName: copy.businessName } });
}
