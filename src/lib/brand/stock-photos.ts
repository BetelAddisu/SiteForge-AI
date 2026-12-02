/**
 * Fill placeholder images with free Unsplash photos that fit the business
 * (one search per page; Unsplash asks for hot-linked images + credit, kept in alt).
 */
import type { EditorNode } from '../editor/tree';
import { searchUnsplash } from '../media';

const isPlaceholder = (url: unknown) => typeof url === 'string' && (url.startsWith('data:image/svg+xml') || url === '' || /placeholder/i.test(url));

export function placeholderCount(tree: EditorNode[]): number {
  let n = 0;
  const walk = (ns: EditorNode[]) => ns.forEach((x) => { if (x.widgetType === 'image' && isPlaceholder((x.settings?.image as { url?: string } | undefined)?.url)) n++; if (x.elements) walk(x.elements); });
  walk(tree);
  return n;
}

export async function fillStockPhotos(tree: EditorNode[], query: string, accessKey = process.env.UNSPLASH_ACCESS_KEY): Promise<{ tree: EditorNode[]; filled: number }> {
  const need = placeholderCount(tree);
  if (!need || !accessKey || !query.trim()) return { tree, filled: 0 };
  const res = await searchUnsplash({ query: query.slice(0, 80), limit: Math.min(30, Math.max(need, 6)), orientation: 'landscape' }, accessKey).catch(() => null);
  const photos = res?.success ? res.images ?? [] : [];
  if (!photos.length) return { tree, filled: 0 };
  let i = 0;
  const walk = (ns: EditorNode[]): EditorNode[] => ns.map((x) => {
    let n = x;
    const img = x.settings?.image as { url?: string } | undefined;
    if (x.widgetType === 'image' && isPlaceholder(img?.url)) {
      const p = photos[i++ % photos.length];
      n = { ...x, settings: { ...x.settings, image: { url: p.url, id: '', alt: `Photo by ${p.photographer} on Unsplash` } } };
    }
    return n.elements?.length ? { ...n, elements: walk(n.elements) } : n;
  });
  const out = walk(tree);
  return { tree: out, filled: Math.min(i, need) };
}
