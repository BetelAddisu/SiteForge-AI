/**
 * Load a public web page and up to 4 of its stylesheets, safely (no internal
 * addresses, size limits, timeouts). Shared by "copy directly" and "rebuild
 * with my templates".
 */
import { safeFetch } from '../security/safe-url';

const MAX_HTML = 3_000_000;
const MAX_CSS = 600_000;
const HEADERS = { 'User-Agent': 'Mozilla/5.0 (compatible; SiteForgeLayoutCopy/1.0)', Accept: 'text/html,application/xhtml+xml' };

export class SiteFetchError extends Error {
  constructor(message: string, public status = 422) { super(message); }
}

/** Read at most `max` bytes, stopping the download there (memory stays bounded). */
export async function readCapped(res: Response, max: number): Promise<string> {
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

export function normaliseUrl(raw: string): string {
  const t = raw.trim();
  return /^https?:\/\//i.test(t) ? t : `https://${t}`;
}

export async function fetchSite(rawUrl: string, opts: { withCss?: boolean } = {}): Promise<{ html: string; cssTexts: string[]; base: URL }> {
  const pageUrl = normaliseUrl(rawUrl);
  const res = await safeFetch(pageUrl, { headers: HEADERS }, { timeoutMs: 20000 });
  if (!res.ok) throw new SiteFetchError(`That website answered with an error (${res.status}).`);
  if (!(res.headers.get('content-type') || '').includes('html')) throw new SiteFetchError('That address is not a web page.');
  const html = await readCapped(res, MAX_HTML).catch(() => '');
  if (!html) throw new SiteFetchError('That page is too large or empty to copy.');
  const base = new URL(res.url || pageUrl);
  const cssTexts = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => m[1]);
  if (opts.withCss !== false) {
    const links = [...html.matchAll(/<link[^>]+rel=["']?stylesheet["']?[^>]*>/gi)]
      .map((m) => m[0].match(/href=["']([^"']+)["']/i)?.[1])
      .filter((h): h is string => Boolean(h) && !/fonts\.googleapis/.test(h!))
      // Page-specific styles first (Elementor's post-123.css holds the section colours).
      .sort((x, y) => Number(/elementor\/css\/|uploads\//.test(y)) - Number(/elementor\/css\/|uploads\//.test(x)))
      .slice(0, 6);
    await Promise.all(links.map(async (href) => {
      try {
        const r = await safeFetch(new URL(href, base).toString(), { headers: { ...HEADERS, Accept: 'text/css' } }, { timeoutMs: 8000 });
        if (r.ok && (r.headers.get('content-type') || 'text/css').includes('css')) cssTexts.push(await readCapped(r, MAX_CSS));
      } catch { /* a stylesheet we can't read is fine */ }
    }));
  }
  return { html, cssTexts, base };
}

/** Same-site links from the page's menu (for copying several pages), most likely pages first. */
export function menuLinks(html: string, base: URL, max = 5): { url: string; label: string }[] {
  const navs = [...html.matchAll(/<(nav|header)[\s\S]*?<\/\1>/gi)].map((m) => m[0]).join('\n') || html.slice(0, 40000);
  const out: { url: string; label: string }[] = [];
  const seen = new Set<string>([base.pathname.replace(/\/$/, '') || '/']);
  for (const m of navs.matchAll(/<a\b[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    let u: URL;
    try { u = new URL(m[1], base); } catch { continue; }
    if (u.host !== base.host || !/^https?:$/.test(u.protocol)) continue;
    if (/\.(pdf|jpe?g|png|zip|xml)$/i.test(u.pathname) || /wp-admin|login|cart|checkout|account|feed|tag\/|category\//i.test(u.pathname)) continue;
    const path = u.pathname.replace(/\/$/, '') || '/';
    if (seen.has(path)) continue;
    seen.add(path);
    const label = m[2].replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 30);
    if (!label) continue;
    out.push({ url: u.origin + u.pathname, label });
    if (out.length >= max) break;
  }
  return out;
}
