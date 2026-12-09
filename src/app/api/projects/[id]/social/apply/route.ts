/**
 * POST /api/projects/:id/social/apply
 *   { what: 'photos', replaceOwn? }            → ticked photos replace template demo / stock photos on every page
 *                                                (replaceOwn: also pictures the user added or copied)
 *   { what: 'colors', colors?: BrandColors }   → brand guide colours (+ site colours when built)
 *   { what: 'restore-colors', previous }        → undo 'colors' with the snapshot it returned
 *   { what: 'restore-photos', changes }          → undo 'photos' with the changes it returned
 *   { what: 'texts', accepted: [{field, value}] } → business details
 *   { what: 'restore-texts', changes }           → undo 'texts' with the changes it returned
 */
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { ownedProject } from '@/lib/snapshot/store';
import { listSocial, lookOf } from '@/lib/social/store';
import { SUGGESTION_FIELDS } from '@/lib/social/apply';
import { applyPhotosToSite, applyColors, applyTexts, restoreColors, restoreTexts, undoPhotos } from '@/lib/social/service';

const hex = z.string().regex(/^#[0-9a-f]{6}$/i);
const field = z.enum(SUGGESTION_FIELDS);
// Keys that could reach an object's prototype are refused (paths are applied to the page JSON).
const pathKey = z.union([z.number().int().min(0).max(100_000), z.string().max(80).refine((k) => !['__proto__', 'constructor', 'prototype', 'length'].includes(k))]);
const json: z.ZodType<unknown> = z.lazy(() => z.union([z.string().max(4000), z.number(), z.boolean(), z.null(), z.array(json).max(200), z.record(json)]));
const Body = z.discriminatedUnion('what', [
  z.object({ what: z.literal('photos'), replaceOwn: z.boolean().optional() }),
  z.object({ what: z.literal('colors'), colors: z.object({ primary: hex, secondary: hex, accent: hex, dark: hex, light: hex }).optional() }),
  z.object({
    what: z.literal('restore-colors'),
    previous: z.object({
      brandColors: z.object({ primary: hex, secondary: hex, accent: hex, text: hex }).partial().nullable(),
      guideColors: z.object({ primary: hex, secondary: hex, accent: hex, dark: hex, light: hex }).partial().nullable(),
    }),
  }),
  z.object({
    what: z.literal('restore-photos'),
    changes: z.array(z.object({ page: z.string().min(1).max(64), element: z.string().max(64).optional(), path: z.array(pathKey).min(1).max(60), before: json.optional(), after: json.optional() })).min(1).max(3000),
  }),
  z.object({
    what: z.literal('texts'),
    accepted: z.array(z.object({ field, value: z.string().trim().min(1).max(600) })
      // Links must be web links (no javascript: or other schemes).
      .refine((a) => !['website', 'instagram', 'tiktok', 'linkedin', 'facebook'].includes(a.field) || /^https?:\/\/[^\s]+$/i.test(a.value), { message: 'Links must start with http:// or https://' })).min(1).max(10),
  }),
  z.object({
    what: z.literal('restore-texts'),
    // "before" is whatever the project had (descriptions and service lists can be long).
    changes: z.array(z.object({ field, before: z.string().max(20_000), after: z.string().max(2_000) })).min(1).max(10),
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
    const res = await applyPhotosToSite(r.project, { replaceOwn: body.replaceOwn });
    if (!res.photos) return NextResponse.json({ error: 'Tick at least one photo first.' }, { status: 400 });
    return NextResponse.json({ success: true, ...res });
  }
  if (body.what === 'colors') {
    const colors = body.colors ?? lookOf((await listSocial(id)).photos).brand;
    if (!colors) return NextResponse.json({ error: 'Tick at least one photo first.' }, { status: 400 });
    return NextResponse.json({ success: true, colors, ...(await applyColors(r.project, colors)) });
  }
  if (body.what === 'restore-colors') return NextResponse.json({ success: true, ...(await restoreColors(r.project, body.previous)) });
  if (body.what === 'restore-photos') return NextResponse.json({ success: true, ...(await undoPhotos(r.project, body.changes.map((c) => ({ ...c, before: c.before, after: c.after })))) });
  if (body.what === 'restore-texts') return NextResponse.json({ success: true, ...(await restoreTexts(r.project, body.changes)) });
  return NextResponse.json({ success: true, ...(await applyTexts(r.project, body.accepted)) });
}
