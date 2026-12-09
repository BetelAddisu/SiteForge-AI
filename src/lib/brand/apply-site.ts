/**
 * Save a logo / brand colours / fonts and put them on the already-built site (header logo, kit
 * colours, colours typed into sections on every page) without regenerating. Used by
 * POST /api/projects/:id/apply-brand and by the social import ("Use the colours").
 */
import { Prisma, type Project } from '@prisma/client';
import { prisma } from '../prisma';
import { applyLogo } from './logo';
import { applyBrandToKitSettings, kitMainColors, recolorLiterals } from '../generator/kit-style';
import { brandFromProject } from '../generator/v2';
import { asSiteParts } from '../pages/site';
import type { EditorNode } from '../editor/tree';

const HEX = /^#[0-9a-f]{6}$/i;
export type SiteColors = Partial<Record<'primary' | 'secondary' | 'accent' | 'text', string>>;

/** Only valid #rrggbb values for the known roles. */
export function cleanColors(raw: unknown): SiteColors | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const o = raw as Record<string, unknown>;
  return Object.fromEntries(['primary', 'secondary', 'accent', 'text'].filter((k) => typeof o[k] === 'string' && HEX.test(o[k] as string)).map((k) => [k, o[k]]));
}

export interface ApplyBrandInput {
  logo?: string | null;
  /** New brand colours; null = no brand colours any more (back to the kit's own colours). */
  colors?: SiteColors | null;
  fonts?: { heading?: string; body?: string };
  /** More project fields to save in the same transaction (e.g. the brand guide). */
  alsoSave?: Prisma.ProjectUpdateInput;
}

export type ApplyBrandResult = { ok: false; error: string } | { ok: true; logoApplied: boolean; coloursApplied: boolean; pagesRecoloured: number };

export async function applyBrandToSite(project: Project, input: ApplyBrandInput): Promise<ApplyBrandResult> {
  const { logo, colors, fonts } = input;
  const id = project.id;
  const data: Prisma.ProjectUpdateInput = { ...(input.alsoSave ?? {}) };
  const clearColors = colors === null;
  if (logo !== undefined) data.logo = logo;
  if (clearColors) data.brandColors = Prisma.DbNull;
  else if (colors && Object.keys(colors).length) data.brandColors = { ...((project.brandColors as object | null) ?? {}), ...colors };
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
  const pageUpdates: { id: string; elementorData: Prisma.InputJsonValue }[] = [];
  if (clearColors || data.brandColors || data.businessInfo) {
    // Kit sites start from the kit's styles; copied layouts (no kit) from their own saved styles.
    const kit = project.kitId ? await prisma.templateKit.findUnique({ where: { id: project.kitId }, select: { globalStyles: true } }) : { globalStyles: project.kitSettings };
    if (kit?.globalStyles) {
      const kitColors = kitMainColors(kit.globalStyles as Record<string, unknown>);
      const brand = brandFromProject({ brandColors: (clearColors ? null : (data.brandColors ?? project.brandColors)) as Prisma.JsonValue, businessInfo: (data.businessInfo ?? project.businessInfo) as Prisma.JsonValue });
      data.kitSettings = applyBrandToKitSettings(kit.globalStyles as Record<string, unknown>, brand) as Prisma.InputJsonValue;
      // Colours typed into sections: swap the colours now on the page (kit's, or an earlier brand) for the new ones
      // (or back to the kit's own colours when the brand colours are removed).
      const target = clearColors ? kitColors : brand;
      if (target) {
        const from = { ...kitColors, ...((project.brandColors as Record<string, string> | null) ?? {}) };
        const recolor = (els: EditorNode[]) => recolorLiterals(els, from, target).tree;
        const home = (data.elementorData as { elements?: EditorNode[] } | undefined) ?? elementor;
        if (home?.elements?.length) data.elementorData = { ...home, elements: recolor(home.elements) } as unknown as Prisma.InputJsonValue;
        const parts = asSiteParts(data.siteParts ?? project.siteParts);
        if (parts) data.siteParts = { header: recolor(parts.header), footer: recolor(parts.footer) } as unknown as Prisma.InputJsonValue;
        const rows = await prisma.projectPage.findMany({ where: { projectId: id }, select: { id: true, elementorData: true } });
        for (const r of rows) {
          const els = (r.elementorData as { elements?: EditorNode[] } | null)?.elements;
          if (!els?.length) continue;
          pageUpdates.push({ id: r.id, elementorData: { ...(r.elementorData as object), elements: recolor(els) } as unknown as Prisma.InputJsonValue });
          pagesRecoloured++;
        }
      }
    }
  }
  if (!Object.keys(data).length) return { ok: false, error: 'Nothing to change.' };
  // One transaction: the site never ends up half recoloured.
  await prisma.$transaction([
    ...pageUpdates.map((u) => prisma.projectPage.update({ where: { id: u.id }, data: { elementorData: u.elementorData } })),
    prisma.project.update({ where: { id }, data }),
  ]);
  return { ok: true, logoApplied: Boolean(logo && elementor?.elements?.length), coloursApplied: Boolean(data.kitSettings), pagesRecoloured };
}
