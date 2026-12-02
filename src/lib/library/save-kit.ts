/**
 * Persist a parsed kit: TemplateKit (with global styles), one Template per
 * page (metadata only) and one TemplateSection per section (the Elementor
 * JSON lives here, once). Re-importing a kit replaces its sections.
 */
import { kitColorMap, sectionFeatures } from './features';
import type { Prisma } from '@prisma/client';
import { prisma } from '../prisma';
import type { ParsedKit } from './import-kit';

export interface SaveResult {
  kitId: string;
  pages: number;
  sections: number;
  roles: Record<string, number>;
  replacedOld: number;
}

const json = (v: unknown) => v as Prisma.InputJsonValue;

export async function saveKit(kit: ParsedKit, zipName: string): Promise<SaveResult> {
  const roles: Record<string, number> = {};
  for (const p of kit.pages) for (const s of p.sections) roles[s.role] = (roles[s.role] ?? 0) + 1;

  const kitData = {
    name: kit.name,
    slug: kit.slug,
    primaryColor: kit.colors.primary ?? null,
    secondaryColor: kit.colors.secondary ?? null,
    accentColor: kit.colors.accent ?? null,
    typography: json(kit.fonts),
    globalStyles: kit.globalSettings ? json(kit.globalSettings) : undefined,
    templateCount: kit.pages.length,
    categories: Object.keys(roles),
    // The kit's own list + plugins found in its sections' widgets.
    requiredPlugins: [...new Set([...(kit.requiredPlugins ?? []), ...kit.pages.flatMap((p) => p.sections.flatMap((s) => sectionFeatures(s.node).plugins))])].sort(),
    storageProvider: 'r2',
    storageKey: zipName,
    importStatus: 'COMPLETE' as const,
    importError: kit.warnings.length ? kit.warnings.join('\n').slice(0, 2000) : null,
  };
  const saved = await prisma.templateKit.upsert({ where: { slug: kit.slug }, create: kitData, update: kitData });

  let sectionCount = 0;
  const kitColors = kitColorMap(kit.globalSettings);
  for (const page of kit.pages) {
    const templateData = {
      name: page.name,
      slug: page.slug,
      category: page.kind,
      kitId: saved.id,
      kitSlug: kit.slug,
      kitName: kit.name,
      storageProvider: 'r2',
      storageKey: zipName,
      metadata: json({
        kind: page.kind,
        source: page.source,
        screenshot: page.screenshot,
        proRequired: page.proRequired,
        sectionCount: page.sections.length,
        pageSettings: page.pageSettings,
      }),
      tags: [kit.slug, page.kind, ...new Set(page.sections.map((s) => s.role))],
      importStatus: 'COMPLETE' as const,
      compatibilityScore: page.proRequired ? 70 : 85,
    };
    const template = await prisma.template.upsert({
      where: { kitId_slug: { kitId: saved.id, slug: page.slug } },
      create: templateData,
      update: templateData,
    });
    await prisma.templateSection.deleteMany({ where: { templateId: template.id } });
    if (page.sections.length) {
      await prisma.templateSection.createMany({
        data: page.sections.map((s) => ({
          templateId: template.id,
          type: s.role,
          title: s.title,
          order: s.order,
          content: json(s.node),
          metadata: json({ confidence: s.confidence, reasons: s.reasons, summary: s.summary, widgetCount: s.widgetCount, pageKind: page.kind, features: sectionFeatures(s.node, kitColors) }),
        })),
      });
    }
    sectionCount += page.sections.length;
  }

  // Remove this kit's pages that the new import doesn't have — e.g. entries
  // from the original importer (whole page stored as one section, with a
  // second copy of the content in metadata). Library data only; projects keep
  // their own copy of their page.
  const keep = kit.pages.map((p) => p.slug);
  const removed = await prisma.template.deleteMany({ where: { kitId: saved.id, slug: { notIn: keep } } });

  return { kitId: saved.id, pages: kit.pages.length, sections: sectionCount, roles, replacedOld: removed.count };
}
