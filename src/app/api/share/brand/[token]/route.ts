/** GET /api/share/brand/:token  Public, read-only brand guideline data for a share link. */
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { brandPayload } from '@/lib/brand/server';

export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!/^[\w-]{16,64}$/.test(token)) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const p = await prisma.project.findUnique({ where: { brandShareToken: token }, select: { businessName: true, brandColors: true, description: true, businessInfo: true, brand: true, logo: true } });
  if (!p) return NextResponse.json({ error: 'This link is no longer shared.' }, { status: 404 });
  return NextResponse.json(brandPayload(p), { headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } });
}
