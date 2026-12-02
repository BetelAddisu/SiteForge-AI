/**
 * POST /api/projects/:id/plan { mode: 'single' | 'mix' }
 * A plan to show before generating: which kit and why, which sections (mix), which pages.
 * One small AI request (kit choice + page ideas); works without AI too.
 */
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireUser } from '@/lib/auth/server';
import { listPlanKits, makePlan } from '@/lib/generator/plan';

export const maxDuration = 60;

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireUser();
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;
  const project = await prisma.project.findFirst({ where: { id, userId: auth.appUser.id } });
  if (!project) return NextResponse.json({ error: 'Project not found' }, { status: 404 });
  const body = await request.json().catch(() => ({}));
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
