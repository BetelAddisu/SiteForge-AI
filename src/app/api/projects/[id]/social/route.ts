/**
 * GET /api/projects/:id/social → { sources, photos, look, brand, suggestions, siteReady }
 * The Social tab: imported photos, the look of the ticked ones, suggested brand colours and texts.
 */
import { NextResponse } from 'next/server';
import { ownedProject } from '@/lib/snapshot/store';
import { socialOverview } from '@/lib/social/service';

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const r = await ownedProject(id);
  if ('error' in r) return r.error;
  return NextResponse.json(await socialOverview(r.project));
}
