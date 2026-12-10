/** Exact copy: loading/saving pages (server only). */
import { NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import { prisma } from '../prisma';
import { requireUser } from '../auth/server';
import type { SnapshotEdits } from './apply';

export async function ownedProject(id: string) {
  const auth = await requireUser();
  if (auth instanceof NextResponse) return { error: auth } as const;
  const project = await prisma.project.findFirst({ where: { id, userId: auth.appUser.id } });
  if (!project) return { error: NextResponse.json({ error: 'Project not found' }, { status: 404 }) } as const;
  return { project, auth } as const;
}

export async function listCopyPages(projectId: string) {
  return prisma.snapshotPage.findMany({ where: { projectId }, orderBy: [{ position: 'asc' }, { createdAt: 'asc' }], select: { slug: true, title: true, sourceUrl: true, updatedAt: true } });
}

export async function getCopyPage(projectId: string, slug: string) {
  return prisma.snapshotPage.findUnique({ where: { projectId_slug: { projectId, slug } } });
}

/** Keep edits small and well-formed: only known text/image ids, plain strings, https/data images. */
export function cleanEdits(raw: unknown, textIds: Set<number>, imageIds: Set<number>): SnapshotEdits {
  const r = (raw ?? {}) as SnapshotEdits;
  const texts: Record<string, string> = {};
  for (const [k, v] of Object.entries(r.texts ?? {})) if (textIds.has(Number(k)) && typeof v === 'string') texts[k] = v.slice(0, 2000);
  const images: Record<string, { src: string; alt?: string }> = {};
  for (const [k, v] of Object.entries(r.images ?? {})) {
    if (!imageIds.has(Number(k)) || !v || typeof v.src !== 'string') continue;
    if (!/^https:\/\/[^\s"'<>]+$/.test(v.src) && !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(v.src)) continue;
    if (v.src.length > 700_000) continue;
    images[k] = { src: v.src, ...(typeof v.alt === 'string' ? { alt: v.alt.slice(0, 200) } : {}) };
  }
  return { texts, images };
}

export const asJson = (v: unknown) => v as Prisma.InputJsonValue;
