/** POST /api/projects/:id/brand/share { enabled: boolean } → { shareToken } (a read-only link to the guideline) */
import { NextResponse } from 'next/server';
import { randomBytes } from 'node:crypto';
import { prisma } from '@/lib/prisma';
import { ownedProject } from '@/lib/snapshot/store';

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const r = await ownedProject(id);
  if ('error' in r) return r.error;
  const body = await request.json().catch(() => ({}));
  const shareToken = body?.enabled ? r.project.brandShareToken ?? randomBytes(18).toString('base64url') : null;
  await prisma.project.update({ where: { id }, data: { brandShareToken: shareToken } });
  return NextResponse.json({ shareToken });
}
