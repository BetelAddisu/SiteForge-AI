/**
 * Exact copy of a website you own or have a licence for.
 *  POST { url, rights: true, pages?: boolean }  copy the page (+ up to 5 menu pages)
 *  GET  ?page=slug                              pages list, or one page's texts/images/edits
 *  PUT  { page, edits }                         save your text/image changes
 *  DELETE                                       remove the copied pages
 */
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { fetchSite, menuLinks, SiteFetchError, normaliseUrl } from '@/lib/url-import/fetch-site';
import { UnsafeUrlError } from '@/lib/security/safe-url';
import { capture, type SnapshotImage, type SnapshotText } from '@/lib/snapshot/capture';
import { asJson, cleanEdits, getCopyPage, listCopyPages, ownedProject } from '@/lib/snapshot/store';
import { uniqueSlug } from '@/lib/pages/site';
import { withUsage } from '@/lib/usage/guard';

export const maxDuration = 120;
const MAX_PAGES = 6;

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const r = await ownedProject(id);
  if ('error' in r) return r.error;
  const body = await request.json().catch(() => ({}));
  const url = typeof body?.url === 'string' ? body.url.trim() : '';
  if (!url) return NextResponse.json({ error: 'Paste the address of the website.' }, { status: 400 });
  if (body?.rights !== true) return NextResponse.json({ error: 'Exact copies are only for websites you own or themes you have a licence for. Please confirm that first.' }, { status: 400 });
  const note = `Confirmed by the user on ${new Date().toISOString().slice(0, 10)}: own site or licensed theme (${normaliseUrl(url)}).`;

  return withUsage(r.auth, 'copy', async () => {
    try {
      const home = await fetchSite(url, { withCss: false });
      const targets: { url: string; label: string }[] = [{ url: home.base.origin + home.base.pathname, label: 'Home' }];
      if (body?.pages !== false) targets.push(...menuLinks(home.html, home.base, MAX_PAGES - 1));
      const taken: string[] = [];
      const saved: { slug: string; title: string; texts: number; images: number; forms: number }[] = [];
      await prisma.snapshotPage.deleteMany({ where: { projectId: id } });
      for (const [i, t] of targets.entries()) {
        try {
          const html = i === 0 ? home.html : (await fetchSite(t.url, { withCss: false })).html;
          const c = capture(html, t.url);
          if (c.texts.length < 2) continue;
          const slug = i === 0 ? '' : uniqueSlug(t.label, ['', ...taken]);
          taken.push(slug);
          await prisma.snapshotPage.create({ data: { projectId: id, slug, title: i === 0 ? 'Home' : t.label, position: i, sourceUrl: t.url, html: c.html, texts: asJson(c.texts), images: asJson(c.images), rightsNote: note } });
          saved.push({ slug, title: i === 0 ? 'Home' : t.label, texts: c.texts.length, images: c.images.length, forms: c.forms });
        } catch { /* a page that can't be copied is skipped */ }
      }
      if (!saved.length) return NextResponse.json({ error: "Couldn't copy that page: it has almost no text in its HTML (it may build everything with JavaScript)." }, { status: 422 });
      await prisma.project.update({ where: { id }, data: { status: 'PREVIEW' } });
      return NextResponse.json({ success: true, pages: saved });
    } catch (e) {
      if (e instanceof SiteFetchError) return NextResponse.json({ error: e.message }, { status: e.status });
      if (e instanceof UnsafeUrlError) return NextResponse.json({ error: `That address can't be used: ${e.message}` }, { status: 400 });
      console.error('[copy] failed', e);
      return NextResponse.json({ error: "Couldn't load that website. Check the address and try again." }, { status: 502 });
    }
  });
}

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const r = await ownedProject(id);
  if ('error' in r) return r.error;
  const slug = new URL(request.url).searchParams.get('page');
  if (slug === null) return NextResponse.json({ pages: await listCopyPages(id) });
  const p = await getCopyPage(id, slug);
  if (!p) return NextResponse.json({ error: 'Page not found' }, { status: 404 });
  return NextResponse.json({ page: { slug: p.slug, title: p.title, sourceUrl: p.sourceUrl, texts: p.texts, images: p.images, edits: p.edits, rightsNote: p.rightsNote } });
}

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const r = await ownedProject(id);
  if ('error' in r) return r.error;
  const body = await request.json().catch(() => ({}));
  const p = typeof body?.page === 'string' ? await getCopyPage(id, body.page) : null;
  if (!p) return NextResponse.json({ error: 'Page not found' }, { status: 404 });
  const edits = cleanEdits(body?.edits, new Set((p.texts as unknown as SnapshotText[]).map((t) => t.id)), new Set((p.images as unknown as SnapshotImage[]).map((t) => t.id)));
  await prisma.snapshotPage.update({ where: { id: p.id }, data: { edits: asJson(edits) } });
  return NextResponse.json({ success: true });
}

export async function DELETE(_r: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const r = await ownedProject(id);
  if ('error' in r) return r.error;
  await prisma.snapshotPage.deleteMany({ where: { projectId: id } });
  return NextResponse.json({ success: true });
}
