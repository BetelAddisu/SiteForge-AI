/** GET /api/brand → the user's projects with their brand guideline summary (for the Brand guidelines page). */
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireUser } from '@/lib/auth/server';
import { brandOf } from '@/lib/brand/server';
import { TEMPLATES } from '@/lib/brand/guide';

export async function GET() {
  const auth = await requireUser();
  if (auth instanceof NextResponse) return auth;
  const rows = await prisma.project.findMany({
    where: { userId: auth.appUser.id },
    orderBy: { updatedAt: 'desc' },
    take: 100,
    select: { id: true, businessName: true, brandColors: true, description: true, businessInfo: true, brand: true, brandShareToken: true },
  });
  return NextResponse.json({
    brands: rows.map((p) => {
      const b = brandOf(p);
      return { projectId: p.id, name: b.name, template: TEMPLATES[b.template].name, colors: b.colors, headingFont: b.fonts.heading.family, saved: Boolean(p.brand), shared: Boolean(p.brandShareToken) };
    }),
  });
}
