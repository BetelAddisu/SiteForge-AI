/**
 * POST /api/projects/:id/social/apply
 *   { what: 'photos' }                         → ticked photos replace demo/stock photos on every page
 *   { what: 'colors', colors?: BrandColors }   → brand guide colours (+ site colours when built)
 *   { what: 'texts', accepted: [{field, value}] } → business details
 */
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { ownedProject } from '@/lib/snapshot/store';
import { listSocial, lookOf } from '@/lib/social/store';
import { applyPhotosToSite, applyColors, applyTexts } from '@/lib/social/service';

const hex = z.string().regex(/^#[0-9a-f]{6}$/i);
const Body = z.discriminatedUnion('what', [
  z.object({ what: z.literal('photos') }),
  z.object({ what: z.literal('colors'), colors: z.object({ primary: hex, secondary: hex, accent: hex, dark: hex, light: hex }).optional() }),
  z.object({
    what: z.literal('texts'),
    accepted: z.array(z.object({ field: z.enum(['description', 'email', 'phone', 'website', 'instagram']), value: z.string().trim().min(1).max(600) })).min(1).max(10),
  }),
]);

export const maxDuration = 60;

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const r = await ownedProject(id);
  if ('error' in r) return r.error;
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 });
  const body = parsed.data;

  if (body.what === 'photos') {
    if (!(r.project.elementorData as { elements?: unknown[] } | null)?.elements?.length) return NextResponse.json({ error: 'Build the website first (Overview → Plan my website), then use the photos on it.' }, { status: 400 });
    const res = await applyPhotosToSite(r.project);
    if (!res.photos) return NextResponse.json({ error: 'Tick at least one photo first.' }, { status: 400 });
    return NextResponse.json({ success: true, ...res });
  }
  if (body.what === 'colors') {
    const colors = body.colors ?? lookOf((await listSocial(id)).photos).brand;
    if (!colors) return NextResponse.json({ error: 'Tick at least one photo first.' }, { status: 400 });
    return NextResponse.json({ success: true, colors, ...(await applyColors(r.project, colors)) });
  }
  await applyTexts(r.project, body.accepted);
  return NextResponse.json({ success: true });
}
