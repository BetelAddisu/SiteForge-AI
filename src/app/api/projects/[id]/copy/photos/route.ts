/**
 * POST /api/projects/:id/copy/photos { page, query? }
 * Suggests a free Unsplash photo for every image on a copied page (landscape or
 * portrait to match each original's shape). The editor applies them on accept.
 */
import { NextResponse } from 'next/server';
import { searchUnsplash } from '@/lib/media';
import { profileFromProject } from '@/lib/generator/v2';
import type { SnapshotImage } from '@/lib/snapshot/capture';
import { getCopyPage, ownedProject } from '@/lib/snapshot/store';

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const r = await ownedProject(id);
  if ('error' in r) return r.error;
  const key = process.env.UNSPLASH_ACCESS_KEY;
  if (!key) return NextResponse.json({ error: 'No Unsplash key is set up.' }, { status: 503 });
  const body = await request.json().catch(() => ({}));
  const p = typeof body?.page === 'string' ? await getCopyPage(id, body.page) : null;
  if (!p) return NextResponse.json({ error: 'Page not found' }, { status: 404 });
  const profile = profileFromProject(r.project);
  const query = (typeof body?.query === 'string' && body.query.trim()) || [profile.industry, profile.mainService].filter(Boolean).join(' ') || profile.businessName;
  const images = (p.images as unknown as SnapshotImage[]).filter((i) => !/logo|icon|sprite|avatar|\.svg/i.test(i.src));
  if (!images.length) return NextResponse.json({ suggestions: {} });
  const [land, port] = await Promise.all([
    searchUnsplash({ query, limit: 30, orientation: 'landscape' }, key).catch(() => null),
    searchUnsplash({ query, limit: 15, orientation: 'portrait' }, key).catch(() => null),
  ]);
  const L = land?.success ? land.images ?? [] : [];
  const P = port?.success ? port.images ?? [] : [];
  if (!L.length && !P.length) return NextResponse.json({ error: 'No photos found for that search.' }, { status: 404 });
  const suggestions: Record<string, { src: string; alt: string }> = {};
  let li = 0, pi = 0;
  for (const img of images) {
    // Guess the shape from names like "-600x900" in the original file.
    const m = img.src.match(/-(\d{2,4})x(\d{2,4})\./);
    const portrait = m ? Number(m[2]) > Number(m[1]) * 1.1 : false;
    const photo = portrait && P.length ? P[pi++ % P.length] : L.length ? L[li++ % L.length] : P[pi++ % P.length];
    suggestions[String(img.id)] = { src: photo.url, alt: `Photo by ${photo.photographer} on Unsplash` };
  }
  return NextResponse.json({ suggestions, query });
}
