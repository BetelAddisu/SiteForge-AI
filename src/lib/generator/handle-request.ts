/**
 * Shared HTTP handling for "generate this project": ownership, the
 * already-running check (with stale-run recovery) and honest status codes.
 */
import { NextResponse } from 'next/server';
import { prisma } from '../prisma';
import { requireUser } from '../auth/server';
import { withUsage } from '../usage/guard';
import { generateSite, STALE_GENERATION_MS, type GenerateOptions } from './v2';
import { PlanInput } from './plan';

export async function handleGenerate(projectId: string | undefined, options: { useAI?: boolean; plan?: unknown; replacePages?: boolean; photos?: boolean } = {}): Promise<Response> {
  const auth = await requireUser();
  if (auth instanceof NextResponse) return auth;
  if (!projectId) return NextResponse.json({ success: false, error: 'Project ID required' }, { status: 400 });

  const project = await prisma.project.findFirst({ where: { id: projectId, userId: auth.appUser.id } });
  if (!project) return NextResponse.json({ success: false, error: 'Project not found' }, { status: 404 });
  // One website generation per call counts against the daily limit (given back if it didn't run).
  return withUsage(auth, 'site', async ({ giveBack }) => {
    // Claim the run atomically so a double click can't start two generations.
    const staleBefore = new Date(Date.now() - STALE_GENERATION_MS);
    const claimed = await prisma.project.updateMany({
      where: { id: projectId, OR: [{ status: { not: 'GENERATING' } }, { updatedAt: { lt: staleBefore } }] },
      data: { status: 'GENERATING' },
    });
    if (claimed.count === 0) {
      giveBack();
      return NextResponse.json({ success: false, error: 'Generation is already running for this project. Try again in a minute.' }, { status: 409 });
    }

    // A plan from the "Plan my website" card: kit + (mix) section ids.
    const gen: GenerateOptions = { useAI: options.useAI, photos: options.photos };
    if (options.plan !== undefined) {
      const plan = PlanInput.safeParse(options.plan);
      if (!plan.success) {
        await prisma.project.update({ where: { id: projectId }, data: { status: project.status } }).catch(() => {});
        giveBack();
        return NextResponse.json({ success: false, error: 'The plan is not valid. Make a new plan.' }, { status: 400 });
      }
      gen.kitId = plan.data.kitId;
      if (plan.data.mode === 'mix' || plan.data.mode === 'url') gen.sectionIds = plan.data.sections.map((x) => x.id);
      const st = plan.data.siteStyle;
      if (st && (Object.keys(st.colors).length || Object.keys(st.fonts).length)) gen.brandFallback = { primary: st.colors.primary, secondary: st.colors.secondary, text: st.colors.text, headingFont: st.fonts.heading, bodyFont: st.fonts.body };
    }
    // The plan re-creates the extra pages; the old ones are deleted only if generation succeeds.
    if (options.replacePages) gen.replacePages = true;
    const result = await generateSite(projectId, gen);
    if (!result.ok) {
      const noLibrary = /library yet|no sections/i.test(result.error ?? '');
      if (noLibrary) giveBack();
      return NextResponse.json({ success: false, error: result.error }, { status: noLibrary ? 422 : 500 });
    }
    return NextResponse.json({ success: true, ...result });
  });
}
