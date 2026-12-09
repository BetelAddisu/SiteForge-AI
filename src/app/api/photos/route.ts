/** GET /api/photos?q=…  free Unsplash photos (logged-in users; uses the server's Unsplash key). */
import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth/server';
import { searchUnsplash } from '@/lib/media';

export async function GET(request: Request) {
  const auth = await requireUser();
  if (auth instanceof NextResponse) return auth;
  const q = (new URL(request.url).searchParams.get('q') ?? '').trim().slice(0, 80);
  if (!q) return NextResponse.json({ photos: [] });
  const key = process.env.UNSPLASH_ACCESS_KEY;
  if (!key) return NextResponse.json({ error: 'No Unsplash key is set up.' }, { status: 503 });
  const r = await searchUnsplash({ query: q, limit: 18 }, key).catch(() => null);
  if (!r?.success) return NextResponse.json({ error: r?.error || 'Photo search failed.' }, { status: 502 });
  return NextResponse.json({ photos: (r.images ?? []).map((p) => ({ url: p.url, thumb: p.thumbnailUrl, credit: `Photo by ${p.photographer} on Unsplash`, width: p.width, height: p.height })) });
}
