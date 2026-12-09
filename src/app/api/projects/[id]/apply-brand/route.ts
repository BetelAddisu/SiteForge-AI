/**
 * POST /api/projects/:id/apply-brand { logo?: dataUrl | null, colors?: { primary, secondary, accent, text }, fonts?: { heading?, body? } (Google font names) }
 * Saves the logo and/or brand colours and applies them to the existing site
 * (logo into the header, colours into the kit's global colours) without regenerating.
 */
import { NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { requireUser } from '@/lib/auth/server';
import { applyLogo, validLogo } from '@/lib/brand/logo';
import { applyBrandToKitSettings, kitMainColors, recolorLiterals } from '@/lib/generator/kit-style';
import { brandFromProject } from '@/lib/generator/v2';
import { asSiteParts } from '@/lib/pages/site';
import type { EditorNode } from '@/lib/editor/tree';

const HEX = /^#[0-9a-f]{6}$/i;

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireUser();
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;
  const project = await prisma.project.findFirst({ where: { id, userId: auth.appUser.id } });
  if (!project) return NextResponse.json({ error: 'Project not found' }, { status: 404 });
  const body = await request.json().catch(() => ({}));

  const logo = body?.logo === undefined ? undefined : validLogo(body.logo);
  if (body?.logo !== undefined && logo === undefined) return NextResponse.json({ error: 'The logo must be a PNG, JPG or WebP image under 500 KB.' }, { status: 400 });
  const colors = body?.colors && typeof body.colors === 'object'
    ? Object.fromEntries(['primary', 'secondary', 'accent', 'text'].filter((k) => HEX.test(body.colors[k] ?? '')).map((k) => [k, body.colors[k]]))
    : undefined;

  const fonts = body?.fonts && typeof body.fonts === 'object'
    ? Object.fromEntries(['heading', 'body'].map((k) => [k, typeof body.fonts[k] === 'string' ? body.fonts[k].replace(/[^\w\s-]/g, '').trim().slice(0, 60) : '']).filter(([, v]) => v))
    : undefined;

  const data: Prisma.ProjectUpdateInput = {};
  if (logo !== undefined) data.logo = logo;
  if (colors && Object.keys(colors).length) data.brandColors = { ...((project.brandColors as object | null) ?? {}), ...colors };
  const info = (project.businessInfo as Record<string, unknown> | null) ?? {};
  if (fonts && Object.keys(fonts).length) data.businessInfo = { ...info, fonts: { ...((info.fonts as object | null) ?? {}), ...fonts } } as Prisma.InputJsonValue;

  // Apply to what's already built.
  const elementor = project.elementorData as { elements?: EditorNode[] } | null;
  if (logo && elementor?.elements?.length) {
    // Multi-page sites keep the header in the shared part; the home page then starts with its hero (no logo there).
    const parts = asSiteParts(project.siteParts);
    if (parts?.header.length) data.siteParts = { ...parts, header: applyLogo(parts.header, logo, project.businessName).tree } as unknown as Prisma.InputJsonValue;
    else data.elementorData = { ...elementor, elements: applyLogo(elementor.elements, logo, project.businessName).tree } as unknown as Prisma.InputJsonValue;
  }
  let pagesRecoloured = 0;
  if (data.brandColors || data.businessInfo) {
    // Kit sites start from the kit's styles; copied layouts (no kit) from their own saved styles.
    const kit = project.kitId ? await prisma.templateKit.findUnique({ where: { id: project.kitId }, select: { globalStyles: true } }) : { globalStyles: project.kitSettings };
    if (kit?.globalStyles) {
      const brand = brandFromProject({ brandColors: (data.brandColors ?? project.brandColors) as Prisma.JsonValue, businessInfo: (data.businessInfo ?? project.businessInfo) as Prisma.JsonValue });
      data.kitSettings = applyBrandToKitSettings(kit.globalStyles as Record<string, unknown>, brand) as Prisma.InputJsonValue;
      // Colours typed into sections: swap the colours now on the page (kit's, or an earlier brand) for the new ones.
      if (brand) {
        const from = { ...kitMainColors(kit.globalStyles as Record<string, unknown>), ...((project.brandColors as Record<string, string> | null) ?? {}) };
        const recolor = (els: EditorNode[]) => recolorLiterals(els, from, brand).tree;
        const home = (data.elementorData as { elements?: EditorNode[] } | undefined) ?? elementor;
        if (home?.elements?.length) data.elementorData = { ...home, elements: recolor(home.elements) } as unknown as Prisma.InputJsonValue;
        const parts = asSiteParts(data.siteParts ?? project.siteParts);
        if (parts) data.siteParts = { header: recolor(parts.header), footer: recolor(parts.footer) } as unknown as Prisma.InputJsonValue;
        const rows = await prisma.projectPage.findMany({ where: { projectId: id }, select: { id: true, elementorData: true } });
        for (const r of rows) {
          const els = (r.elementorData as { elements?: EditorNode[] } | null)?.elements;
          if (!els?.length) continue;
          await prisma.projectPage.update({ where: { id: r.id }, data: { elementorData: { ...(r.elementorData as object), elements: recolor(els) } as unknown as Prisma.InputJsonValue } });
          pagesRecoloured++;
        }
      }
    }
  }
  if (!Object.keys(data).length) return NextResponse.json({ error: 'Nothing to change.' }, { status: 400 });
  await prisma.project.update({ where: { id }, data });
  return NextResponse.json({ success: true, logoApplied: Boolean(logo && elementor?.elements?.length), coloursApplied: Boolean(data.kitSettings), pagesRecoloured });
}
