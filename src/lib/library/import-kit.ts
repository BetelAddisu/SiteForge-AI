/**
 * Read an Elementor template kit (ZIP) into library records: kit global
 * styles, pages, and labelled sections. No database access here; see
 * save-kit.ts. Works with both kit layouts seen in practice:
 *   - manifest.json (Envato export: templates[].source, metadata.template_type)
 *   - kit-manifest.json (our earlier repackaging: templates[].source/category)
 */
import type JSZip from 'jszip';
import { parseTemplateDocument, getTemplateName } from '../elementor/template-document';
import type { EditorNode } from '../editor/tree';
import { splitPage, pageKindFromName, type LibrarySection, type PageKind } from './sections';
import { extractKitSlug } from '../templates/manifest';

export interface ParsedPage {
  slug: string;
  name: string;
  kind: PageKind;
  source: string;
  screenshot: string | null;
  proRequired: boolean;
  elements: EditorNode[];
  pageSettings: Record<string, unknown> | null;
  sections: LibrarySection[];
}

export interface ParsedKit {
  slug: string;
  name: string;
  /** Kit-wide Elementor settings: system/custom colours and typography. */
  globalSettings: Record<string, unknown> | null;
  colors: { primary?: string; secondary?: string; accent?: string; text?: string };
  fonts: { heading?: string; body?: string };
  pages: ParsedPage[];
  /** Plugins the kit says it needs (manifest required_plugins), e.g. "ElementsKit Lite". */
  requiredPlugins: string[];
  warnings: string[];
}

export interface ManifestEntry {
  name?: string;
  title?: string;
  source?: string;
  screenshot?: string;
  category?: string;
  type?: string;
  metadata?: { template_type?: string; elementor_pro_required?: unknown };
  elementor_pro_required?: unknown;
}

export function slugify(text: string): string {
  return text.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'untitled';
}

/**
 * Kit slug from the ZIP name — identical to the original importer's
 * `extractKitSlug`, so re-importing updates existing kits instead of
 * creating duplicates.
 */
export function kitSlugFromZipName(zipName: string): string {
  return extractKitSlug(zipName.split('/').pop()!);
}

/** Find a file in the zip by path, tolerating a single top-level folder. */
function findFile(zip: JSZip, path: string): JSZip.JSZipObject | null {
  const direct = zip.file(path);
  if (direct) return direct;
  const esc = (p: string) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const matches = zip.file(new RegExp(`(^|/)${esc(path)}$`));
  if (matches[0]) return matches[0];
  // Manifests sometimes point at templates/x.json while the file sits at the root.
  const base = path.split('/').pop()!;
  return zip.file(new RegExp(`(^|/)${esc(base)}$`))[0] ?? null;
}

type ColorEntry = { _id?: string; color?: string; title?: string };
type TypoEntry = { _id?: string; typography_font_family?: string };

export function summarizeGlobals(settings: Record<string, unknown> | null): Pick<ParsedKit, 'colors' | 'fonts'> {
  const colors: ParsedKit['colors'] = {};
  const fonts: ParsedKit['fonts'] = {};
  const sys = (settings?.system_colors as ColorEntry[] | undefined) ?? [];
  for (const c of sys) {
    if (!c?._id || typeof c.color !== 'string') continue;
    if (c._id === 'primary') colors.primary = c.color;
    if (c._id === 'secondary') colors.secondary = c.color;
    if (c._id === 'accent') colors.accent = c.color;
    if (c._id === 'text') colors.text = c.color;
  }
  const typo = (settings?.system_typography as TypoEntry[] | undefined) ?? [];
  for (const t of typo) {
    if (t?._id === 'primary' && t.typography_font_family) fonts.heading = t.typography_font_family;
    if (t?._id === 'text' && t.typography_font_family) fonts.body = t.typography_font_family;
  }
  // Theme-style fallbacks (kits without a global palette).
  const str = (k: string) => (typeof settings?.[k] === 'string' && settings[k] ? (settings[k] as string) : undefined);
  colors.primary ??= str('link_normal_color') ?? str('h1_color') ?? str('button_background_color');
  colors.text ??= str('body_color');
  colors.secondary ??= str('h2_color') ?? str('h1_color');
  fonts.heading ??= str('h1_typography_font_family') ?? str('h2_typography_font_family');
  fonts.body ??= str('body_typography_font_family');
  for (const k of Object.keys(colors) as (keyof typeof colors)[]) if (!colors[k]) delete colors[k];
  for (const k of Object.keys(fonts) as (keyof typeof fonts)[]) if (!fonts[k]) delete fonts[k];
  return { colors, fonts };
}

/** page_settings sit at the top of a template file, or one level down in wrapped exports. */
export function findPageSettings(doc: unknown): Record<string, unknown> | null {
  const d = doc as { page_settings?: unknown; content?: { page_settings?: unknown } } | null;
  const ps = d?.page_settings ?? (d?.content && !Array.isArray(d.content) ? d.content.page_settings : undefined);
  return ps && typeof ps === 'object' && !Array.isArray(ps) ? (ps as Record<string, unknown>) : null;
}

export const MAX_CONVERTED_PAGES = 40;

