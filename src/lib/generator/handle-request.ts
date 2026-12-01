/**
 * Shared HTTP handling for "generate this project": ownership, the
 * already-running check (with stale-run recovery) and honest status codes.
 */
import { NextResponse } from 'next/server';
import { prisma } from '../prisma';
import { requireUser } from '../auth/server';
import { generateSite, STALE_GENERATION_MS } from './v2';

export async function handleGenerate(projectId: string | undefined, options: { useAI?: boolean } = {}): Promise<NextResponse> {
  const auth = await requireUser();
  if (auth instanceof NextResponse) return auth;
  if (!projectId) return NextResponse.json({ success: false, error: 'Project ID required' }, { status: 400 });

  const project = await prisma.project.findFirst({ where: { id: projectId, userId: auth.appUser.id } });
  if (!project) return NextResponse.json({ success: false, error: 'Project not found' }, { status: 404 });
  // Claim the run atomically so a double click can't start two generations.
  const staleBefore = new Date(Date.now() - STALE_GENERATION_MS);
  const claimed = await prisma.project.updateMany({
    where: { id: projectId, OR: [{ status: { not: 'GENERATING' } }, { updatedAt: { lt: staleBefore } }] },
    data: { status: 'GENERATING' },
  });
  if (claimed.count === 0) {
    return NextResponse.json({ success: false, error: 'Generation is already running for this project. Try again in a minute.' }, { status: 409 });
  }

  const result = await generateSite(projectId, options);
  if (!result.ok) {
    const noLibrary = /library yet|no sections/i.test(result.error ?? '');
    return NextResponse.json({ success: false, error: result.error }, { status: noLibrary ? 422 : 500 });
  }
  return NextResponse.json({ success: true, ...result });
}
