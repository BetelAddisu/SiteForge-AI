/**
 * POST /api/projects/:id/brand/font  (multipart: file, family) → { font: FontRef, url }
 * Stores an uploaded font (WOFF2/WOFF/TTF/OTF, max 2 MB) in R2.
 */
import { NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import { ownedProject } from '@/lib/snapshot/store';
import { getStorageProvider } from '@/lib/storage';
import { fontFormat } from '@/lib/brand/guide';
import { fontUrl } from '@/lib/brand/server';
import { withUsage } from '@/lib/usage/guard';

const TYPES = { woff2: 'font/woff2', woff: 'font/woff', ttf: 'font/ttf', otf: 'font/otf' } as const;

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const r = await ownedProject(id);
  if ('error' in r) return r.error;
  const form = await request.formData().catch(() => null);
  const file = form?.get('file');
  if (!(file instanceof File)) return NextResponse.json({ error: 'Choose a font file.' }, { status: 400 });
  if (file.size > 2_000_000) return NextResponse.json({ error: 'The font file is larger than 2 MB.' }, { status: 400 });
  const bytes = new Uint8Array(await file.arrayBuffer());
  const format = fontFormat(bytes);
  if (!format) return NextResponse.json({ error: 'This is not a font file (WOFF2, WOFF, TTF or OTF).' }, { status: 400 });
  const family = String(form?.get('family') || file.name.replace(/\.[^.]+$/, '')).replace(/[^\w\s-]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || 'Brand Font';
  const key = `brand-fonts/${id}/${randomUUID()}.${format}`;
  return withUsage(r.auth, 'font', async () => {
    const storage = await getStorageProvider();
    await storage.uploadFile(key, Buffer.from(bytes), TYPES[format]);
    return NextResponse.json({ font: { family, source: 'upload', key, format }, url: fontUrl(key) });
  });
}
