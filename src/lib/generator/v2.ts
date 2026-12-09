/**
 * Generation v2 (PRD 03): kit page + the user's inputs → finished page.
 *
 *  1. profile   – every input the user gave (stored on the project)
 *  2. kit/page  – chosen kit/template, else best match; home page + kit header/footer
 *  3. content   – deterministic fill, then one AI call per page (if configured)
 *  4. brand     – user colours/fonts mapped onto the kit's global styles
 *  5. save      – elementorData + kitSettings + generatedContent, status PREVIEW
 * Failures set status FAILED with a message; the caller reports a real error.
 */
import { photosForBusiness, trackDownloads } from '../photos/library';
import { replacePhotos } from '../photos/replace';
import { selectedPhotos } from '../social/store';
import { asLibraryPhotos } from '../social/apply';
import { Prisma } from '@prisma/client';
import type { Project, Template, TemplateKit } from '@prisma/client';
import { prisma } from '../prisma';
import type { EditorNode } from '../editor/tree';
import { ensureUniqueIds } from '../editor/tree';
import type { SectionRole } from '../library/sections';
import { collectSlots, applySlots } from './slots';
import { deterministicFill, applySocialLinks, sweepLorem, type BusinessProfile } from './fill';
import { aiFill } from './ai-fill';
import { applyLogo } from '../brand/logo';
import { splitSiteParts } from '../pages/site';
import { applyBrandToKitSettings, kitMainColors, recolorLiterals, type BrandInput } from './kit-style';

export const STALE_GENERATION_MS = 10 * 60 * 1000;

export interface GenerateResult {
  ok: boolean;
  error?: string;
  kit?: string;
  template?: string;
  sections?: number;
  slots?: number;
  ai?: { used: boolean; error?: string; providers?: string[] };
}

type Json = Record<string, unknown>;
const asObj = (v: unknown): Json => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {});
const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);

export function profileFromProject(project: Pick<Project, 'businessName' | 'industry' | 'description' | 'stylePreset' | 'businessInfo'>): BusinessProfile {
  const info = asObj(project.businessInfo);
  const contact = asObj(info.contact);
  const social = asObj(info.socialLinks);
  const prefs = asObj(info.contentPreferences);
  return {
    businessName: project.businessName,
    industry: project.industry ?? str(info.industry),
    description: project.description ?? str(info.description),
    mainService: str(info.mainService),
    services: Array.isArray(info.services) ? (info.services as unknown[]).filter((s): s is string => typeof s === 'string') : undefined,
    tagline: str(info.tagline),
    contact: {
      email: str(contact.email), phone: str(contact.phone), address: str(contact.address),
      city: str(contact.city), state: str(contact.state), zipCode: str(contact.zipCode),
    },
    socialLinks: Object.fromEntries(Object.entries(social).filter(([, v]) => typeof v === 'string' && v)) as BusinessProfile['socialLinks'],
    stylePreset: project.stylePreset ?? undefined,
    tone: str(prefs.tone),
    language: str(prefs.language),
  };
}

export function brandFromProject(project: Pick<Project, 'brandColors' | 'businessInfo'>): BrandInput | null {
  const colors = asObj(project.brandColors);
  const fonts = asObj(asObj(project.businessInfo).fonts);
  const brand: BrandInput = {
    primary: str(colors.primary), secondary: str(colors.secondary), accent: str(colors.accent), text: str(colors.text),
    headingFont: str(fonts.heading), bodyFont: str(fonts.body),
  };
  return Object.values(brand).some(Boolean) ? brand : null;
}

const STOP = new Set(['and', 'the', 'for', 'with', 'our', 'you', 'your', 'are', 'from', 'that', 'this', 'kit', 'kits', 'elementor', 'template', 'templates', 'pro', 'wordpress', 'theme', 'website', 'offering', 'offer', 'services', 'service', 'company', 'business']);
const WORDS = (s: string) => s.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !STOP.has(w));

