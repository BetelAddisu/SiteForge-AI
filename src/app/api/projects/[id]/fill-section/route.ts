/**
 * POST /api/projects/:id/fill-section  { section, role, useAI?, rewrite?, instruction? }
 * rewrite: keep the current text as the base and let AI rewrite it (editor's "Rewrite with AI"),
 * optionally following the editor's instruction ("shorter", "friendlier", "in Amharic"…).
 * Rewrites a section's text for this project's business (same rules as
 * generation: real facts, no invented people, no lorem ipsum). Used when a
 * section is inserted from the library.
 */
import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth/server';
import { prisma } from '@/lib/prisma';
import type { EditorNode } from '@/lib/editor/tree';
import { SECTION_ROLES, type SectionRole } from '@/lib/library/sections';
import { collectSlots, applySlots } from '@/lib/generator/slots';
import { deterministicFill, applySocialLinks, sweepLorem } from '@/lib/generator/fill';
import { aiFill } from '@/lib/generator/ai-fill';
import { profileFromProject } from '@/lib/generator/v2';
import { withUsage } from '@/lib/usage/guard';

export const maxDuration = 120;

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireUser();
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;
  const project = await prisma.project.findFirst({ where: { id, userId: auth.appUser.id } });
  if (!project) return NextResponse.json({ error: 'Project not found' }, { status: 404 });

  const body = await request.json().catch(() => null);
  const section = body?.section as EditorNode | undefined;
  if (!section || typeof section !== 'object' || typeof section.elType !== 'string') {
    return NextResponse.json({ error: 'section is required' }, { status: 400 });
  }
  if (JSON.stringify(section).length > 600_000) return NextResponse.json({ error: 'Section too large' }, { status: 413 });
  const role: SectionRole = SECTION_ROLES.includes(body?.role) ? body.role : 'other';

  const profile = profileFromProject(project);
  const slots = collectSlots([{ node: section, role }], 120);
  const rewrite = body?.rewrite === true;
  const instruction = typeof body?.instruction === 'string' ? body.instruction.replace(/[\r\n]+/g, ' ').trim().slice(0, 300) : '';
  const replacements: Record<string, string> = rewrite ? {} : deterministicFill(slots, profile, undefined, { replaceAll: true });
  const finish = (ai: { used: boolean; error?: string }) => {
    const [filled] = sweepLorem(applySocialLinks(applySlots([section], slots, replacements), profile.socialLinks), profile).tree;
    return NextResponse.json({ section: filled, slots: slots.length, ai });
  };
  // AI only when asked; only then does it count against the daily AI limit.
  if (!((body?.useAI === true || rewrite) && slots.length)) return finish({ used: false });
  return withUsage(auth, 'ai', async ({ giveBack }) => {
    const r = await aiFill(slots, profile, { instruction }).catch((e) => ({ replacements: {}, used: false, error: String(e), slotsSent: 0 }));
    Object.assign(replacements, r.replacements);
    if (rewrite && !r.used) return NextResponse.json({ error: r.error || 'AI could not rewrite this section right now.' }, { status: 502 });
    // AI asked for but not used (quota, no answer): plain text was filled instead, so give the use back.
    if (!r.used) giveBack();
    return finish({ used: r.used, error: r.error });
  });
}
