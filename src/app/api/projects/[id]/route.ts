import { validLogo } from '@/lib/brand/logo';
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireUser } from '@/lib/auth/server';
import { SITE_LANGUAGES } from '@/lib/fonts/web-fonts';
import { deleteProjectSocialFiles } from '@/lib/social/store';

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const auth = await requireUser();
    if (auth instanceof NextResponse) return auth;
    const appUser = auth.appUser;

    const project = await prisma.project.findFirst({
      where: { id, userId: appUser.id },
    });

    if (!project) {
      return NextResponse.json({ error: 'Project not found' }, { status: 404 });
    }

    return NextResponse.json({ project });
  } catch (error) {
    console.error('Error fetching project:', error);
    return NextResponse.json({ error: 'Failed to fetch project' }, { status: 500 });
  }
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const auth = await requireUser();
    if (auth instanceof NextResponse) return auth;
    const appUser = auth.appUser;

    const body = await request.json();
    const { 
      businessName, 
      industry, 
      description,
      status,
      stylePreset,
      brandColors,
      businessInfo,
      checkpoint,
      previewImage,
      generatedContent,
      elementorData,
      logo,
      language,
    } = body;
    // Language of the website texts (AI writes in it): merged into businessInfo.contentPreferences.
    if (language !== undefined && !(typeof language === 'string' && SITE_LANGUAGES.includes(language))) return NextResponse.json({ error: 'Unknown language' }, { status: 400 });
    const logoValue = validLogo(logo);
    if (logo !== undefined && logoValue === undefined) return NextResponse.json({ error: 'The logo must be a PNG, JPG or WebP image under 500 KB.' }, { status: 400 });

    const existing = await prisma.project.findFirst({
      where: { id, userId: appUser.id },
    });
    if (!existing) return NextResponse.json({ error: 'Project not found' }, { status: 404 });

    let info = businessInfo !== undefined ? (typeof businessInfo === 'string' ? JSON.parse(businessInfo) : businessInfo) : undefined;
    if (language !== undefined) {
      const base = (info ?? existing.businessInfo ?? {}) as Record<string, unknown>;
      info = { ...base, contentPreferences: { ...((base.contentPreferences as Record<string, unknown> | undefined) ?? {}), language } };
    }

    const project = await prisma.project.update({
      where: { id },
      data: {
        ...(logoValue !== undefined && { logo: logoValue }),
        ...(businessName !== undefined && { businessName }),
        ...(industry !== undefined && { industry }),
        ...(description !== undefined && { description }),
        ...(status !== undefined && { status }),
        ...(stylePreset !== undefined && { stylePreset }),
        ...(brandColors !== undefined && { brandColors: typeof brandColors === 'string' ? JSON.parse(brandColors) : brandColors }),
        ...(info !== undefined && { businessInfo: info }),
        ...(checkpoint !== undefined && { checkpoint }),
        ...(previewImage !== undefined && { previewImage }),
        ...(generatedContent !== undefined && { generatedContent: typeof generatedContent === 'string' ? JSON.parse(generatedContent) : generatedContent }),
        ...(elementorData !== undefined && { elementorData: typeof elementorData === 'string' ? JSON.parse(elementorData) : elementorData }),
      },
    });

    return NextResponse.json({ project });
  } catch (error) {
    console.error('Error updating project:', error);
    return NextResponse.json({ error: 'Failed to update project' }, { status: 500 });
  }
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const auth = await requireUser();
    if (auth instanceof NextResponse) return auth;
    const appUser = auth.appUser;

    const existing = await prisma.project.findFirst({
      where: { id, userId: appUser.id },
    });
    if (!existing) return NextResponse.json({ error: 'Project not found' }, { status: 404 });

    // Imported social photos live in storage, not in the database rows that cascade.
    await deleteProjectSocialFiles(id).catch((err) => console.error('Could not delete social photo files', err));
    await prisma.project.delete({
      where: { id },
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Error deleting project:', error);
    return NextResponse.json({ error: 'Failed to delete project' }, { status: 500 });
  }
}
