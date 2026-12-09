/** PATCH /api/projects/:id/social/photos { selected: { [photoId]: boolean } } → ticks/unticks photos. */
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { ownedProject } from '@/lib/snapshot/store';
import { setSelected } from '@/lib/social/store';

const Body = z.object({ selected: z.record(z.string().regex(/^[a-z0-9]{8,40}$/i), z.boolean()).refine((o) => Object.keys(o).length <= 500) });

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const r = await ownedProject(id);
  if ('error' in r) return r.error;
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 });
  await setSelected(id, parsed.data.selected);
  return NextResponse.json({ success: true });
}
