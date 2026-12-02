/**
 * POST /api/projects/:id/import-url { url, useAI? }
 * Copies the layout and style of a public web page into this project
 * (decided 1 Dec 2026: layout + style only — the page's text is rewritten
 * for the business and its images become placeholders).
 */
import { NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import { requireUser } from '@/lib/auth/server';
import { prisma } from '@/lib/prisma';
import { safeFetch, UnsafeUrlError } from '@/lib/security/safe-url';
import { htmlToSections, extractStyle, styleToKitSettings } from '@/lib/url-import/convert';
import { collectSlots, applySlots } from '@/lib/generator/slots';
import { deterministicFill, applySocialLinks } from '@/lib/generator/fill';
import { aiFill } from '@/lib/generator/ai-fill';
import { profileFromProject, brandFromProject } from '@/lib/generator/v2';
import { applyBrandToKitSettings } from '@/lib/generator/kit-style';
import { ensureUniqueIds } from '@/lib/editor/tree';

export const maxDuration = 60;

const MAX_HTML = 3_000_000;
const MAX_CSS = 600_000;
const HEADERS = { 'User-Agent': 'Mozilla/5.0 (compatible; SiteForgeLayoutCopy/1.0)', Accept: 'text/html,application/xhtml+xml' };

/** Read at most `max` bytes, stopping the download there (memory stays bounded). */
async function readCapped(res: Response, max: number): Promise<string> {
  const declared = Number(res.headers.get('content-length') || 0);
  if (declared > max * 4) throw new Error('Page too large');
  const reader = res.body?.getReader();
  if (!reader) return '';
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done || !value) break;
    const room = max - size;
    chunks.push(value.byteLength > room ? value.slice(0, room) : value);
    size += Math.min(value.byteLength, room);
    if (size >= max) { await reader.cancel().catch(() => {}); break; }
  }
  const all = new Uint8Array(size);
  let off = 0;
  for (const c of chunks) { all.set(c, off); off += c.byteLength; }
  return new TextDecoder('utf-8', { fatal: false }).decode(all);
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireUser();
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;
  const project = await prisma.project.findFirst({ where: { id, userId: auth.appUser.id } });
  if (!project) return NextResponse.json({ error: 'Project not found' }, { status: 404 });

  const body = await request.json().catch(() => null);
  const raw = typeof body?.url === 'string' ? body.url.trim() : '';
  if (!raw) return NextResponse.json({ error: 'Enter the address of the website to copy.' }, { status: 400 });
  const pageUrl = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;

  try {
    const res = await safeFetch(pageUrl, { headers: HEADERS }, { timeoutMs: 20000 });
    if (!res.ok) return NextResponse.json({ error: `That website answered with an error (${res.status}).` }, { status: 422 });
    if (!(res.headers.get('content-type') || '').includes('html')) return NextResponse.json({ error: 'That address is not a web page.' }, { status: 422 });
    const html = await readCapped(res, MAX_HTML).catch(() => '');
    if (!html) return NextResponse.json({ error: 'That page is too large or empty to copy.' }, { status: 422 });

    // Up to 4 linked stylesheets for colours and fonts.
    const base = new URL(res.url || pageUrl);
    const links = [...html.matchAll(/<link[^>]+rel=["']?stylesheet["']?[^>]*>/gi)]
      .map((m) => m[0].match(/href=["']([^"']+)["']/i)?.[1])
      .filter((h): h is string => Boolean(h) && !/fonts\.googleapis/.test(h!))
      .slice(0, 4);
    const cssTexts = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => m[1]);
    await Promise.all(links.map(async (href) => {
      try {
        const r = await safeFetch(new URL(href, base).toString(), { headers: { ...HEADERS, Accept: 'text/css' } }, { timeoutMs: 8000 });
        if (r.ok && (r.headers.get('content-type') || 'text/css').includes('css')) cssTexts.push(await readCapped(r, MAX_CSS));
      } catch { /* a stylesheet we can't read is fine */ }
    }));

    const sections = htmlToSections(html);
    if (sections.length < 2) {
      return NextResponse.json({ error: "Couldn't find a page layout there. The site may build its content with JavaScript only; try another page." }, { status: 422 });
    }

    const profile = profileFromProject(project);
    const slots = collectSlots(sections.map((s) => ({ node: s.node, role: s.role })));
    // Copied text is never kept: every slot gets the business's own text first; AI improves it.
    const replacements = deterministicFill(slots, profile, undefined, { replaceAll: true });
    let ai: { used: boolean; error?: string } = { used: false };
    if (body?.useAI !== false) {
      const r = await aiFill(slots, profile).catch((e) => ({ replacements: {}, used: false, error: String(e), slotsSent: 0 }));
      Object.assign(replacements, r.replacements);
      ai = { used: r.used, error: r.error };
    }
    let elements = applySlots(sections.map((s) => s.node), slots, replacements);
    elements = ensureUniqueIds(applySocialLinks(elements, profile.socialLinks));

    const style = extractStyle(html, cssTexts);
    const kitSettings = applyBrandToKitSettings(styleToKitSettings(style), brandFromProject(project));

    await prisma.project.update({
      where: { id },
      data: {
        status: 'PREVIEW',
        checkpoint: 'READY',
        elementorData: { version: '0.4', elements, source: { type: 'url', url: base.origin + base.pathname }, templateName: `Layout copied from ${base.hostname}` } as unknown as Prisma.InputJsonValue,
        kitSettings: kitSettings as Prisma.InputJsonValue,
        generatedContent: { slots: slots.length, replacements, ai, copiedFrom: base.hostname, generatedAt: new Date().toISOString() } as Prisma.InputJsonValue,
      },
    });

    return NextResponse.json({ success: true, sections: sections.map((s) => s.role), style, ai, slots: slots.length });
  } catch (error) {
    if (error instanceof UnsafeUrlError) return NextResponse.json({ error: `That address can't be used: ${error.message}` }, { status: 400 });
    console.error('[import-url] failed', error);
    return NextResponse.json({ error: "Couldn't load that website. Check the address and try again." }, { status: 502 });
  }
}
