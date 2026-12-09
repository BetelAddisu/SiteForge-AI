/** DELETE /api/projects/:id/social/sources/:sourceId → removes the import, its photos and their files. */
import { NextResponse } from 'next/server';
import { ownedProject } from '@/lib/snapshot/store';
import { deleteSource } from '@/lib/social/store';

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string; sourceId: string }> }) {
  const { id, sourceId } = await params;
  const r = await ownedProject(id);
  if ('error' in r) return r.error;
  if (!(await deleteSource(id, sourceId))) return NextResponse.json({ error: 'Import not found' }, { status: 404 });
  return NextResponse.json({ success: true });
}