/** Score kits against the business: industry/description words found in the kit name. */
/** Related words, so "hair salon" also finds beauty/spa kits, "bakery" finds food/cafe kits, etc. */
const RELATED: Record<string, string[]> = {
  salon: ['beauty', 'spa', 'hair', 'cosmetic', 'cosmetics', 'barber', 'makeup', 'nail'], hair: ['beauty', 'salon', 'barber', 'spa'], barber: ['salon', 'hair', 'beauty'],
  spa: ['beauty', 'wellness', 'massage', 'salon'], beauty: ['salon', 'spa', 'cosmetic', 'cosmetics', 'makeup'], nail: ['beauty', 'salon', 'spa'],
  restaurant: ['food', 'cafe', 'coffee', 'bar', 'bistro', 'catering', 'menu'], cafe: ['coffee', 'food', 'restaurant', 'bakery'], coffee: ['cafe', 'food', 'restaurant'],
  bakery: ['cake', 'pastry', 'food', 'cafe', 'coffee'], catering: ['food', 'restaurant', 'event'], food: ['restaurant', 'cafe', 'catering'],
  clinic: ['medical', 'health', 'doctor', 'dental', 'hospital'], dental: ['dentist', 'clinic', 'medical', 'health'], doctor: ['medical', 'clinic', 'health'],
  gym: ['fitness', 'sport', 'yoga', 'training'], fitness: ['gym', 'sport', 'yoga', 'training'], yoga: ['fitness', 'wellness', 'meditation'],
  lawyer: ['law', 'legal', 'attorney', 'firm'], law: ['legal', 'lawyer', 'attorney'], consulting: ['consultant', 'business', 'agency', 'finance'],
  photography: ['photographer', 'photo', 'studio', 'portfolio'], photographer: ['photography', 'photo', 'portfolio'],
  hotel: ['travel', 'resort', 'booking', 'hostel'], travel: ['tour', 'agency', 'hotel'], tour: ['travel', 'agency'],
  school: ['education', 'college', 'course', 'academy', 'kindergarten'], tutor: ['education', 'course', 'school'],
  media: ['agency', 'marketing', 'creative', 'video', 'social'], youtube: ['media', 'video', 'social', 'creative', 'marketing'], marketing: ['agency', 'digital', 'social', 'seo'],
  construction: ['building', 'architecture', 'renovation', 'contractor'], cleaning: ['cleaner', 'maid', 'service'], florist: ['flower', 'flowers', 'wedding', 'garden'],
  wedding: ['event', 'planner', 'florist'], event: ['wedding', 'planner', 'conference'], fashion: ['clothing', 'boutique', 'store', 'shop'], shop: ['store', 'ecommerce'],
};

export function scoreKit(kitName: string, profile: BusinessProfile): number {
  const name = new Set(WORDS(kitName));
  const base = [...WORDS(profile.industry ?? ''), ...WORDS(profile.mainService ?? ''), ...WORDS(profile.description ?? '').slice(0, 30)];
  const wanted = [...base, ...base.flatMap((w) => RELATED[w] ?? RELATED[w.replace(/s$/, '')] ?? [])];
  let score = 0;
  for (const w of wanted) if (name.has(w) || [...name].some((n) => n.startsWith(w) || w.startsWith(n))) score += 1;
  return score;
}

type KitWithTemplates = TemplateKit & { templates: Template[] };

async function pickKit(project: Project, profile: BusinessProfile): Promise<{ kit: KitWithTemplates; home: Template } | null> {
  const include = { templates: true } as const;
  let kit: KitWithTemplates | null = null;
  let home: Template | null = null;

  if (project.templateId) {
    const t = await prisma.template.findUnique({ where: { id: project.templateId }, include: { kit: { include } } });
    if (t?.kit) { kit = t.kit; home = t; }
  }
  if (!kit && project.kitId) {
    kit = (await prisma.templateKit.findUnique({ where: { id: project.kitId }, include })) ?? (await prisma.templateKit.findUnique({ where: { slug: project.kitId }, include }));
  }
  if (!kit) {
    const kits = await prisma.templateKit.findMany({ where: { importStatus: 'COMPLETE', templates: { some: { category: 'home' } } }, select: { id: true, name: true, industry: true } });
    if (!kits.length) return null;
    const ranked = kits.map((k) => ({ k, s: scoreKit(`${k.name} ${k.industry ?? ''}`, profile) })).sort((a, b) => b.s - a.s);
    const top = ranked.filter((r) => r.s === ranked[0].s).slice(0, 5);
    const choice = top[Math.floor(Math.random() * top.length)].k;
    kit = await prisma.templateKit.findUnique({ where: { id: choice.id }, include });
  }
  if (!kit) return null;
  home ??= pickHomeTemplate(kit.templates);
  return home ? { kit, home } : null;
}

