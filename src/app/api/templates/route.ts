import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth/server';
import { prisma } from '@/lib/prisma';
import { getStorageProvider } from '@/lib/storage';
import { getZipFromR2, extractKitSlug, detectCategory, detectIndustry, slugify, type Manifest } from '@/lib/templates/manifest';

// Fetch templates from storage
async function fetchTemplatesFromR2() {
  console.log('[Templates] Starting fetch from storage...');
  
  const provider = await getStorageProvider();
  const files = await provider.listFiles();
  const zipFiles = files.map(f => f.key);
  const zipNames = zipFiles.filter(f => f.endsWith('.zip'));
  console.log(`[Templates] Found ${zipNames.length} ZIP files`);
  
  const kitMap = new Map<string, any>();
  const templates: any[] = [];
  
  for (const zipName of zipNames) {
    try {
      console.log(`[R2] Processing: ${zipName}`);
      
      const zip = await getZipFromR2(zipName);
      if (!zip) continue;
      
      const manifestFile = zip.file('manifest.json');
      if (!manifestFile) continue;
      
      const manifestContent = await manifestFile.async('string');
      const manifest: Manifest = JSON.parse(manifestContent);
      const kitSlug = extractKitSlug(zipName);
      
      if (!kitMap.has(kitSlug)) {
        // Only use kit thumbnail, not all screenshots
        let kitThumbnail: string | null = null;
        const kitThumb = zip.file('kit-thumbnail.jpg') || zip.file('thumbnail.jpg');
        // Don't load thumbnail as base64 - just store the path reference
        kitThumbnail = null; // Screenshots will be fetched on demand
      
        kitMap.set(kitSlug, {
          id: kitSlug,
          name: manifest.title || kitSlug,
          slug: kitSlug,
          industry: detectIndustry(manifest.title || kitSlug),
          style: 'modern',
          previewImage: kitThumbnail,
          thumbnailImage: kitThumbnail,
          templateCount: 0,
          categories: [],
          templates: [],
          storageKey: zipName,
        });
      }
      
      const kit = kitMap.get(kitSlug)!;
      
      for (const template of manifest.templates) {
        if (template.elementor_pro_required) continue;
        
        const templateSlug = slugify(template.name);
        const templateId = `${kitSlug}-${templateSlug}`;
        const category = detectCategory(template.name);
        
        // Don't load screenshots as base64 - just store screenshot path
        // Screenshots will be loaded on demand when previewing
        
        const templateData = {
          id: templateId,
          name: template.name,
          slug: templateSlug,
          category,
          industry: kit.industry,
          kitId: kit.id,
          kitName: kit.name,
          kitSlug,
          previewImage: null, // Will be fetched on demand
          screenshotUrl: null,
          screenshotPath: template.screenshot, // Store the path in ZIP
          compatibilityScore: 85,
          storageKey: zipName,
        };
        
        templates.push(templateData);
        kit.templates.push(templateData);
        if (!kit.categories.includes(category)) {
          kit.categories.push(category);
        }
      }
      
      kit.templateCount = kit.templates.length;
    } catch (err) {
      console.error(`[R2] Error processing ${zipName}:`, err);
    }
  }
  
  const kits = Array.from(kitMap.values());
  console.log(`[R2] Total: ${kits.length} kits, ${templates.length} templates`);
  
  return { kits, templates };
}

