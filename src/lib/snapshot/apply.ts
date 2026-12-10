/**
 * Exact copy: put the user's edits into a captured page, for the SiteForge
 * preview/editor or for publishing to WordPress.
 */
import { parse, type HTMLElement } from 'node-html-parser';

export interface SnapshotEdits {
  texts?: Record<string, string>;
  images?: Record<string, { src: string; alt?: string }>;
}

export interface ApplyContext {
  mode: 'preview' | 'edit' | 'publish';
  /** The copied pages, to point menu links at each other. */
  pages: { slug: string; sourceUrl: string }[];
  /** Link for a copied page (preview: ?page=slug; publish: a placeholder the plugin fills in). */
  linkFor: (slug: string) => string;
  /** Per-render secret for the edit bridge. */
  nonce?: string;
  /**
   * Publish only: keep the original site's scripts (sliders, mobile menus). Off by default, because
   * those scripts would then run on the user's own WordPress site with its visitors' cookies.
   */
  keepScripts?: boolean;
  /** All texts of the page (slider texts need their original when not edited). */
  texts?: { id: number; text: string }[];
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const pathKey = (u: string) => { try { const x = new URL(u); return `${x.host}${x.pathname.replace(/\/+$/, '') || '/'}`; } catch { return ''; } };

/** Form fields → the names the SiteForge form handler understands. */
function fieldName(el: HTMLElement): string | null {
  const tag = el.tagName;
  const type = (el.getAttribute('type') ?? 'text').toLowerCase();
  const hint = `${el.getAttribute('name') ?? ''} ${el.getAttribute('id') ?? ''} ${el.getAttribute('placeholder') ?? ''} ${el.getAttribute('aria-label') ?? ''}`.toLowerCase();
  if (tag === 'TEXTAREA') return 'sf_message';
  if (tag === 'SELECT') return 'sf_service';
  if (['submit', 'button', 'hidden', 'image', 'reset', 'file', 'checkbox', 'radio'].includes(type)) return null;
  if (type === 'email' || /mail/.test(hint)) return 'sf_email';
  if (type === 'tel' || /phone|tel|mobile/.test(hint)) return 'sf_phone';
  if (type === 'date' || /date/.test(hint)) return 'sf_date';
  if (type === 'time') return 'sf_time';
  if (/name|nom|nombre/.test(hint)) return 'sf_name';
  if (/subject|topic|service/.test(hint)) return 'sf_service';
  return 'sf_message';
}

function convertForm(form: HTMLElement, n: string, mode: ApplyContext['mode']) {
  const used = new Set<string>();
  for (const f of form.querySelectorAll('input, textarea, select')) {
    const name = fieldName(f);
    if (!name) continue;
    // Two fields can't share a name: the second "message-like" field is dropped from the handler.
    f.setAttribute('name', used.has(name) ? `${name}_extra` : name);
    used.add(name);
  }
  form.setAttribute('method', 'post');
  form.setAttribute('action', mode === 'publish' ? '{{SF_FORM_ACTION}}' : '#');
  form.setAttribute('class', `${form.getAttribute('class') ?? ''} sf-form`.trim());
  form.setAttribute('data-success', 'Thank you! Your message has been sent.');
  form.removeAttribute('onsubmit');
  const hidden = [
    ['action', 'siteforge_submit'], ['sf_type', 'general'], ['sf_page', '{{SF_PAGE_ID}}'], ['sf_form', n], ['sf_ts', '{{SF_TS}}'],
  ].map(([k, v]) => `<input type="hidden" name="${k}" value="${v}">`).join('');
  form.insertAdjacentHTML('afterbegin', `${hidden}<div style="position:absolute;left:-9999px" aria-hidden="true"><input type="text" name="sf_website" tabindex="-1" autocomplete="off"></div>`);
  if (!form.querySelector('.sf-form-status')) form.insertAdjacentHTML('beforeend', '<p class="sf-form-status" role="status" aria-live="polite"></p>');
}

/** Opaque-origin previews can't use localStorage; theme scripts that touch it would stop. */
/** The preview frame is sandboxed (no own origin): storage and cookies throw there, so theme scripts get in-memory stand-ins. */
const STORAGE_SHIM = `<script>(function(){function m(){var d={};return{getItem:function(k){return k in d?d[k]:null},setItem:function(k,v){d[k]=String(v)},removeItem:function(k){delete d[k]},clear:function(){d={}},key:function(i){return Object.keys(d)[i]||null},get length(){return Object.keys(d).length}}}['localStorage','sessionStorage'].forEach(function(s){try{window[s].getItem('x')}catch(e){try{Object.defineProperty(window,s,{value:m(),configurable:true})}catch(_){}}});try{document.cookie}catch(e){var c={};try{Object.defineProperty(document,'cookie',{configurable:true,get:function(){return Object.keys(c).map(function(k){return k+'='+c[k]}).join('; ')},set:function(v){var p=String(v).split(';')[0],i=p.indexOf('=');if(i>0)c[p.slice(0,i).trim()]=p.slice(i+1).trim()}})}catch(_){}}})();</script>`;

function editBridge(nonce: string): string {
  return `<style>[data-sf-t]:hover,[data-sf-i]:hover{outline:2px dashed #2f5bd3!important;outline-offset:2px;cursor:pointer}.sfs-on{outline:3px solid #2f5bd3!important;outline-offset:2px}</style>
<script>(function(){var N=${JSON.stringify(nonce)},cur=null;
function post(m){m.nonce=N;try{parent.postMessage(m,'*')}catch(e){}}
function mark(el){if(cur)cur.classList.remove('sfs-on');cur=el;if(el){el.classList.add('sfs-on');var r=el.getBoundingClientRect();if(r.top<0||r.bottom>innerHeight)el.scrollIntoView({block:'center'});}}
document.addEventListener('click',function(e){var t=e.target&&e.target.closest?e.target.closest('[data-sf-t],[data-sf-i]'):null;var a=e.target&&e.target.closest?e.target.closest('a,button,form'):null;if(a||t){e.preventDefault();e.stopPropagation();}if(t){mark(t);post({type:'sfs-select',kind:t.hasAttribute('data-sf-i')?'i':'t',id:Number(t.getAttribute(t.hasAttribute('data-sf-i')?'data-sf-i':'data-sf-t'))});}},true);
document.addEventListener('submit',function(e){e.preventDefault();e.stopImmediatePropagation();},true);
addEventListener('message',function(e){if(e.source!==parent)return;var d=e.data||{};
if(d.type==='sfs-text'){var el=document.querySelector('[data-sf-t="'+Number(d.id)+'"]');if(el){el.textContent=String(d.text);}}
else if(d.type==='sfs-img'){var im=document.querySelector('[data-sf-i="'+Number(d.id)+'"]');if(im){im.removeAttribute('srcset');im.src=String(d.src);}}
else if(d.type==='sfs-focus'){mark(document.querySelector('[data-sf-'+(d.kind==='i'?'i':'t')+'="'+Number(d.id)+'"]'));}});
post({type:'sfs-ready'});})();</script>`;
}

const PREVIEW_FORMS = `<script>document.addEventListener('submit',function(e){var f=e.target;if(!f||!f.classList||!f.classList.contains('sf-form'))return;e.preventDefault();e.stopImmediatePropagation();var s=f.querySelector('.sf-form-status');if(s)s.textContent='This form sends for real on your published WordPress page.';},true);</script>`;

const DATA_SCRIPT = /^(application\/(ld\+)?json|text\/template|text\/x-template)$/i;

/**
 * Remove everything that runs code: script elements (structured data like JSON-LD stays), on…=
 * handlers, javascript: links, plugins and refresh redirects. Styles, images and links stay.
 */
export function stripScripts(root: HTMLElement): void {
  for (const sc of root.querySelectorAll('script')) {
    if (!DATA_SCRIPT.test((sc.getAttribute('type') ?? '').trim())) sc.remove();
  }
  root.querySelectorAll('object, embed, applet, meta[http-equiv]').forEach((n) => {
    if (n.tagName !== 'META' || /refresh|set-cookie/i.test(n.getAttribute('http-equiv') ?? '')) n.remove();
  });
  root.querySelectorAll('link[rel="modulepreload"], link[as="script"]').forEach((n) => n.remove());
  for (const el of root.querySelectorAll('*')) {
    for (const name of Object.keys(el.attributes)) {
      const v = el.getAttribute(name) ?? '';
      if (/^on/i.test(name)) el.removeAttribute(name);
      else if (/^(href|src|action|formaction|xlink:href|data)$/i.test(name) && /^\s*(javascript|vbscript|data:text\/html)/i.test(v)) el.setAttribute(name, '#');
      else if (name.toLowerCase() === 'srcdoc') el.removeAttribute(name);
    }
  }
}

export function applyEdits(html: string, edits: SnapshotEdits, ctx: ApplyContext): string {
  const root = parse(html, { comment: false, blockTextElements: { script: true, style: true, noscript: true, pre: true } });
  const texts = edits.texts ?? {};
  const images = edits.images ?? {};
  for (const el of root.querySelectorAll('[data-sf-t]')) {
    const v = texts[el.getAttribute('data-sf-t') ?? ''];
    if (typeof v === 'string') el.set_content(esc(v).replace(/\n/g, '<br>'));
  }
  for (const el of root.querySelectorAll('img[data-sf-i]')) {
    const v = images[el.getAttribute('data-sf-i') ?? ''];
    if (!v?.src || !/^(https:\/\/|data:image\/(png|jpeg|webp);base64,)/.test(v.src)) continue;
    const old = el.getAttribute('src');
    el.setAttribute('src', v.src);
    ['srcset', 'data-srcset', 'data-src', 'data-lazy-src', 'data-lazy-srcset', 'sizes'].forEach((a) => el.removeAttribute(a));
    if (v.alt !== undefined) el.setAttribute('alt', v.alt);
    const link = el.closest('a');
    if (link && old && link.getAttribute('href') === old) link.setAttribute('href', v.src); // lightbox links
  }
  // Menu links between copied pages; other links on the copied site go nowhere (not back to the original).
  const byPath = new Map(ctx.pages.map((p) => [pathKey(p.sourceUrl), p.slug]));
  const hosts = new Set(ctx.pages.map((p) => { try { return new URL(p.sourceUrl).host; } catch { return ''; } }));
  for (const a of root.querySelectorAll('a[href]')) {
    const href = a.getAttribute('href') ?? '';
    let u: URL;
    try { u = new URL(href); } catch { continue; }
    if (!hosts.has(u.host)) continue;
    const slug = byPath.get(pathKey(href));
    a.setAttribute('href', slug !== undefined ? ctx.linkFor(slug) + (u.hash || '') : u.hash || '#');
  }
  for (const f of root.querySelectorAll('form[data-sf-f]')) convertForm(f, f.getAttribute('data-sf-f') ?? '1', ctx.mode);

  // Slider texts (JSON inside scripts): edited or original, JSON-escaped.
  const original = new Map((ctx.texts ?? []).map((t) => [String(t.id), t.text]));
  for (const sc of root.querySelectorAll('script')) {
    const code = sc.rawText;
    if (!code.includes('{{SF_JS_TEXT:')) continue;
    sc.set_content(code.replace(/\{\{SF_JS_TEXT:(\d+)\}\}/g, (m, id: string) => JSON.stringify(texts[id] ?? original.get(id) ?? '').slice(1, -1).replace(/</g, '\\u003c')));
  }

  if (ctx.mode === 'publish' && !ctx.keepScripts) stripScripts(root);

  const head = root.querySelector('head');
  const bodyEl = root.querySelector('body');
  if (ctx.mode !== 'publish') head?.insertAdjacentHTML('afterbegin', STORAGE_SHIM);
  if (ctx.mode === 'edit' && ctx.nonce) bodyEl?.insertAdjacentHTML('beforeend', editBridge(ctx.nonce));
  if (ctx.mode === 'preview') bodyEl?.insertAdjacentHTML('beforeend', PREVIEW_FORMS);
  return root.toString();
}
