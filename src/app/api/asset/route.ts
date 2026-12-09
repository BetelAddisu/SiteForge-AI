/**
 * GET /api/asset?u=…&s=…  (public, but only for URLs this server signed)
 * Stylesheets and fonts for exact-copy previews, with CORS allowed so the
 * isolated preview frame can use the fonts. Stylesheets get their font links
 * signed and routed here too.
 */
import { NextResponse } from 'next/server';
import { safeFetch } from '@/lib/security/safe-url';
import { readCapped } from '@/lib/url-import/fetch-site';
import { absolute } from '@/lib/snapshot/capture';
import { assetUrl, FONT_OR_CSS, verifyAsset } from '@/lib/snapshot/asset-proxy';

export const maxDuration = 30;
const TYPES = /^(text\/css|font\/|application\/(font|x-font|vnd\.ms-fontobject|octet-stream))/i;

export async function GET(request: Request) {
  const q = new URL(request.url).searchParams;
  const u = q.get('u') ?? '';
  if (!/^https:\/\//.test(u) || !verifyAsset(u, q.get('s') ?? '')) return new NextResponse('Not allowed', { status: 403 });
  try {
    const res = await safeFetch(u, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; SiteForgePreview/1.0)' } }, { timeoutMs: 15000 });
    const type = res.headers.get('content-type') || (/\.css/i.test(u) ? 'text/css' : 'font/woff2');
    if (!res.ok || !TYPES.test(type)) return new NextResponse('Not available', { status: 404 });
    const headers = { 'Content-Type': type, 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'public, max-age=86400', 'X-Content-Type-Options': 'nosniff' };
    if (type.startsWith('text/css')) {
      const origin = new URL(request.url).origin;
      const base = new URL(u);
      const css = (await readCapped(res, 2_000_000)).replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gi, (m, qt, ref) => {
        const abs = absolute(ref, base);
        return /^https:\/\//.test(abs) && FONT_OR_CSS.test(abs) ? `url(${qt}${assetUrl(abs, origin)}${qt})` : `url(${qt}${abs}${qt})`;
      });
      return new NextResponse(css, { headers });
    }
    const buf = await res.arrayBuffer();
    if (buf.byteLength > 5_000_000) return new NextResponse('Too large', { status: 413 });
    return new NextResponse(buf, { headers });
  } catch {
    return new NextResponse('Not available', { status: 502 });
  }
}
