import { NextResponse } from 'next/server';
import { handleGenerate } from '@/lib/generator/handle-request';
import { prisma } from '@/lib/prisma';
import { requireUser } from '@/lib/auth/server';
export const maxDuration = 300; // big kit pages + AI text can take over a minute (library import uses 300 too)

// POST - Trigger generation for a project (generator v2)
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = await request.json().catch(() => ({}));
  return handleGenerate(id, { useAI: body?.useAI !== false, plan: body?.plan, replacePages: body?.replacePages === true, photos: body?.photos !== false });
}

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    
    // Auth check
    const auth = await requireUser();
    if (auth instanceof NextResponse) return auth;
    const appUser = auth.appUser;

    const project = await prisma.project.findFirst({
      where: { id, userId: appUser.id },
    });

    if (!project) {
      return NextResponse.json({ error: 'Project not found' }, { status: 404 });
    }

    // Return current status
    return NextResponse.json({
      status: project.status,
      previewUrl: project.previewImage,
      checkpoint: project.checkpoint,
      hasContent: !!project.elementorData,
    });
  } catch (error) {
    console.error('Error getting generation status:', error);
    return NextResponse.json({ error: 'Failed to get status' }, { status: 500 });
  }
}
