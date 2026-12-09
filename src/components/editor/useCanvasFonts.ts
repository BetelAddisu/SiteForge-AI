'use client';
/**
 * Fonts for the editor canvas. The canvas is a sandboxed frame that can't fetch files from this
 * app, so uploaded brand fonts and the Amharic font are loaded here and passed in as data URLs.
 * The Amharic font (≈200 KB) is only loaded once the page contains Amharic letters.
 */
import { useEffect, useMemo, useState } from 'react';
import { ETHIOPIC_FILE, hasEthiopic, type FontFace } from '@/lib/fonts/web-fonts';

export type FontLink = { family: string; url: string; format?: string };

const cache = new Map<string, Promise<string | null>>();
function asDataUrl(url: string): Promise<string | null> {
  if (!cache.has(url)) {
    cache.set(url, fetch(url)
      .then((r) => (r.ok ? r.blob() : null))
      .then((b) => b && new Promise<string>((res, rej) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result)); fr.onerror = rej; fr.readAsDataURL(b); }))
      .catch(() => { cache.delete(url); return null; }));
  }
  return cache.get(url)!;
}

export function useCanvasFonts(fontFiles: FontLink[] | undefined, content: unknown) {
  const [faces, setFaces] = useState<FontFace[]>([]);
  const [ethiopicSrc, setEthiopicSrc] = useState<string | null>(null);
  const filesKey = (fontFiles ?? []).map((f) => `${f.family}|${f.url}`).join('\n');

  useEffect(() => {
    let live = true;
    const files = fontFiles ?? [];
    if (!files.length) { setFaces([]); return; }
    Promise.all(files.map(async (f) => ({ family: f.family, format: f.format, src: await asDataUrl(f.url) })))
      .then((list) => { if (live) setFaces(list.flatMap((f) => (f.src ? [{ family: f.family, format: f.format, src: f.src }] : []))); });
    return () => { live = false; };
  }, [filesKey]);

  // Check for Amharic letters only until the font is loaded (then it stays).
  const needEthiopic = useMemo(() => !ethiopicSrc && hasEthiopic(JSON.stringify(content ?? '')), [content, ethiopicSrc]);
  useEffect(() => {
    if (!needEthiopic) return;
    let live = true;
    asDataUrl(ETHIOPIC_FILE).then((src) => { if (live && src) setEthiopicSrc(src); });
    return () => { live = false; };
  }, [needEthiopic]);

  return useMemo(() => (faces.length || ethiopicSrc ? { faces, ethiopicSrc: ethiopicSrc ?? undefined } : undefined), [faces, ethiopicSrc]);
}
