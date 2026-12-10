/**
 * POST /api/projects/:id/import-url { url, useAI?, pages?, keep?: { text?, images?, backgrounds? }, rights? }
 * Copies the layout and style of a public web page into this project.
 * Default (decided 1 Dec 2026): layout + style only — the text is rewritten
 * for the business and images become free photos. Since 9 Dec (Betel) the
 * original text and images can be kept, only for sites the user owns or has
 * a licence for (`rights: true`); background colours can always be kept.
 */
import { NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { requireUser } from '@/lib/auth/server';
import { prisma } from '@/lib/prisma';
import { UnsafeUrlError } from '@/lib/security/safe-url';
import { fetchSite, menuLinks, SiteFetchError } from '@/lib/url-import/fetch-site';
import { fillStockPhotos } from '@/lib/brand/stock-photos';
import { createPage } from '@/lib/pages/store';
import { splitSiteParts } from '@/lib/pages/site';
import { htmlToSections, extractStyle, styleToKitSettings, type ConvertOptions } from '@/lib/url-import/convert';
import { buildCssIndex } from '@/lib/url-import/css-backgrounds';
import { collectSlots, applySlots } from '@/lib/generator/slots';
import { deterministicFill, applySocialLinks } from '@/lib/generator/fill';
import { aiFill } from '@/lib/generator/ai-fill';
import { profileFromProject, brandFromProject } from '@/lib/generator/v2';
import { applyBrandToKitSettings } from '@/lib/generator/kit-style';
import { ensureUniqueIds } from '@/lib/editor/tree';
import { withUsage } from '@/lib/usage/guard';

export const maxDuration = 300; // home + up to 4 more pages, each with AI text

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
  const keep = { text: body?.keep?.text === true, images: body?.keep?.images === true, backgrounds: body?.keep?.backgrounds === true };
  if ((keep.text || keep.images) && body?.rights !== true) {
    return NextResponse.json({ error: 'Keeping the original text or images is only allowed for your own website or a theme you have a licence for. Tick the licence box first.' }, { status: 400 });
  }

  return withUsage(auth, 'copy', async () => {
    try {
      const { html, cssTexts, base } = await fetchSite(pageUrl);

      const opts: ConvertOptions = { keepImages: keep.images, keepBackgrounds: keep.backgrounds, base, css: keep.backgrounds ? buildCssIndex(cssTexts, base) : undefined };
      const sections = htmlToSections(html, opts);
      if (sections.length < 2) {
        return NextResponse.json({ error: "Couldn't find a page layout there. The site may build its content with JavaScript only; try another page." }, { status: 422 });
      }

      const profile = profileFromProject(project);
      const slots = collectSlots(sections.map((s) => ({ node: s.node, role: s.role })));
      // Unless the user keeps the original text: every slot gets the business's own text first; AI improves it.
      const replacements = keep.text ? {} : deterministicFill(slots, profile, undefined, { replaceAll: true });
      let ai: { used: boolean; error?: string } = { used: false };
      if (!keep.text && body?.useAI !== false) {
        const r = await aiFill(slots, profile).catch((e) => ({ replacements: {}, used: false, error: String(e), slotsSent: 0 }));
        Object.assign(replacements, r.replacements);
        ai = { used: r.used, error: r.error };
      }
      let elements = applySlots(sections.map((s) => s.node), slots, replacements);
      elements = ensureUniqueIds(applySocialLinks(elements, profile.socialLinks));
      // Free photos that fit the business instead of grey placeholders.
      const photoQuery = [profile.industry, profile.mainService].filter(Boolean).join(' ') || profile.businessName;
      const photos = await fillStockPhotos(elements, photoQuery).catch(() => ({ tree: elements, filled: 0 }));
      elements = photos.tree;

      const style = extractStyle(html, cssTexts);
      const kitSettings = applyBrandToKitSettings(styleToKitSettings(style), brandFromProject(project));

      // Other pages (if any are kept) get the copied header/footer as the shared ones.
      const keepPages = body?.pages !== true && (await prisma.projectPage.count({ where: { projectId: id } })) > 0;
      const split = keepPages ? splitSiteParts(elements) : null;
      const homeElements = split ? split.body : elements;
      const siteParts = split ? (split.parts as unknown as Prisma.InputJsonValue) : Prisma.DbNull;
      await prisma.project.update({
        where: { id },
        data: {
          status: 'PREVIEW',
          checkpoint: 'READY',
          elementorData: { version: '0.4', elements: homeElements, source: { type: 'url', url: base.origin + base.pathname }, templateName: `Layout copied from ${base.hostname}` } as unknown as Prisma.InputJsonValue,
          siteParts,
          // The copied site's look replaces the kit's.
          kitId: null,
          templateId: null,
          kitSettings: kitSettings as Prisma.InputJsonValue,
          generatedContent: { slots: slots.length, replacements, ai, copiedFrom: base.hostname, kept: keep, ...(keep.text || keep.images ? { rightsConfirmedAt: new Date().toISOString() } : {}), generatedAt: new Date().toISOString() } as Prisma.InputJsonValue,
        },
      });

      // More pages from the site's menu (About, Services…), same treatment; shared header/footer.
      const created: string[] = [];
      if (body?.pages === true) {
        await prisma.projectPage.deleteMany({ where: { projectId: id } });
        await prisma.project.update({ where: { id }, data: { siteParts: Prisma.DbNull } });
        for (const link of menuLinks(html, base, 4)) {
          try {
            const sub = await fetchSite(link.url, { withCss: keep.backgrounds });
            const subOpts: ConvertOptions = { ...opts, base: sub.base, css: keep.backgrounds ? buildCssIndex([...cssTexts, ...sub.cssTexts], sub.base) : undefined };
            const subSections = htmlToSections(sub.html, subOpts).filter((x) => x.role !== 'header' && x.role !== 'footer');
            if (!subSections.length) continue;
            const subSlots = collectSlots(subSections.map((x) => ({ node: x.node, role: x.role })));
            const subRepl = keep.text ? {} : deterministicFill(subSlots, profile, undefined, { replaceAll: true });
            if (!keep.text && body?.useAI !== false) {
              const r = await aiFill(subSlots, profile, { budgetMs: 40_000 }).catch(() => null);
              if (r?.used) Object.assign(subRepl, r.replacements);
            }
            let subEls = ensureUniqueIds(applySocialLinks(applySlots(subSections.map((x) => x.node), subSlots, subRepl), profile.socialLinks));
            subEls = (await fillStockPhotos(subEls, photoQuery).catch(() => ({ tree: subEls }))).tree;
            const fresh = await prisma.project.findUniqueOrThrow({ where: { id }, select: { id: true, elementorData: true, siteParts: true } });
            const pg = await createPage(fresh, { title: link.label, elements: subEls });
            created.push(pg.title);
          } catch { /* a page that can't be copied is skipped */ }
        }
      }

      return NextResponse.json({ success: true, sections: sections.map((s) => s.role), style, ai, slots: slots.length, photos: photos.filled, pages: created });
    } catch (error) {
      if (error instanceof SiteFetchError) return NextResponse.json({ error: error.message }, { status: error.status });
      if (error instanceof UnsafeUrlError) return NextResponse.json({ error: `That address can't be used: ${error.message}` }, { status: 400 });
      console.error('[import-url] failed', error);
      return NextResponse.json({ error: "Couldn't load that website. Check the address and try again." }, { status: 502 });
    }
  });
}
