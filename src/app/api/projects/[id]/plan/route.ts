/**
 * POST /api/projects/:id/plan { mode: 'single' | 'mix' }
 * A plan to show before generating: which kit and why, which sections (mix), which pages.
 * One small AI request (kit choice + page ideas); works without AI too.
 */
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireUser } from '@/lib/auth/server';
import { listPlanKits, makePlan, makeUrlPlan } from '@/lib/generator/plan';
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
  const plan = await makePlan(project, body?.mode === 'mix' ? 'mix' : 'single', typeof body?.kitId === 'string' && body.kitId ? body.kitId : undefined);
  if (!plan) return NextResponse.json({ error: 'No template kits are in the library yet.' }, { status: 422 });
  const pageCount = await prisma.projectPage.count({ where: { projectId: id } });
  return NextResponse.json({ plan, existingPages: pageCount, kits: await listPlanKits() });
}

/** GET: the kits to choose from (before making a plan). */
export async function GET(_r: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireUser();
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;
  const project = await prisma.project.findFirst({ where: { id, userId: auth.appUser.id }, select: { id: true } });
  if (!project) return NextResponse.json({ error: 'Project not found' }, { status: 404 });
  return NextResponse.json({ kits: await listPlanKits() });
}
