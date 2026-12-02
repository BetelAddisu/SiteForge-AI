/**
 * Template library import (admin only).
 *
 * GET  /api/admin/library            → kits available in storage + import status
 * POST /api/admin/library {zip}      → import one kit ZIP (pages + labelled sections)
 *
 * One kit per request keeps each call well inside the serverless time limit;
 * the Admin page imports them one after another.
 */
import { NextResponse } from 'next/server';
import JSZip from 'jszip';
import { requireAdmin } from '@/lib/auth/server';
import { prisma } from '@/lib/prisma';
import { getStorageProvider } from '@/lib/storage';
import { parseKitZip, kitSlugFromZipName } from '@/lib/library/import-kit';
import { saveKit } from '@/lib/library/save-kit';

export const maxDuration = 300; // large kit ZIPs (e.g. Craftis) need more than 60 s

export async function GET() {
  const admin = await requireAdmin();
  if (admin instanceof NextResponse) return admin;
  try {
    const provider = await getStorageProvider();
    const zips = (await provider.listFiles()).map((f) => f.key).filter((k) => k.toLowerCase().endsWith('.zip'));
    const kits = await prisma.templateKit.findMany({ select: { slug: true, importStatus: true, templateCount: true, updatedAt: true } });
    const bySlug = new Map(kits.map((k) => [k.slug, k]));
    return NextResponse.json({
      zips: zips.map((zip) => {
        const k = bySlug.get(kitSlugFromZipName(zip));
        return { zip, imported: Boolean(k), status: k?.importStatus ?? null, pages: k?.templateCount ?? 0 };
      }),
      sections: await prisma.templateSection.count(),
    });
  } catch (error) {
    console.error('[Library] list failed', error);
    return NextResponse.json({ error: 'Could not list the kit storage' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const admin = await requireAdmin();
  if (admin instanceof NextResponse) return admin;
  const body = await request.json().catch(() => null);
  const zip = typeof body?.zip === 'string' ? body.zip : '';
  if (!zip.toLowerCase().endsWith('.zip')) return NextResponse.json({ error: 'zip (a .zip key from storage) is required' }, { status: 400 });

  try {
    const provider = await getStorageProvider();
    const data = await provider.downloadFile(zip);
    if (!data) return NextResponse.json({ error: `Not found in storage: ${zip}` }, { status: 404 });
    const kit = await parseKitZip(await JSZip.loadAsync(data), zip);
    if (!kit.pages.length) {
      return NextResponse.json({ zip, ok: false, error: 'No usable pages in this kit', warnings: kit.warnings }, { status: 422 });
    }
    const saved = await saveKit(kit, zip);
    return NextResponse.json({ zip, ok: true, kit: kit.name, ...saved, warnings: kit.warnings });
  } catch (error) {
    console.error('[Library] import failed', zip, error);
    const slug = kitSlugFromZipName(zip);
    await prisma.templateKit
      .updateMany({ where: { slug }, data: { importStatus: 'FAILED', importError: String(error).slice(0, 2000) } })
      .catch(() => {});
    return NextResponse.json({ zip, ok: false, error: String(error instanceof Error ? error.message : error).slice(0, 300) }, { status: 500 });
  }
}
