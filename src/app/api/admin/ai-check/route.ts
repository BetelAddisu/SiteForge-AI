/**
 * Admin: send one tiny request to each configured AI provider and report
 * which ones answer (and how fast). Uses one request per provider.
 */
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAdmin } from '@/lib/auth/server';
import { activeModel, generateJson, listProviders } from '@/lib/ai/router';

export const maxDuration = 60;

const Ping = z.object({ ok: z.boolean(), word: z.string() });

export async function POST() {
  const admin = await requireAdmin();
  if (admin instanceof NextResponse) return admin;
  const configured = listProviders().filter((p) => p.configured);
  const results = await Promise.all(configured.map(async (p) => {
    const t = Date.now();
    const r = await generateJson(Ping, 'Reply with {"ok": true, "word": "hello"} as JSON.', { only: [p.id], timeoutMs: 25_000 });
    return { id: p.id, ok: r.success, ms: Date.now() - t, model: activeModel(p.id), ...(r.success ? {} : { error: (r.tried[0]?.error ?? r.error ?? '').slice(0, 200) }) };
  }));
  return NextResponse.json({ results });
}
