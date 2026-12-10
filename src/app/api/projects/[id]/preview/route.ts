import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireUser } from '@/lib/auth/server';
import { generatePreview } from '@/lib/preview';

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const auth = await requireUser();
    if (auth instanceof NextResponse) return auth;
    const appUser = auth.appUser;

    const project = await prisma.project.findFirst({ where: { id, userId: appUser.id } });
    if (!project) return NextResponse.json({ error: 'Project not found' }, { status: 404 });
    if (!project.elementorData) return NextResponse.json({ error: 'No generated content yet. Generate the website first.' }, { status: 400 });

    const elementorData = project.elementorData as { elements?: unknown[] };
    const brandTokens = project.brandTokens as { colors?: { primary?: string; secondary?: string }; typography?: { headingFont?: string; bodyFont?: string } } | undefined;

    const result = await generatePreview({
      projectId: id,
      elementorData: elementorData.elements ?? [],
      stylePreset: project.stylePreset ?? undefined,
      brandTokens,
    });

    if (!result.success) return NextResponse.json({ error: result.error || 'Preview generation failed' }, { status: 500 });
    return NextResponse.json({ success: true, previewUrl: result.previewUrl });
  } catch (error) {
    console.error('Error generating preview:', error);
    return NextResponse.json({ error: 'Failed to generate preview' }, { status: 500 });
  }
}
