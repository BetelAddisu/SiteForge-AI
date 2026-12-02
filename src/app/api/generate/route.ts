/**
 * Generation API
 * 
 * POST /api/generate - Start website generation (generator v2)
 * GET /api/generate/[projectId] - Get generation progress
 */

import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getPipelineProgress } from '@/lib/generator/pipeline';
import { handleGenerate } from '@/lib/generator/handle-request';
import { requireUser } from '@/lib/auth/server';


export const maxDuration = 300; // big kit pages + AI text can take over a minute (library import uses 300 too)

/** Start generation for a project (Generator page and project page). */
export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  return handleGenerate(typeof body?.projectId === 'string' ? body.projectId : undefined, { useAI: body?.useAI !== false });
}

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const projectId = searchParams.get('projectId');

    if (!projectId) {
      return NextResponse.json({ error: 'Project ID required' }, { status: 400 });
    }

    const auth = await requireUser();
    if (auth instanceof NextResponse) return auth;
    const owned = await prisma.project.findFirst({
      where: { id: projectId, userId: auth.appUser.id },
      select: { id: true },
    });
    if (!owned) {
      return NextResponse.json({ error: 'Project not found' }, { status: 404 });
    }

    const progress = await getPipelineProgress(projectId);

    return NextResponse.json(progress);
  } catch (error) {
    console.error('Progress check error:', error);
    return NextResponse.json({ 
      error: 'Failed to get progress', 
      message: String(error) 
    }, { status: 500 });
  }
}
