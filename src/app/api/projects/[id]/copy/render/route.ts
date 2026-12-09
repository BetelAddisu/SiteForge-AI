/**
 * GET /api/projects/:id/copy/render?page=slug&mode=preview|edit&nonce=…
 * The copied page with your edits, isolated (sandboxed: it can run its own
 * scripts but can't reach the app or your session).
 */
import { NextResponse } from 'next/server';
import { applyEdits, type SnapshotEdits } from '@/lib/snapshot/apply';
import { getCopyPage, listCopyPages, ownedProject } from '@/lib/snapshot/store';
import { inlineAssets } from '@/lib/snapshot/inline-assets';

export const maxDuration = 60;

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const r = await ownedProject(id);
  if ('error' in r) return r.error;
  const q = new URL(request.url).searchParams;
  const slug = q.get('page') ?? '';
  const p = await getCopyPage(id, slug);
  if (!p) return new NextResponse('Page not found', { status: 404 });
  const pages = await listCopyPages(id);
  const mode = q.get('mode') === 'edit' ? 'edit' : 'preview';
  const nonce = (q.get('nonce') ?? '').replace(/[^\w-]/g, '').slice(0, 40);
  const html = applyEdits(p.html, (p.edits ?? {}) as SnapshotEdits, {
    mode, nonce, pages: pages.map((x) => ({ slug: x.slug, sourceUrl: x.sourceUrl })),
    texts: p.texts as unknown as { id: number; text: string }[], linkFor: (s) => `?page=${encodeURIComponent(s)}${mode === 'edit' ? `&mode=edit&nonce=${nonce}` : ''}`,
  });
  // Stylesheets and fonts go inside the page: the isolated frame can't load them from the app.
  return new NextResponse(await inlineAssets(html), { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': 'sandbox allow-scripts allow-forms allow-popups', 'Cache-Control': 'no-store' } });
}