/** Library from the database (imported kits). Fast: no ZIP downloads. */
async function libraryFromDb() {
  const kits = await prisma.templateKit.findMany({
    where: { importStatus: 'COMPLETE' },
    orderBy: { name: 'asc' },
    select: { id: true, name: true, slug: true, industry: true, style: true, previewImage: true, thumbnailImage: true, categories: true, requiredPlugins: true, storageKey: true },
  });
  const rows = await prisma.template.findMany({
    where: { kitId: { in: kits.map((k) => k.id) } },
    orderBy: { name: 'asc' },
    select: { id: true, name: true, slug: true, category: true, industry: true, kitId: true, previewImage: true, metadata: true },
  });
  const byKit = new Map<string, typeof rows>();
  for (const t of rows) { if (!t.kitId) continue; const list = byKit.get(t.kitId) ?? []; list.push(t); byKit.set(t.kitId, list); }
  const shot = (id: string) => `/api/templates/screenshot?id=${id}`;
  const out = kits.map((k) => {
    const list = byKit.get(k.id) ?? [];
    const templates = list.map((t) => {
      const meta = (t.metadata ?? {}) as { screenshot?: string; proRequired?: boolean };
      return {
        id: t.id, name: t.name.replace(/&#8211;/g, '–').replace(/&amp;/g, '&'), slug: t.slug, category: t.category,
        industry: t.industry ?? k.industry, kitId: k.id, kitName: k.name, kitSlug: k.slug,
        previewImage: t.previewImage || (meta.screenshot ? shot(t.id) : null), screenshotUrl: null,
        proRequired: Boolean(meta.proRequired), compatibilityScore: 85,
      };
    });
    // Kit picture: its home page screenshot (or the first one with a screenshot).
    const cover = templates.find((t) => t.previewImage && /home/i.test(t.name) && !/header|footer/i.test(t.name)) ?? templates.find((t) => t.previewImage && !/header|footer/i.test(t.category));
    return {
      id: k.id, name: k.name, slug: k.slug, industry: k.industry, style: k.style,
      previewImage: k.previewImage || cover?.previewImage || null, thumbnailImage: k.thumbnailImage,
      categories: k.categories, requiredPlugins: k.requiredPlugins, storageKey: k.storageKey,
      templateCount: templates.length, templates,
    };
  }).filter((k) => k.templateCount > 0);
  return { kits: out, templates: out.flatMap((k) => k.templates) };
}

export async function GET(request: Request) {
  const auth = await requireUser();
  if (auth instanceof NextResponse) return auth;

  try {
    const { searchParams } = new URL(request.url);
    const category = searchParams.get('category');
    const industry = searchParams.get('industry');
    const search = searchParams.get('search');
    const kitSlug = searchParams.get('kit');
    const templateId = searchParams.get('id');
    
    // Single template by ID - return download URL
    if (templateId) {
      const row = await prisma.template.findUnique({ where: { id: templateId }, select: { id: true, name: true, storageKey: true, kitSlug: true, kitName: true } });
      if (row?.storageKey) {
        const provider = await getStorageProvider();
        return NextResponse.json({ downloadUrl: await provider.getSignedDownloadUrl(row.storageKey), template: row });
      }
      const { templates } = await fetchTemplatesFromR2();
      const template = templates.find(t => t.id === templateId);
      
      if (template) {
        const provider = await getStorageProvider();
        const signedUrl = await provider.getSignedDownloadUrl(template.storageKey);
        return NextResponse.json({ 
          downloadUrl: signedUrl,
          template,
        });
      }
      
      return NextResponse.json({ error: 'Template not found' }, { status: 404 });
    }
    
    // Imported kits come from the database; the R2 scan is only a fallback for an empty library.
    let { kits, templates } = await libraryFromDb();
    let source = 'database';
    if (kits.length === 0) { ({ kits, templates } = await fetchTemplatesFromR2()); source = 'r2'; }
    
    // Apply filters
    let filteredTemplates = templates;
    if (category) filteredTemplates = filteredTemplates.filter(t => t.category === category);
    if (industry) filteredTemplates = filteredTemplates.filter(t => t.industry === industry);
    if (kitSlug) filteredTemplates = filteredTemplates.filter(t => t.kitSlug === kitSlug);
    if (search) {
      const searchLower = search.toLowerCase();
      filteredTemplates = filteredTemplates.filter(t => 
        t.name.toLowerCase().includes(searchLower) ||
        (t.industry && t.industry.toLowerCase().includes(searchLower)) ||
        t.category.toLowerCase().includes(searchLower) ||
        t.kitName.toLowerCase().includes(searchLower)
      );
    }
    
    const kitIds = new Set(filteredTemplates.map(t => t.kitId));
    let filteredKits: any[] = kits.filter((k: any) => kitIds.has(k.id));
    
    filteredKits = filteredKits.map(kit => ({
      ...kit,
      templates: filteredTemplates.filter((t: any) => t.kitSlug === kit.slug),
      templateCount: filteredTemplates.filter((t: any) => t.kitSlug === kit.slug).length,
    })).filter(kit => kit.templateCount > 0);
    
    // The flat list repeats every template already inside its kit: only sent when asked for.
    const flat = searchParams.get('flat') === '1';
    return NextResponse.json({ 
      kits: filteredKits, 
      ...(flat ? { templates: filteredTemplates } : {}),
      totalKits: filteredKits.length,
      totalTemplates: filteredTemplates.length,
      source,
    });
    
  } catch (error) {
    console.error('[Templates] Error:', error);
    return NextResponse.json({ error: String(error), kits: [], templates: [], total: 0 }, { status: 500 });
  }
}
