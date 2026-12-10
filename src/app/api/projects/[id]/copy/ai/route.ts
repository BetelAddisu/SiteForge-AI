/**
 * POST /api/projects/:id/copy/ai { page, instruction? }
 * AI writes new text for every text on a copied page, for this business.
 * Returns suggestions only; the editor applies them when you accept.
 */
import { NextResponse } from 'next/server';
import { aiFill } from '@/lib/generator/ai-fill';
import { profileFromProject } from '@/lib/generator/v2';
import type { Slot, SlotKind } from '@/lib/generator/slots';
import type { SnapshotText } from '@/lib/snapshot/capture';
import { getCopyPage, ownedProject } from '@/lib/snapshot/store';
import { withUsage } from '@/lib/usage/guard';

export const maxDuration = 120;

const KIND: Record<SnapshotText['kind'], SlotKind> = { heading: 'heading', text: 'text', button: 'button', label: 'label' } as Record<SnapshotText['kind'], SlotKind>;

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const r = await ownedProject(id);
  if ('error' in r) return r.error;
  const body = await request.json().catch(() => ({}));
  const p = typeof body?.page === 'string' ? await getCopyPage(id, body.page) : null;
  if (!p) return NextResponse.json({ error: 'Page not found' }, { status: 404 });
  const only = Array.isArray(body?.ids) ? new Set((body.ids as unknown[]).map(Number)) : null;
  const texts = (p.texts as unknown as SnapshotText[]).filter((t) => (!only || only.has(t.id)) && t.text.length > 1 && !/^[\d\s.,:+%$€£-]+$/.test(t.text));
  const slots: Slot[] = texts.slice(0, 400).map((t) => ({
    key: `t${t.id}`, nodeId: String(t.id), path: 'text', kind: KIND[t.kind] ?? 'text', html: false, original: t.text, plain: t.text, sectionIndex: 0, role: 'other', widgetType: t.tag,
  }));
  if (!slots.length) return NextResponse.json({ error: 'No text to rewrite on this page.' }, { status: 400 });
  const instruction = typeof body?.instruction === 'string' ? body.instruction.replace(/[\r\n]+/g, ' ').slice(0, 300) : '';
  return withUsage(r.auth, 'ai', async () => {
    const res = await aiFill(slots, profileFromProject(r.project), { instruction, budgetMs: 100_000 });
    if (!res.used) return NextResponse.json({ error: res.error || 'AI could not write text right now. Try again in a minute.' }, { status: 502 });
    const suggestions: Record<string, string> = {};
    for (const [k, v] of Object.entries(res.replacements)) if (k.startsWith('t') && v) suggestions[k.slice(1)] = v;
    return NextResponse.json({ suggestions, providers: res.providers ?? [] });
  });
}
