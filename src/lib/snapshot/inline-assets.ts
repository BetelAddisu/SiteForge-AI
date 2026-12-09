/**
 * Exact-copy preview: make the copied site's fonts (icon fonts included) work.
 *
 * The preview runs in an isolated (sandboxed) frame. Stylesheets from the
 * original site load fine there, but browsers refuse its fonts (other site, no
 * CORS). Serving them through this app doesn't work on Vercel-protected URLs
 * either: the frame doesn't send the login cookie. So the server collects the
 * page's @font-face rules, embeds each font file once, and a tiny script in the
 * page turns them into local (blob) URLs. Later @font-face rules win, so these
 * replace the site's own.
 */
import { parse } from 'node-html-parser';
import { safeFetch } from '@/lib/security/safe-url';
import { readCapped } from '@/lib/url-import/fetch-site';
import { absolute } from './capture';

const FONT = /\.(woff2?|ttf|otf)(\?|#|$)/i;
const UA = { 'User-Agent': 'Mozilla/5.0 (compatible; SiteForgePreview/1.0)' };
const TTL = 60 * 60 * 1000;
const cache = new Map<string, { v: unknown; t: number }>();

async function cached<T>(key: string, load: () => Promise<T | null>): Promise<T | null> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.t < TTL) return hit.v as T | null;
  const v = await load().catch(() => null);
  cache.set(key, { v, t: Date.now() });
  while (cache.size > 300) cache.delete(cache.keys().next().value as string);
  return v;
}

const fetchCss = (url: string) => cached<string>(`css:${url}`, async () => {
  const res = await safeFetch(url, { headers: UA }, { timeoutMs: 8000 });
  return res.ok ? readCapped(res, 3_000_000) : null;
});

const fetchFont = (url: string) => cached<{ t: string; d: string }>(`font:${url}`, async () => {
  const res = await safeFetch(url, { headers: UA }, { timeoutMs: 8000 });
  if (!res.ok) return null;
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.byteLength > 1_000_000) return null;
  const ext = (url.match(FONT)?.[1] ?? 'woff2').toLowerCase();
  return { t: ext === 'ttf' ? 'font/ttf' : ext === 'otf' ? 'font/otf' : `font/${ext}`, d: buf.toString('base64') };
});

/** In each @font-face src list, keep only the woff2 entry when there is one (smaller page). */
export function preferWoff2(css: string): string {
  return css.replace(/src\s*:([^;}]+)/gi, (m, list: string) => {
    const parts = list.split(/,(?=\s*(?:url|local)\()/i);
    const woff2 = parts.filter((p) => /url\([^)]*\.woff2/i.test(p));
    return woff2.length ? `src:${woff2.join(',')}` : m;
  });
}

/** The @font-face rules of a stylesheet, with absolute URLs. */
export function fontFaces(css: string, base: URL): string[] {
  return [...css.matchAll(/@font-face\s*\{[^}]*\}/gi)].map((m) =>
    preferWoff2(m[0]).replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gi, (x, q: string, ref: string) => (/^data:/i.test(ref) ? x : `url("${absolute(ref, base)}")`)));
}

const LOADER = `<script>(function(){try{var m=JSON.parse(document.getElementById('sf-fonts').textContent),css=document.getElementById('sf-font-faces').textContent;Object.keys(m).forEach(function(u){var s=atob(m[u].d),a=new Uint8Array(s.length);for(var i=0;i<s.length;i++)a[i]=s.charCodeAt(i);css=css.split(u).join(URL.createObjectURL(new Blob([a],{type:m[u].t})))});var st=document.createElement('style');st.textContent=css;document.head.appendChild(st)}catch(e){}})();</script>`;

export async function inlineAssets(html: string, fontBudget = 3_000_000): Promise<string> {
  const root = parse(html, { comment: true, blockTextElements: { script: true, style: true, noscript: true, pre: true } });
  const head = root.querySelector('head');
  if (!head) return html;
  const hrefs = root.querySelectorAll('link')
    .filter((l) => /stylesheet/i.test(l.getAttribute('rel') ?? ''))
    .map((l) => l.getAttribute('href') ?? '')
    .filter((h) => /^https:\/\//.test(h) && !/fonts\.googleapis\.com/.test(h)); // Google Fonts already allow other sites.
  const sheets = await Promise.all(hrefs.map(async (h) => ({ base: new URL(h), css: (await fetchCss(h)) ?? '' })));
  const rules: string[] = [];
  for (const s of sheets) rules.push(...fontFaces(s.css, s.base));
  for (const st of root.querySelectorAll('style')) if (/@font-face/i.test(st.rawText)) rules.push(...fontFaces(st.rawText, new URL('https://invalid.local/')));
  const unique = [...new Set(rules)];
  if (!unique.length) return html;

  const urls = [...new Set(unique.flatMap((r) => [...r.matchAll(/url\("(https:\/\/[^"]+)"\)/g)].map((x) => x[1]).filter((u) => FONT.test(u))))];
  const fonts: Record<string, { t: string; d: string }> = {};
  let left = fontBudget;
  const loaded = await Promise.all(urls.map(async (u) => [u, await fetchFont(u)] as const));
  for (const [u, f] of loaded) if (f && f.d.length <= left) { left -= f.d.length; fonts[u] = f; }
  if (!Object.keys(fonts).length) return html;

  const json = JSON.stringify(fonts).replace(/</g, '\\u003c');
  const faces = unique.join('\n').replace(/<\/(style|script)/gi, '<\\/$1');
  head.insertAdjacentHTML('beforeend', `<script type="application/json" id="sf-fonts">${json}</script><script type="text/plain" id="sf-font-faces">${faces}</script>${LOADER}`);
  return root.toString();
}
