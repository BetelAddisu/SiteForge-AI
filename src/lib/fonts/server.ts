/** Server side: font files for the website preview and for publishing to WordPress. */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { Project } from '@prisma/client';
import { getStorageProvider } from '@/lib/storage';
import { brandOf, fontUrl } from '@/lib/brand/server';
import { ETHIOPIC_FILE, cleanFamily, ethiopicFaces, fontFamiliesInElementor, hasEthiopic, uploadedFaces } from './web-fonts';

let ethiopic: Promise<Buffer | null> | null = null;
/** The bundled Amharic font (read once per server instance). */
export function ethiopicFont(): Promise<Buffer | null> {
  ethiopic ??= readFile(path.join(process.cwd(), 'public', ETHIOPIC_FILE)).catch((e) => {
    console.warn('[fonts] Amharic font file missing', e instanceof Error ? e.message : e);
    ethiopic = null;
    return null;
  });
  return ethiopic;
}

const MIME: Record<string, string> = { woff2: 'font/woff2', woff: 'font/woff', ttf: 'font/ttf', otf: 'font/otf' };
const dataUrl = (buf: Buffer, format: string) => `data:${MIME[format] ?? 'font/woff2'};base64,${buf.toString('base64')}`;

type BrandProject = Pick<Project, 'businessName' | 'brandColors' | 'description' | 'businessInfo' | 'brand'>;

type FontProject = BrandProject & Pick<Project, 'kitSettings'>;

/** The brand's uploaded fonts that the website uses ("Use for my website" put their names in the kit settings). */
export function uploadedBrandFonts(project: FontProject, alsoIn?: unknown): { family: string; key: string; format: string }[] {
  const b = brandOf(project);
  const used = fontFamiliesInElementor(alsoIn, fontFamiliesInElementor(project.kitSettings));
  const seen = new Set<string>();
  return [b.fonts.heading, b.fonts.body]
    .filter((f) => f.source === 'upload' && f.key && used.has(cleanFamily(f.family)) && !seen.has(f.family) && seen.add(f.family))
    .map((f) => ({ family: f.family, key: f.key!, format: f.format || f.key!.split('.').pop() || 'woff2' }));
}

/** Links the browser can load (same site): for the editor, which turns them into data URLs itself. */
export function brandFontLinks(project: FontProject) {
  return uploadedBrandFonts(project).map((f) => ({ family: f.family, url: fontUrl(f.key), format: f.format }));
}

/** Font files as bytes (for WordPress, which can't reach this app behind its login). */
export async function brandFontFiles(project: FontProject, alsoIn?: unknown): Promise<{ family: string; format: string; data: Buffer }[]> {
  const list = uploadedBrandFonts(project, alsoIn);
  if (!list.length) return [];
  const storage = await getStorageProvider();
  const out: { family: string; format: string; data: Buffer }[] = [];
  for (const f of list) {
    const data = await storage.downloadFile(f.key).catch(() => null);
    if (data) out.push({ family: f.family, format: f.format, data: Buffer.from(data) });
  }
  return out;
}

/**
 * Options for renderElementorToHtml on the server: uploaded fonts as data URLs (the preview runs
 * in a sandboxed frame that can't fetch from this app), Amharic font only when the page needs it.
 */
export async function previewFonts(project: FontProject, elements?: unknown) {
  const files = await brandFontFiles(project, elements).catch(() => []);
  const eth = await ethiopicFont();
  return {
    faces: files.map((f) => ({ family: f.family, src: dataUrl(f.data, f.format), format: f.format })),
    ethiopicSrc: eth ? () => dataUrl(eth, 'woff2') : undefined,
  };
}

/**
 * What to send to WordPress (connector 1.5+): font files as base64 and @font-face CSS that points
 * at them as "siteforge-font:<name>" (the plugin saves the files and puts in their addresses).
 * The Amharic font only goes along when the page has Amharic letters.
 */
export async function publishFonts(project: FontProject, elements: unknown): Promise<{ fonts: { name: string; format: string; data: string }[]; fontCss: string; families: string[] }> {
  const kitSettings = project.kitSettings;
  const files = await brandFontFiles(project, elements).catch(() => []);
  const fonts: { name: string; format: string; data: string }[] = [];
  const css: string[] = [];
  files.forEach((f, i) => {
    fonts.push({ name: `brand-${i}`, format: f.format, data: f.data.toString('base64') });
    css.push(uploadedFaces([{ family: f.family, src: `siteforge-font:brand-${i}`, format: f.format }]));
  });
  if (hasEthiopic(JSON.stringify(elements ?? ''))) {
    const eth = await ethiopicFont();
    if (eth) {
      fonts.push({ name: 'ethiopic', format: 'woff2', data: eth.toString('base64') });
      const families = new Set<string>(['Roboto', 'Open Sans', 'Poppins']);
      fontFamiliesInElementor(kitSettings, families);
      fontFamiliesInElementor(elements, families);
      css.push(ethiopicFaces(families, 'siteforge-font:ethiopic'));
    }
  }
  return { fonts, fontCss: css.filter(Boolean).join('\n'), families: files.map((f) => f.family) };
}
