/**
 * POST /api/projects/:id/brand/ai { hint? } → { tagline, mission, values, tone }
 * Suggests brand texts with the AI router (free providers, automatic fallback).
 * Nothing is saved: the user reviews the texts first.
 */
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { generateJson } from '@/lib/ai/router';
import { ownedProject } from '@/lib/snapshot/store';
import { brandOf } from '@/lib/brand/server';
import { withUsage } from '@/lib/usage/guard';

export const maxDuration = 60;

const Texts = z.object({
  tagline: z.string(),
  mission: z.string(),
  values: z.array(z.string()),
  tone: z.string(),
});

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const r = await ownedProject(id);
  if ('error' in r) return r.error;
  const p = r.project;
  const body = await request.json().catch(() => ({}));
  const hint = typeof body?.hint === 'string' ? body.hint.slice(0, 500) : '';
  const b = brandOf(p);
  const info = (p.businessInfo as Record<string, unknown> | null) ?? {};
  const facts = [
    `Business name: ${b.name}`,
    p.industry && `Industry: ${p.industry}`,
    p.description && `About: ${p.description}`,
    typeof info.location === 'string' && `Location: ${info.location}`,
    b.tagline && `Current tagline: ${b.tagline}`,
    hint && `Notes from the owner: ${hint}`,
  ].filter(Boolean).join('\n');
  return withUsage(r.auth, 'ai', async () => {
    const res = await generateJson(Texts, `Write brand guideline texts for this business.\n\n${facts}\n\nReturn JSON with:\n- tagline: max 8 words\n- mission: 2 short sentences about what the business does and for whom\n- values: 3 or 4 one- or two-word values\n- tone: 1–2 sentences describing how the brand talks\nUse simple, clear English. Don't invent facts like years, awards or numbers.`, { timeoutMs: 40_000 });
    if (!res.success || !res.data) return NextResponse.json({ error: res.error?.includes('No AI key') ? 'No AI service is set up.' : 'The AI could not write the texts right now. Please try again later.' }, { status: 502 });
    const d = res.data;
    return NextResponse.json({
      tagline: d.tagline.slice(0, 140),
      mission: d.mission.slice(0, 600),
      values: d.values.map((v) => v.slice(0, 80)).filter(Boolean).slice(0, 6),
      tone: d.tone.slice(0, 600),
      provider: res.provider,
    });
  });
}
