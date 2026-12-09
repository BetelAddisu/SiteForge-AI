/**
 * Admin: add the extra labels (layout, tone, form, slider, plugins…) to library
 * sections imported before they existed. Each call handles one batch; the
 * Admin page calls it repeatedly until nothing is left.
 *  GET  → how many sections still need labels
 *  POST → label the next batch
 */
import { NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/auth/server';
import { kitColorMap, sectionFeatures } from '@/lib/library/features';
import type { EditorNode } from '@/lib/editor/tree';

export const maxDuration = 60;
const BATCH = 200;
const missing = Prisma.sql`NOT (coalesce(metadata, '{}'::jsonb) ? 'features')`;

export async function GET() {
  const admin = await requireAdmin();
  if (admin instanceof NextResponse) return admin;
  const [{ count }] = await prisma.$queryRaw<{ count: bigint }[]>`SELECT count(*)::bigint AS count FROM "TemplateSection" WHERE ${missing}`;
  return NextResponse.json({ remaining: Number(count) });
}

export async function POST() {
  const admin = await requireAdmin();
  if (admin instanceof NextResponse) return admin;
  const ids = await prisma.$queryRaw<{ id: string }[]>`SELECT id FROM "TemplateSection" WHERE ${missing} LIMIT ${BATCH}`;
  if (!ids.length) return NextResponse.json({ done: 0, remaining: 0 });
  const rows = await prisma.templateSection.findMany({
    where: { id: { in: ids.map((r) => r.id) } },
    select: { id: true, content: true, template: { select: { kitId: true } } },
  });
  const kitIds = [...new Set(rows.map((r) => r.template.kitId).filter((k): k is string => Boolean(k)))];
  const kits = await prisma.templateKit.findMany({ where: { id: { in: kitIds } }, select: { id: true, globalStyles: true, requiredPlugins: true } });
  const colors = new Map(kits.map((k) => [k.id, kitColorMap(k.globalStyles as Record<string, unknown> | null)]));
  const kitPlugins = new Map(kits.map((k) => [k.id, new Set(k.requiredPlugins)]));

  // One database call for the whole batch (each separate call is a round trip to the database).
  const values = rows.map((r) => {
    const f = sectionFeatures(r.content as unknown as EditorNode, r.template.kitId ? colors.get(r.template.kitId) : undefined);
    if (r.template.kitId) f.plugins.forEach((p) => kitPlugins.get(r.template.kitId!)?.add(p));
    return Prisma.sql`(${r.id}, ${JSON.stringify(f)}::jsonb)`;
  });
  await prisma.$executeRaw`UPDATE "TemplateSection" AS t SET metadata = (CASE WHEN jsonb_typeof(t.metadata) = 'object' THEN t.metadata ELSE '{}'::jsonb END) || jsonb_build_object('features', v.f)
    FROM (VALUES ${Prisma.join(values)}) AS v(id, f) WHERE t.id = v.id`;
  for (const k of kits) {
    const list = [...(kitPlugins.get(k.id) ?? [])].sort();
    if (list.join('|') !== [...k.requiredPlugins].sort().join('|')) await prisma.templateKit.update({ where: { id: k.id }, data: { requiredPlugins: list } });
  }
  const [{ count }] = await prisma.$queryRaw<{ count: bigint }[]>`SELECT count(*)::bigint AS count FROM "TemplateSection" WHERE ${missing}`;
  return NextResponse.json({ done: rows.length, remaining: Number(count) });
}