/**
 * The kit's real home page: a page called "Home" (or "Home 1", "Homepage"…)
 * beats blocks and snippets that merely mention "home"; more sections wins.
 */
export function pickHomeTemplate<T extends { name: string; category: string; metadata?: unknown }>(templates: T[]): T | null {
  const sections = (t: T) => Number((t.metadata as { sectionCount?: number } | null)?.sectionCount ?? 0);
  const score = (t: T) => {
    const n = t.name.toLowerCase().trim();
    let s = 0;
    if (/^(home|homepage|home page|main home|front page)(\s*(page)?\s*0?\d+)?$/.test(n)) s += 100;
    else if (t.category === 'home') s += 40;
    if (/block|section|template|header|footer|popup|single|archive/.test(n)) s -= 60;
    if (['header', 'footer', 'error', 'coming-soon', 'global-styles'].includes(t.category)) s -= 200;
    return s + Math.min(sections(t), 12) * 3;
  };
  const ranked = [...templates].sort((a, b) => score(b) - score(a));
  return ranked[0] && score(ranked[0]) > 0 ? ranked[0] : null;
}

async function loadSections(templateId: string): Promise<{ node: EditorNode; role: SectionRole }[]> {
  const rows = await prisma.templateSection.findMany({ where: { templateId }, orderBy: { order: 'asc' } });
  return rows
    .map((r) => ({ node: r.content as unknown as EditorNode, role: r.type as SectionRole }))
    .filter((r) => r.node && typeof r.node === 'object' && typeof r.node.elType === 'string');
}

export interface GenerateOptions {
  useAI?: boolean;
  /** From a plan: use this kit (header, footer, colours, fonts). */
  kitId?: string;
  /** From a "mix" plan: the home page body, in order (section ids from any kit). */
  sectionIds?: string[];
  /** Colours/fonts to use when the user has set no brand (e.g. from a website being copied). */
  brandFallback?: BrandInput;
  /** The caller will re-create the other pages: delete the old ones together with saving the new home. */
  replacePages?: boolean;
  /** Replace the kit's demo pictures with photos from the library that fit the business (default on). */
  photos?: boolean;
}

/**
 * The client's own photos (Social tab, ticked) first, then library photos that fit the business,
 * instead of the kit's demo pictures. No-op when there are neither.
 */
async function withLibraryPhotos(sections: { node: EditorNode; role?: string }[], project: Pick<Project, 'id' | 'industry' | 'description' | 'businessName' | 'businessInfo'>): Promise<{ nodes: EditorNode[]; replaced: number }> {
  const info = (project.businessInfo as Record<string, unknown> | null) ?? {};
  const services = Array.isArray(info.services) ? (info.services as unknown[]).filter((x) => typeof x === 'string').join(' ') : '';
  const [own, library] = await Promise.all([
    selectedPhotos(project.id).catch(() => []),
    photosForBusiness([project.industry, project.description, project.businessName, services].filter(Boolean).join(' ')).catch(() => []),
  ]);
  const photos = [...asLibraryPhotos(own, project.businessName), ...library];
  if (!photos.length) return { nodes: sections.map((s) => s.node), replaced: 0 };
  const r = replacePhotos(sections, photos);
  // Unsplash asks to be told when a photo is used; only library photos past the client's own count.
  const libraryUsed = Math.max(0, Math.min(library.length, r.replaced - own.length));
  if (libraryUsed) trackDownloads(library.slice(0, libraryUsed));
  return r;
}

