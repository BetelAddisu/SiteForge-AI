/**
 * POST /api/projects/:id/apply-brand { logo?: dataUrl | null, colors?: { primary, secondary, accent, text }, fonts?: { heading?, body? } (Google font names) }
 * Saves the logo and/or brand colours and applies them to the existing site
 * (logo into the header, colours into the kit's global colours) without regenerating.
 */
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireUser } from '@/lib/auth/server';
import { validLogo } from '@/lib/brand/logo';
import { applyBrandToSite, cleanColors } from '@/lib/brand/apply-site';

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireUser();
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;
  const project = await prisma.project.findFirst({ where: { id, userId: auth.appUser.id } });
  if (!project) return NextResponse.json({ error: 'Project not found' }, { status: 404 });
  const body = await request.json().catch(() => ({}));

  const logo = body?.logo === undefined ? undefined : validLogo(body.logo);
  if (body?.logo !== undefined && logo === undefined) return NextResponse.json({ error: 'The logo must be a PNG, JPG or WebP image under 500 KB.' }, { status: 400 });
  const fonts = body?.fonts && typeof body.fonts === 'object'
    ? Object.fromEntries(['heading', 'body'].map((k) => [k, typeof body.fonts[k] === 'string' ? body.fonts[k].replace(/[^\w\s-]/g, '').trim().slice(0, 60) : '']).filter(([, v]) => v))
    : undefined;

  const result = await applyBrandToSite(project, { logo, colors: cleanColors(body?.colors), fonts });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 400 });
  return NextResponse.json({ success: true, logoApplied: result.logoApplied, coloursApplied: result.coloursApplied, pagesRecoloured: result.pagesRecoloured });
}
