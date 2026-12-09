/**
 * Put library photos into a site: kit demo pictures (often broken links to
 * the kit maker's demo site, or about another business) become photos that
 * fit the business. Headers/footers (logos) and small images (icons) stay.
 * Pure, unit-tested.
 */
import type { EditorNode } from '../editor/tree';

export interface LibraryPhoto { url: string; alt: string; width: number; height: number }

export const isDemoImageUrl = (u: unknown): u is string => typeof u === 'string' && (/^https?:\/\/.+\.(jpe?g|png|webp|avif)(\?|$)/i.test(u) || u.startsWith('data:image/svg+xml') || /placeholder/i.test(u));
const looksLikeLogo = (s: Record<string, unknown>, url: string) => /logo|icon|favicon|badge|sign(ature)?|avatar/i.test(url) || /logo/i.test(String((s as { _css_classes?: string })._css_classes ?? ''));
/** Images shown small on purpose (e.g. 60 px icons) aren't photos. */
const isSmall = (s: Record<string, unknown>) => {
  const w = s.width as { size?: number | string; unit?: string } | undefined;
  return Boolean(w && w.unit === 'px' && Number(w.size) > 0 && Number(w.size) < 140);
};

export interface ReplaceResult { tree: EditorNode[]; replaced: number }

/**
 * Replace photos in `sections` (one tree per section, with its role). Each
 * photo is used once while there are enough; wide spots prefer landscape.
 */
export function replacePhotos(
  sections: { node: EditorNode; role?: string }[],
  photos: LibraryPhoto[],
  opts: {
    /** Extra pictures that may be replaced (e.g. earlier stock photos, whose links have no file extension). */
    alsoReplace?: (url: string) => boolean;
    /** Decide alone which pictures may be replaced (instead of "any picture link" + alsoReplace). */
    canReplace?: (url: string) => boolean;
  } = {},
): ReplaceResult & { nodes: EditorNode[] } {
  if (!photos.length) return { tree: sections.map((s) => s.node), nodes: sections.map((s) => s.node), replaced: 0 };
  const isImageUrl = (u: unknown): u is string =>
    typeof u === 'string' && (opts.canReplace ? opts.canReplace(u) : isDemoImageUrl(u) || Boolean(opts.alsoReplace?.(u)));
  const landscape = photos.filter((p) => p.width >= p.height);
  const portrait = photos.filter((p) => p.width < p.height);
  let li = 0, pi = 0, replaced = 0;
  const next = (wide: boolean): LibraryPhoto => {
    const pool = wide || !portrait.length ? (landscape.length ? landscape : photos) : portrait;
    const p = pool === portrait ? portrait[pi++ % portrait.length] : pool[li++ % pool.length];
    replaced++;
    return p;
  };
  const swap = (img: unknown, wide: boolean) => {
    const p = next(wide);
    return { ...(img && typeof img === 'object' ? img : {}), url: p.url, id: '', alt: p.alt };
  };

  const walk = (n: EditorNode): EditorNode => {
    let s = n.settings ?? {};
    const img = s.image as { url?: string } | undefined;
    if ((n.widgetType === 'image' || n.widgetType === 'image-box') && isImageUrl(img?.url) && !looksLikeLogo(s, img!.url!) && !isSmall(s)) {
      s = { ...s, image: swap(img, n.widgetType === 'image') };
    }
    if (n.widgetType === 'image-carousel' && Array.isArray(s.carousel)) {
      s = { ...s, carousel: (s.carousel as { url?: string }[]).map((c) => (isImageUrl(c?.url) ? swap(c, true) : c)) };
    }
    if ((n.widgetType === 'image-gallery' || n.widgetType === 'basic-gallery') && Array.isArray(s.wp_gallery)) {
      s = { ...s, wp_gallery: (s.wp_gallery as { url?: string }[]).map((c) => (isImageUrl(c?.url) ? swap(c, false) : c)) };
    }
    // Section / container background photos.
    const bg = s.background_image as { url?: string } | undefined;
    if (n.elType !== 'widget' && s.background_background === 'classic' && isImageUrl(bg?.url) && !/pattern|shape|texture|dots|noise|line|wave|\.svg/i.test(bg!.url!)) {
      s = { ...s, background_image: swap(bg, true) };
    }
    const elements = n.elements?.map(walk) ?? n.elements;
    return s === n.settings && elements === n.elements ? n : { ...n, settings: s, elements };
  };

  const nodes = sections.map((sec) => (sec.role === 'header' || sec.role === 'footer' ? sec.node : walk(sec.node)));
  return { tree: nodes, nodes, replaced };
}