async function loadSectionsById(ids: string[]): Promise<{ node: EditorNode; role: SectionRole }[]> {
  const rows = await prisma.templateSection.findMany({ where: { id: { in: ids } } });
  const byId = new Map(rows.map((r) => [r.id, r]));
  return ids
    .map((id) => byId.get(id))
    .filter((r): r is NonNullable<typeof r> => Boolean(r))
    .map((r) => ({ node: r.content as unknown as EditorNode, role: r.type as SectionRole }))
    .filter((r) => r.node && typeof r.node === 'object' && typeof r.node.elType === 'string');
}

export async function generateSite(projectId: string, opts: GenerateOptions = {}): Promise<GenerateResult> {
  const project = await prisma.project.findUnique({ where: { id: projectId } });
  if (!project) return { ok: false, error: 'Project not found' };
  const setStep = (checkpoint: string) => prisma.project.update({ where: { id: projectId }, data: { checkpoint } }).catch(() => {});

  try {
    // The caller already claimed the run atomically (status GENERATING); just record the step.
    await prisma.project.update({ where: { id: projectId }, data: { checkpoint: 'START' } });
    const profile = profileFromProject(project);

    await setStep('SELECT_TEMPLATE');
    const picked = await pickKit(opts.kitId ? { ...project, kitId: opts.kitId, templateId: null } : project, profile);
    if (!picked) throw new Error('No template kits are in the library yet. An admin needs to import the kits first (Admin → Template library).');
    const { kit, home } = picked;

    const header = kit.templates.find((t) => t.category === 'header');
    const footer = kit.templates.find((t) => t.category === 'footer');
    const mixed = Boolean(opts.sectionIds?.length);
    const body = mixed ? await loadSectionsById(opts.sectionIds!) : await loadSections(home.id);
    if (!body.length) throw new Error(`The page "${home.name}" in kit "${kit.name}" has no sections. Re-import the kit.`);
    const sections = [
      ...(header && home.category !== 'header' && body[0]?.role !== 'header' ? await loadSections(header.id) : []),
      ...body,
      ...(footer && home.category !== 'footer' && body[body.length - 1]?.role !== 'footer' ? await loadSections(footer.id) : []),
    ];

    await setStep('GENERATE_CONTENT');
    const slots = collectSlots(sections);
    // Base: every slot filled from the user's own details; AI (if it works) replaces what it can.
    const replacements = deterministicFill(slots, profile, undefined, { replaceAll: true });
    let ai: GenerateResult['ai'] = { used: false };
    if (opts.useAI !== false) {
      const r = await aiFill(slots, profile).catch((e) => ({ replacements: {}, used: false, error: String(e), slotsSent: 0 }));
      Object.assign(replacements, r.replacements);
      ai = { used: r.used, error: r.error, providers: 'providers' in r ? r.providers : undefined };
    }


    await setStep('BUILD_PAGE');
    let elements = applySlots(sections.map((s) => s.node), slots, replacements);
    if (opts.photos !== false) elements = (await withLibraryPhotos(elements.map((node, i) => ({ node, role: sections[i]?.role })), project)).nodes;
    elements = applySocialLinks(elements, profile.socialLinks);
    elements = sweepLorem(elements, profile).tree;
    // The business's own logo replaces the kit's logo.
    if (project.logo) elements = applyLogo(elements, project.logo, project.businessName).tree;
    // Colours typed straight into sections follow the brand too (not only the kit palette).
    const brandIn = brandFromProject(project) ?? opts.brandFallback ?? null;
    if (brandIn) elements = recolorLiterals(elements, kitMainColors(kit.globalStyles as Record<string, unknown> | null), brandIn).tree;
    elements = ensureUniqueIds(elements);

    const kitSettings = applyBrandToKitSettings(kit.globalStyles as Json | null, brandFromProject(project) ?? opts.brandFallback ?? null);

    // Other pages keep working: when they stay, the new home's header/footer become the shared ones.
    const keepPages = !opts.replacePages && (await prisma.projectPage.count({ where: { projectId } })) > 0;
    let homeElements = elements;
    let siteParts: Prisma.InputJsonValue | typeof Prisma.DbNull = Prisma.DbNull;
    if (keepPages) {
      const split = splitSiteParts(elements);
      homeElements = split.body;
      siteParts = split.parts as unknown as Prisma.InputJsonValue;
    }
    const update = prisma.project.update({
      where: { id: projectId },
      data: {
        status: 'PREVIEW',
        checkpoint: 'READY',
        templateId: home.id,
        kitId: kit.id,
        elementorData: { version: '0.4', elements: homeElements, kitId: kit.id, templateId: home.id, templateName: mixed ? `${kit.name} — mixed sections` : `${kit.name} — ${home.name}` } as unknown as Prisma.InputJsonValue,
        siteParts,
        kitSettings: kitSettings as Prisma.InputJsonValue,
        generatedContent: { slots: slots.length, replacements, ai, generatedAt: new Date().toISOString() } as Prisma.InputJsonValue,
        checkpointData: { lastRun: { ok: true, kit: kit.slug, template: home.slug, at: new Date().toISOString() } } as Prisma.InputJsonValue,
      },
    });
    // The plan flow re-creates the other pages: remove the old ones only now that the new home exists.
    if (opts.replacePages) await prisma.$transaction([prisma.projectPage.deleteMany({ where: { projectId } }), update]);
    else await update;
    return { ok: true, kit: kit.name, template: home.name, sections: sections.length, slots: slots.length, ai };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error('[generate v2] failed', projectId, error);
    await prisma.project.update({
      where: { id: projectId },
      data: { status: 'FAILED', checkpoint: 'FAILED', checkpointData: { lastRun: { ok: false, error: message.slice(0, 500), at: new Date().toISOString() } } as Prisma.InputJsonValue },
    }).catch(() => {});
    return { ok: false, error: message };
  }
}

