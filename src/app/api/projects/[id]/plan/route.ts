/**
 * POST /api/projects/:id/plan { mode: 'single' | 'mix' }
 * A plan to show before generating: which kit and why, which sections (mix), which pages.
 * One small AI request (kit choice + page ideas) when no kit is chosen; works without AI too.
 *
 * GET → { kits, draft }: the kits to choose from and the saved plan draft (if any).
 * PUT { draft | null } → keep / clear the draft (src/lib/generator/plan-draft.ts).
 */
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireUser } from '@/lib/auth/server';
import { withUsage } from '@/lib/usage/guard';
import { Prisma } from '@prisma/client';
import { listPlanKits, makePlan, makeUrlPlan } from '@/lib/generator/plan';
import { PlanDraftSchema, readPlanDraft } from '@/lib/generator/plan-draft';
import { SiteFetchError } from '@/lib/url-import/fetch-site';
import { UnsafeUrlError } from '@/lib/security/safe-url';

export const maxDuration = 60;

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireUser();
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;
  const project = await prisma.project.findFirst({ where: { id, userId: auth.appUser.id } });
  if (!project) return NextResponse.json({ error: 'Project not found' }, { status: 404 });
  const body = await request.json().catch(() => ({}));
  if (body?.mode === 'url') {
    if (typeof body?.url !== 'string' || !body.url.trim()) return NextResponse.json({ error: 'Paste the address of the website you like.' }, { status: 400 });
    try {
      const r = await makeUrlPlan(project, body.url);
      if ('error' in r) return NextResponse.json({ error: r.error }, { status: 422 });
      return NextResponse.json({ plan: r, existingPages: await prisma.projectPage.count({ where: { projectId: id } }), kits: await listPlanKits() });
    } catch (e) {
      if (e instanceof SiteFetchError) return NextResponse.json({ error: e.message }, { status: e.status });
      if (e instanceof UnsafeUrlError) return NextResponse.json({ error: `That address can't be used: ${e.message}` }, { status: 400 });
      console.error('[plan url] failed', e);
      return NextResponse.json({ error: "Couldn't load that website. Check the address and try again." }, { status: 502 });
    }
  }
  const kitId = typeof body?.kitId === 'string' && body.kitId ? body.kitId : undefined;
  const build = async () => {
    const plan = await makePlan(project, body?.mode === 'mix' ? 'mix' : 'single', kitId);
    if (!plan) return NextResponse.json({ error: 'No template kits are in the library yet.' }, { status: 422 });
    const pageCount = await prisma.projectPage.count({ where: { projectId: id } });
    return NextResponse.json({ plan, existingPages: pageCount, kits: await listPlanKits() });
  };
  // A chosen kit needs no AI; otherwise the AI picks the kits and that counts as one AI request.
  return kitId ? build() : withUsage(auth, 'ai', build);
}

/** GET: the kits to choose from (before making a plan). */
export async function GET(_r: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireUser();
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;
  const project = await prisma.project.findFirst({ where: { id, userId: auth.appUser.id }, select: { id: true, planDraft: true } });
  if (!project) return NextResponse.json({ error: 'Project not found' }, { status: 404 });
  return NextResponse.json({ kits: await listPlanKits(), draft: readPlanDraft(project.planDraft) });
}

/** PUT: keep the plan draft (or clear it with { draft: null }). */
export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireUser();
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;
  const raw = await request.text();
  if (raw.length > 100_000) return NextResponse.json({ error: 'Plan too large' }, { status: 413 });
  const body = (() => { try { return JSON.parse(raw) as { draft?: unknown }; } catch { return null; } })();
  if (!body || !('draft' in body)) return NextResponse.json({ error: 'Invalid request' }, { status: 400 });
  const parsed = body.draft === null ? null : PlanDraftSchema.safeParse(body.draft);
  if (parsed && !parsed.success) return NextResponse.json({ error: 'Invalid plan' }, { status: 400 });
  const draft = parsed ? { ...parsed.data, savedAt: new Date().toISOString() } : null;
  const r = await prisma.project.updateMany({ where: { id, userId: auth.appUser.id }, data: { planDraft: draft ?? Prisma.DbNull } });
  if (!r.count) return NextResponse.json({ error: 'Project not found' }, { status: 404 });
  return NextResponse.json({ success: true, savedAt: draft?.savedAt ?? null });
}
