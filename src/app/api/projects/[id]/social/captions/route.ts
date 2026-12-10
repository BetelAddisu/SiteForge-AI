/**
 * POST /api/projects/:id/social/captions → read the ticked photos' captions with AI (one request).
 * The services and about text found become suggestions under "Business details from the profile".
 */
import { NextResponse } from 'next/server';
import { ownedProject } from '@/lib/snapshot/store';
import { countSources, SOCIAL_LIMITS } from '@/lib/social/store';
import { readCaptions } from '@/lib/social/service';
import { withUsage } from '@/lib/usage/guard';

export const maxDuration = 60;

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const r = await ownedProject(id);
  if ('error' in r) return r.error;
  if ((await countSources(id)) >= SOCIAL_LIMITS.maxSources) return NextResponse.json({ error: `A project can have up to ${SOCIAL_LIMITS.maxSources} imports. Delete one first.` }, { status: 400 });
  return withUsage(r.auth, 'ai', async () => {
    const res = await readCaptions(r.project);
    if (!res.ok) return NextResponse.json({ error: res.error }, { status: res.status ?? 400 });
    return NextResponse.json({ success: true, services: res.services, about: res.about });
  });
}
