/**
 * Shared HTTP handling for "generate this project": ownership, the
 * already-running check (with stale-run recovery) and honest status codes.
 */
import { NextResponse } from 'next/server';
import { prisma } from '../prisma';
import { requireUser } from '../auth/server';
import { generateSite, STALE_GENERATION_MS, type GenerateOptions } from './v2';
import { PlanInput } from './plan';

export async function handleGenerate(projectId: string | undefined, options: { useAI?: boolean; plan?: unknown; replacePages?: boolean } = {}): Promise<NextResponse> {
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

  // A plan from the "Plan my website" card: kit + (mix) section ids.
  const gen: GenerateOptions = { useAI: options.useAI };
  if (options.plan !== undefined) {
    const plan = PlanInput.safeParse(options.plan);
    if (!plan.success) {
      await prisma.project.update({ where: { id: projectId }, data: { status: project.status } }).catch(() => {});
      return NextResponse.json({ success: false, error: 'The plan is not valid. Make a new plan.' }, { status: 400 });
    }
    gen.kitId = plan.data.kitId;
    if (plan.data.mode === 'mix' || plan.data.mode === 'url') gen.sectionIds = plan.data.sections.map((x) => x.id);
    const st = plan.data.siteStyle;
    if (st && (Object.keys(st.colors).length || Object.keys(st.fonts).length)) gen.brandFallback = { primary: st.colors.primary, secondary: st.colors.secondary, text: st.colors.text, headingFont: st.fonts.heading, bodyFont: st.fonts.body };
  }
  // The plan re-creates the extra pages, so the old ones go (the user confirmed this in the browser).
  if (options.replacePages) await prisma.projectPage.deleteMany({ where: { projectId } });
  const result = await generateSite(projectId, gen);
  if (!result.ok) {
    const noLibrary = /library yet|no sections/i.test(result.error ?? '');
    return NextResponse.json({ success: false, error: result.error }, { status: noLibrary ? 422 : 500 });
  }
  return NextResponse.json({ success: true, ...result });
}
