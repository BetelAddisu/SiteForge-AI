/**
 * POST /api/projects/:id/social/sources { platform, method, handle?, profile?, rightsConfirmed: true } → { source }
 * Starts an import (photos are then uploaded one by one to …/sources/:sourceId/photos).
 */
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { ownedProject } from '@/lib/snapshot/store';
import { countSources, createSource, SOCIAL_LIMITS } from '@/lib/social/store';

const text = (max: number) => z.string().trim().max(max).optional();
const Body = z.object({
  // 14a: uploads and the Instagram export. API methods come with their own routes (PRD 06).
  platform: z.enum(['instagram', 'tiktok', 'linkedin', 'facebook', 'upload']),
  method: z.enum(['export', 'manual']),
  handle: z.string().trim().regex(/^@?[\w.]{1,40}$/).optional(),
  profile: z.object({
    name: text(120), username: text(60), bio: text(600), website: text(300), email: text(200), phone: text(60),
    services: z.array(z.string().trim().min(1).max(80)).max(8).optional(),
    links: z.object({ instagram: text(300), tiktok: text(300), linkedin: text(300), facebook: text(300) }).optional(),
  }).optional(),
  rightsConfirmed: z.literal(true, { errorMap: () => ({ message: 'Please confirm that the client agreed to use their photos and texts.' }) }),
});

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const r = await ownedProject(id);
  if ('error' in r) return r.error;
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid request' }, { status: 400 });
  if ((await countSources(id)) >= SOCIAL_LIMITS.maxSources) return NextResponse.json({ error: `A project can have up to ${SOCIAL_LIMITS.maxSources} imports. Delete one first.` }, { status: 400 });
  const { platform, method, handle, profile } = parsed.data;
  const source = await createSource(id, { platform, method, handle: handle?.replace(/^@/, '') ?? profile?.username ?? null, profile: profile ?? null });
  return NextResponse.json({ source: { id: source.id } }, { status: 201 });
}