/** A run that has been "GENERATING" for too long is treated as crashed. */
export function isStaleGeneration(project: Pick<Project, 'status' | 'updatedAt'>, now = Date.now()): boolean {
  return project.status === 'GENERATING' && now - project.updatedAt.getTime() > STALE_GENERATION_MS;
}

/**
 * Multi-page sites: build one more page (e.g. "About") from the project's kit,
 * without its header/footer (those are shared), with text written by AI
 * (falling back to the user's details). Null if the kit has no such page.
 */
export async function buildKitPage(project: Project, title: string, match: RegExp, opts: { useAI?: boolean; photos?: boolean } = {}): Promise<EditorNode[] | null> {
  if (!project.kitId) return null;
  const templates = await prisma.template.findMany({ where: { kitId: project.kitId }, select: { id: true, name: true, category: true } });
  const t = templates.find((x) => match.test(x.name) && !['header', 'footer', 'error', 'coming-soon', 'global-styles'].includes(x.category));
  if (!t) return null;
  const body = (await loadSections(t.id)).filter((s) => s.role !== 'header' && s.role !== 'footer');
  if (!body.length) return null;
  const profile = profileFromProject(project);
  const slots = collectSlots(body);
  const replacements = deterministicFill(slots, profile, undefined, { replaceAll: true });
  // AI on top (the router falls back across free providers); the user's details stay as the base.
  if (opts.useAI !== false) {
    const r = await aiFill(slots, profile).catch(() => null);
    if (r?.used) Object.assign(replacements, r.replacements);
  }
  let elements = applySlots(body.map((s) => s.node), slots, replacements);
  if (opts.photos !== false) elements = (await withLibraryPhotos(elements.map((node, i) => ({ node, role: body[i]?.role })), project)).nodes;
  elements = applySocialLinks(elements, profile.socialLinks);
  const brandIn = brandFromProject(project);
  if (brandIn) {
    const kit = await prisma.templateKit.findUnique({ where: { id: project.kitId }, select: { globalStyles: true } });
    elements = recolorLiterals(elements, kitMainColors(kit?.globalStyles as Record<string, unknown> | null), brandIn).tree;
  }
  return ensureUniqueIds(sweepLorem(elements, profile).tree);
}