export function limitConvertedEntries(entries: ManifestEntry[], max = MAX_CONVERTED_PAGES): ManifestEntry[] {
  const seen = new Set<string>();
  const kind = (e: ManifestEntry) => {
    const t = (e.metadata?.template_type || '').toLowerCase();
    return t === 'header' || t === 'footer' ? 0 : t === 'page' || t === 'wp-page' ? 1 : 2;
  };
  return entries
    .filter((e) => {
      const name = String(e.name || e.title || '').trim().toLowerCase();
      if (!name || /^(elementor[- ]#?\d+|default kit|auto draft)$/.test(name) || seen.has(name)) return false;
      seen.add(name);
      return true;
    })
    .map((e, i) => ({ e, i }))
    .sort((a, b) => kind(a.e) - kind(b.e) || a.i - b.i)
    .slice(0, max)
    .map((x) => x.e);
}

export async function parseKitZip(zip: JSZip, zipName: string): Promise<ParsedKit> {
  const warnings: string[] = [];
  const manifestFile = findFile(zip, 'manifest.json') ?? findFile(zip, 'kit-manifest.json');
  if (!manifestFile) throw new Error(`No manifest in ${zipName}`);
  const manifest = JSON.parse(await manifestFile.async('string')) as { title?: string; name?: string; templates?: ManifestEntry[]; converted_from?: string; required_plugins?: { name?: string }[] };
  let entries = Array.isArray(manifest.templates) ? manifest.templates : [];
  // Kits converted from a theme's demo content (scan-templates.ps1) can hold hundreds of
  // variants/saved blocks: keep each title once, headers/footers first, at most 40.
  if (manifest.converted_from) {
    const before = entries.length;
    entries = limitConvertedEntries(entries);
    if (entries.length < before) warnings.push(`Converted theme: kept ${entries.length} of ${before} pages (same titles once, at most ${MAX_CONVERTED_PAGES}).`);
  }
  const kitName = manifest.title || manifest.name || kitSlugFromZipName(zipName);

  let globalSettings: Record<string, unknown> | null = null;
  const pages: ParsedPage[] = [];
  const usedSlugs = new Set<string>();

  for (const entry of entries) {
    const source = entry.source;
    const declaredName = entry.name || entry.title || source || 'Untitled';
    if (!source) {
      warnings.push(`"${declaredName}" has no source file`);
      continue;
    }
    const file = findFile(zip, source);
    if (!file) {
      warnings.push(`Missing file ${source} for "${declaredName}"`);
      continue;
    }
    let raw: unknown;
    try {
      raw = JSON.parse(await file.async('string'));
    } catch {
      warnings.push(`Invalid JSON in ${source}`);
      continue;
    }
    const doc = raw as Record<string, unknown>;
    const templateType = entry.metadata?.template_type || (doc.type as string | undefined) || entry.category;
    const name = getTemplateName(raw, declaredName);
    const kind = pageKindFromName(name, templateType);
    const pageSettings = findPageSettings(doc);

    if (kind === 'global-styles') {
      if (pageSettings) globalSettings = pageSettings;
      continue;
    }

    const parsed = parseTemplateDocument(raw);
    if (parsed.shape === 'none') {
      warnings.push(`Unrecognised page format in ${source}`);
      continue;
    }
    const elements = (parsed.document.content ?? []) as EditorNode[];
    if (!elements.length) {
      warnings.push(`"${name}" is empty`);
      continue;
    }
    let slug = slugify(name);
    for (let i = 2; usedSlugs.has(slug); i++) slug = `${slugify(name)}-${i}`;
    usedSlugs.add(slug);

    const { sections } = splitPage(elements, name, templateType);
    pages.push({
      slug,
      name,
      kind,
      source,
      screenshot: entry.screenshot ?? null,
      proRequired: Boolean(entry.metadata?.elementor_pro_required || entry.elementor_pro_required),
      elements,
      pageSettings,
      sections,
    });
  }

  if (!globalSettings) {
    // Manifest pointed at the wrong file: look for any file carrying kit colours.
    let themeOnly: Record<string, unknown> | null = null;
    for (const f of zip.file(/\.json$/i)) {
      try {
        const ps = findPageSettings(JSON.parse(await f.async('string')));
        if (ps && Array.isArray(ps.system_colors)) {
          globalSettings = ps;
          break;
        }
        // Older kits only have theme-style settings (body/link/heading colours).
        if (ps && !themeOnly && /global/i.test(f.name)) themeOnly = ps;
      } catch {
        /* not JSON we care about */
      }
    }
    if (!globalSettings) globalSettings = themeOnly;
  }
  if (!globalSettings) warnings.push('No Global Kit Styles found; pages will use fallback colours/fonts');
  return {
    slug: kitSlugFromZipName(zipName),
    name: kitName,
    globalSettings,
    ...summarizeGlobals(globalSettings),
    pages,
    requiredPlugins: (Array.isArray(manifest.required_plugins) ? manifest.required_plugins : []).map((p) => String(p?.name ?? '').trim()).filter((n) => n && !/^elementor$/i.test(n)),
    warnings,
  };
}
