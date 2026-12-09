/** GET /api/stats: small counts for the dashboard (no big lists). */
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireUser } from '@/lib/auth/server';

export async function GET() {
  const auth = await requireUser();
  if (auth instanceof NextResponse) return auth;
  const userId = auth.appUser.id;
  const [kits, sections, projects, published, recent] = await Promise.all([
    prisma.templateKit.count({ where: { importStatus: 'COMPLETE' } }),
    prisma.templateSection.count(),
    prisma.project.count({ where: { userId } }),
    prisma.project.count({ where: { userId, status: 'PUBLISHED' } }),
    prisma.project.findMany({ where: { userId }, orderBy: { updatedAt: 'desc' }, take: 6, select: { id: true, businessName: true, industry: true, status: true, updatedAt: true, logo: false } }),
  ]);
  return NextResponse.json({ kits, sections, projects, published, recent, name: auth.appUser.name ?? null });
}
