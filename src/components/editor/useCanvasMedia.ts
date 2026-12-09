'use client';
/**
 * The client's imported photos for the editor canvas. Pages reference them as
 * "siteforge-media:<id>"; the canvas is a sandboxed frame that can't fetch from this app, so the
 * photos used on the page are loaded here (with the user's login) and embedded as data URLs.
 */
import { useEffect, useMemo, useState } from 'react';
import { collectMediaRefs } from '@/lib/social/media-ref';

/** Loaded photos are kept for the session; a failed load is forgotten so it is tried again later. */
const cache = new Map<string, Promise<string | null>>();
function load(url: string): Promise<string | null> {
  let p = cache.get(url);
  if (!p) {
    p = fetch(url)
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.blob();
      })
      .then((b) => new Promise<string>((res, rej) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result)); fr.onerror = rej; fr.readAsDataURL(b); }))
      .catch(() => { cache.delete(url); return null; });
    cache.set(url, p);
  }
  return p;
}

export const mediaUrl = (projectId: string, id: string, size: 'thumb' | 'preview' | 'full' = 'preview') =>
  `/api/projects/${encodeURIComponent(projectId)}/social/media/${encodeURIComponent(id)}?size=${size}`;

/** id → data URL for every photo referenced in `content` (empty until loaded). */
export function useCanvasMedia(projectId: string | undefined, content: unknown): Record<string, string> {
  const ids = useMemo(() => [...collectMediaRefs(content)].sort(), [content]);
  const key = ids.join(',');
  const [urls, setUrls] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!projectId || !ids.length) return;
    const missing = ids.filter((id) => !urls[id]);
    if (!missing.length) return;
    let live = true;
    Promise.all(missing.map(async (id) => [id, await load(mediaUrl(projectId, id))] as const)).then((pairs) => {
      if (!live) return;
      const got = pairs.filter((p): p is readonly [string, string] => Boolean(p[1]));
      if (got.length) setUrls((u) => ({ ...u, ...Object.fromEntries(got) }));
    });
    return () => { live = false; };
  }, [projectId, key]);
  return urls;
}
