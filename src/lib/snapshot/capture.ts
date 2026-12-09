/**
 * Exact copy ("snapshot") of a web page you own or have a licence for.
 *
 * capture(): keeps the page's own HTML, CSS and JavaScript, makes every link
 * absolute (so it works away from the original site), removes trackers, and
 * marks what can be edited:
 *   data-sf-t="n"  a text (heading, paragraph, button, menu item…)
 *   data-sf-i="n"  an image
 *   data-sf-f="n"  a form (becomes a working SiteForge form)
 * applyEdits() (apply.ts) puts your texts/images in place for preview and publishing.
 */
import { parse, type HTMLElement, type Node } from 'node-html-parser';

export interface SnapshotText { id: number; text: string; tag: string; kind: 'heading' | 'text' | 'button' | 'label' }
export interface SnapshotImage { id: number; src: string; alt: string }
export interface Captured { html: string; title: string; texts: SnapshotText[]; images: SnapshotImage[]; forms: number }

/** Analytics, ads, chat widgets and similar: not part of the design, and they would track visitors. */
const TRACKERS = /googletagmanager|google-analytics|gtag\(|fbq\(|connect\.facebook\.net|hotjar|clarity\.ms|doubleclick|googlesyndication|tawk\.to|crisp\.chat|intercom|livechatinc|tidio|hs-scripts|matomo|plausible|segment\.com|mc\.yandex|newrelic|sentry|pagead|adsbygoogle|cookieyes|cookiebot|onetrust|recaptcha|grecaptcha/i;
const URL_ATTRS = ['src', 'href', 'poster', 'action', 'data-src', 'data-lazy-src', 'data-bg', 'data-background', 'data-image', 'data-thumb', 'data-full', 'data-large_image'];
const SRCSET_ATTRS = ['srcset', 'data-srcset', 'data-lazy-srcset'];
const SKIP_TEXT = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'SVG', 'TEMPLATE', 'TEXTAREA', 'SELECT', 'OPTION', 'IFRAME', 'CANVAS', 'HEAD', 'TITLE']);
const INLINE = new Set(['BR', 'STRONG', 'EM', 'B', 'I', 'SPAN', 'SMALL', 'SUP', 'SUB', 'MARK', 'U']);
const TEXT_TAGS = new Set(['H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'P', 'A', 'BUTTON', 'SPAN', 'LI', 'LABEL', 'SMALL', 'STRONG', 'EM', 'B', 'I', 'TD', 'TH', 'FIGCAPTION', 'BLOCKQUOTE', 'DT', 'DD', 'DIV', 'CITE', 'Q', 'SUMMARY', 'LEGEND']);

export function absolute(raw: string, base: URL): string {
  const v = raw.trim();
  if (!v || /^(data:|blob:|mailto:|tel:|javascript:|#|about:)/i.test(v) || v.startsWith('{{')) return v;
  try { return new URL(v, base).toString(); } catch { return v; }
}

export function absoluteCss(css: string, base: URL): string {
  return css
    .replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gi, (m, q, u) => `url(${q}${absolute(u, base)}${q})`)
    .replace(/@import\s+(['"])([^'"]+)\1/gi, (m, q, u) => `@import ${q}${absolute(u, base)}${q}`);
}

const absoluteSrcset = (v: string, base: URL) => v.split(',').map((part) => { const [u, ...rest] = part.trim().split(/\s+/); return [absolute(u, base), ...rest].join(' '); }).join(', ');

const isText = (n: Node) => n.nodeType === 3;
const blank = (s: string) => !s.replace(/&nbsp;|\s/g, '').trim();
const plain = (el: HTMLElement) => el.text.replace(/\s+/g, ' ').trim();

/** Only text (and simple inline formatting) inside: safe to replace as one unit. */
function textUnit(el: HTMLElement): boolean {
  let hasText = false;
  const ok = (n: Node): boolean => {
    if (isText(n)) { if (!blank(n.rawText)) hasText = true; return true; }
    const e = n as HTMLElement;
    if (!e.tagName || !INLINE.has(e.tagName)) return false;
    if (e.querySelector('img,svg,i[class*=icon],input,button')) return false;
    return e.childNodes.every(ok);
  };
  return el.childNodes.every(ok) && hasText;
}

function kindOf(tag: string, el: HTMLElement): SnapshotText['kind'] {
  if (/^H[1-6]$/.test(tag)) return 'heading';
  if (tag === 'BUTTON' || (tag === 'A' && /btn|button/i.test(el.getAttribute('class') ?? ''))) return 'button';
  if (tag === 'A' || tag === 'LI' || tag === 'LABEL' || tag === 'SMALL' || tag === 'SPAN') return 'label';
  return 'text';
}

export function capture(html: string, pageUrl: string): Captured {
  const base = new URL(pageUrl);
  const root = parse(html, { comment: false, blockTextElements: { script: true, style: true, noscript: true, pre: true } });
  const baseTag = root.querySelector('base[href]');
  const effectiveBase = baseTag ? new URL(absolute(baseTag.getAttribute('href') ?? '', base)) : base;
  baseTag?.remove();

  // 1. Trackers and the WordPress admin bar out.
  for (const s of root.querySelectorAll('script')) {
    const src = s.getAttribute('src') ?? '';
    if (TRACKERS.test(src) || (!src && TRACKERS.test(s.rawText.slice(0, 4000)))) s.remove();
  }
  root.querySelectorAll('#wpadminbar, noscript iframe, link[rel="pingback"], link[rel="EditURI"], link[rel="wlwmanifest"]').forEach((n) => n.remove());
  root.querySelectorAll('iframe').forEach((f) => { if (TRACKERS.test(f.getAttribute('src') ?? '')) f.remove(); });

  // 2. Every link absolute; lazy images get their real source.
  for (const el of root.querySelectorAll('*')) {
    for (const a of URL_ATTRS) { const v = el.getAttribute(a); if (v) el.setAttribute(a, absolute(v, effectiveBase)); }
    for (const a of SRCSET_ATTRS) { const v = el.getAttribute(a); if (v) el.setAttribute(a, absoluteSrcset(v, effectiveBase)); }
    const style = el.getAttribute('style');
    if (style && /url\(/i.test(style)) el.setAttribute('style', absoluteCss(style, effectiveBase));
    if (el.tagName === 'IMG') {
      const src = el.getAttribute('src') ?? '';
      const lazy = el.getAttribute('data-src') || el.getAttribute('data-lazy-src');
      if (lazy && (!src || src.startsWith('data:') || /placeholder|blank|lazy/i.test(src))) el.setAttribute('src', lazy);
      const ls = el.getAttribute('data-srcset') || el.getAttribute('data-lazy-srcset');
      if (ls && !el.getAttribute('srcset')) el.setAttribute('srcset', ls);
      el.removeAttribute('loading');
    }
  }
  for (const s of root.querySelectorAll('style')) s.set_content(absoluteCss(s.rawText, effectiveBase));

  // 3. Mark texts, images and forms.
  const texts: SnapshotText[] = [];
  const images: SnapshotImage[] = [];
  let forms = 0;
  const body = root.querySelector('body') ?? root;
  const walk = (el: HTMLElement) => {
    if (!el.tagName || SKIP_TEXT.has(el.tagName)) return;
    if (el.tagName === 'IMG') {
      const src = el.getAttribute('src') ?? '';
      if (src && !src.startsWith('data:image/svg')) {
        const id = images.length + 1;
        el.setAttribute('data-sf-i', String(id));
        images.push({ id, src, alt: el.getAttribute('alt') ?? '' });
      }
      return;
    }
    if (el.tagName === 'FORM') { el.setAttribute('data-sf-f', String(++forms)); }
    if (TEXT_TAGS.has(el.tagName) && textUnit(el)) {
      const text = plain(el);
      if (text.length >= 1 && text.length <= 800 && /[\p{L}\p{N}]/u.test(text)) {
        const id = texts.length + 1;
        el.setAttribute('data-sf-t', String(id));
        texts.push({ id, text, tag: el.tagName.toLowerCase(), kind: kindOf(el.tagName, el) });
        return; // the whole unit is one text
      }
    }
    for (const c of el.childNodes) if (!isText(c)) walk(c as HTMLElement);
  };
  walk(body);

  // 4. Texts inside slider settings (Slider Revolution and similar): JavaScript builds the
  //    visible slide from JSON like "content":{"text":"…"}. Each text becomes a placeholder
  //    that applyEdits fills with the original or the edited text.
  for (const sc of root.querySelectorAll('script')) {
    const code = sc.rawText;
    if (!code.includes('"content":{"text":"')) continue;
    const next = code.replace(/"content":\{"text":"((?:[^"\\]|\\.)*)"/g, (m, raw: string) => {
      let text = '';
      try { text = JSON.parse(`"${raw}"`) as string; } catch { return m; }
      const clean = text.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
      if (!clean || clean.length > 400 || !/[\p{L}]/u.test(clean)) return m;
      // Sliders repeat a text per screen size: the same text shares one edit.
      const same = texts.find((t) => t.tag === 'slider' && t.text === clean);
      const id = same?.id ?? texts.length + 1;
      if (!same) texts.push({ id, text: clean, tag: 'slider', kind: 'heading' });
      return `"content":{"text":"{{SF_JS_TEXT:${id}}}"`;
    });
    if (next !== code) sc.set_content(next);
  }

  const title = (root.querySelector('title')?.text ?? base.hostname).trim().slice(0, 120);
  return { html: root.toString(), title, texts, images, forms };
}
