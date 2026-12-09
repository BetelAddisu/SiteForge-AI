/**
 * GET /api/projects/:id/copy/render?page=slug&mode=preview|edit&nonce=…
 * The copied page with your edits, isolated (sandboxed: it can run its own
 * scripts but can't reach the app or your session).
 */
import { NextResponse } from 'next/server';
import { applyEdits, type SnapshotEdits } from '@/lib/snapshot/apply';
import { getCopyPage, listCopyPages, ownedProject } from '@/lib/snapshot/store';
import { assetUrl } from '@/lib/snapshot/asset-proxy';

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
    mode, nonce, proxy: (u) => assetUrl(u, new URL(request.url).origin), pages: pages.map((x) => ({ slug: x.slug, sourceUrl: x.sourceUrl })),
    texts: p.texts as unknown as { id: number; text: string }[], linkFor: (s) => `?page=${encodeURIComponent(s)}${mode === 'edit' ? `&mode=edit&nonce=${nonce}` : ''}`,
  });
  return new NextResponse(html, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': 'sandbox allow-scripts allow-forms allow-popups', 'Cache-Control': 'no-store' } });
}
