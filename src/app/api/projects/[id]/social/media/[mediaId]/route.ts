/** GET /api/projects/:id/social/media/:mediaId?size=thumb|preview|full → the photo (owner only). */
import { NextResponse } from 'next/server';
import { ownedProject } from '@/lib/snapshot/store';
import { mediaFile } from '@/lib/social/store';
import { VARIANTS, type Variant } from '@/lib/social/images';

export async function GET(request: Request, { params }: { params: Promise<{ id: string; mediaId: string }> }) {
  const { id, mediaId } = await params;
  const r = await ownedProject(id);
  if ('error' in r) return r.error;
  const size = new URL(request.url).searchParams.get('size') ?? 'thumb';
  if (!(size in VARIANTS)) return NextResponse.json({ error: 'Unknown size' }, { status: 400 });
  const data = await mediaFile(id, mediaId, size as Variant);
  if (!data) return NextResponse.json({ error: 'Photo not found' }, { status: 404 });
  return new NextResponse(new Uint8Array(data), {
    headers: {
      'Content-Type': VARIANTS[size as Variant].type,
      // A photo id never changes content; private because it is the client's photo.
      'Cache-Control': 'private, max-age=604800, immutable',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
