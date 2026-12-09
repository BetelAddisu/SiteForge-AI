/** GET /api/brand-font?k=…&s=…  An uploaded brand font (public, but only with this server's signature). */
import { NextResponse } from 'next/server';
import { getStorageProvider } from '@/lib/storage';
import { verifyFont } from '@/lib/brand/server';

const TYPES: Record<string, string> = { woff2: 'font/woff2', woff: 'font/woff', ttf: 'font/ttf', otf: 'font/otf' };

export async function GET(request: Request) {
  const q = new URL(request.url).searchParams;
  const key = q.get('k') ?? '';
  if (!/^brand-fonts\/[\w-]+\/[\w-]+\.(woff2|woff|ttf|otf)$/.test(key) || !verifyFont(key, q.get('s') ?? '')) return new NextResponse('Not allowed', { status: 403 });
  const data = await (await getStorageProvider()).downloadFile(key);
  if (!data) return new NextResponse('Not found', { status: 404 });
  return new NextResponse(new Uint8Array(data), { headers: { 'Content-Type': TYPES[key.split('.').pop()!], 'Cache-Control': 'public, max-age=31536000, immutable', 'Access-Control-Allow-Origin': '*' } });
}
