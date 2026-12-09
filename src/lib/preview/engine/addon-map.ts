/**
 * Add-on widgets (ElementsKit, Jeg Kit, PowerPack, Premium, The Plus, Themesflat,
 * Royal, Qi, …) that have no renderer of their own are translated to the core
 * Elementor widget they resemble (heading, counter, accordion, image box, …) so
 * they reuse those renderers. Widgets with no core equivalent get small HTML.
 * Field names come from the kits' own JSON (checked against the library).
 */
type S = Record<string, unknown>;
export type AddonResult = { widgetType: string; settings: S } | { html: string };

const str = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');
const list = (v: unknown): S[] => (Array.isArray(v) ? (v.filter((x) => x && typeof x === 'object') as S[]) : []);
const url = (v: unknown): string => (v && typeof v === 'object' ? str((v as S).url) : '');
const num = (v: unknown): number => {
  const n = typeof v === 'object' && v ? Number((v as S).size) : Number(v);
  return Number.isFinite(n) ? n : 0;
};
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const tag = (v: unknown, d = 'h3') => (/^(h[1-6]|p|div|span)$/.test(str(v)) ? str(v) : d);
const icon = (v: unknown) => {
  const o = v && typeof v === 'object' ? (v as S) : null;
  const value = o ? str(o.value) : str(v);
  return value ? `<i class="${esc(str(o?.library) === 'svg' ? '' : value)}" aria-hidden="true"></i>` : '';
};
const img = (u: string, alt = '', style = 'width:100%;height:auto;display:block;') => (u ? `<img src="${esc(u)}" alt="${esc(alt)}" loading="lazy" style="${style}">` : '');
const button = (text: string, href = '#') => (text ? `<a class="elementor-button elementor-size-sm" href="${esc(href || '#')}"><span class="elementor-button-text">${esc(text)}</span></a>` : '');

const accordion = (items: S[], title: string, content: string): AddonResult => ({
  widgetType: 'accordion',
  settings: { tabs: items.map((it) => ({ tab_title: str(it[title]), tab_content: str(it[content]) })) },
});

export function translateAddon(type: string, s: S): AddonResult | null {
  switch (type) {
    // ── Headings ───────────────────────────────────────────────
    case 'tp-heading-title': {
      const t = tag(s.title_h, 'h2');
      return { html: `<div class="sf-addon-heading"><${t} class="elementor-heading-title">${esc(str(s.title))}${s.title_s ? ` <span>${esc(str(s.title_s))}</span>` : ''}</${t}>${s.sub_title ? `<div class="sf-addon-sub" style="opacity:.75;margin-top:6px">${esc(str(s.sub_title))}</div>` : ''}</div>` };
    }
    case 'pp-dual-heading': {
      const t = tag(s.heading_html_tag, 'h2');
      return { html: `<${t} class="elementor-heading-title">${esc(str(s.first_text))} <span style="color:var(--e-global-color-primary)">${esc(str(s.second_text))}</span></${t}>` };
    }
    case 'premium-addon-dual-header': {
      const t = tag(s.premium_dual_header_first_header_tag, 'h3');
      return { html: `<${t} class="elementor-heading-title">${esc(str(s.premium_dual_header_first_header_text))} <span style="color:var(--e-global-color-primary)">${esc(str(s.premium_dual_header_second_header_text))}</span></${t}>` };
    }
    case 'rkit_advanced_heading': {
      // "{{word}}" marks the highlighted part.
      const t = tag(s.html_tag, 'h2');
      const text = esc(str(s.text)).replace(/\{\{(.*?)\}\}/g, '<span style="color:var(--e-global-color-primary)">$1</span>');
      return { html: `<${t} class="elementor-heading-title">${text}</${t}>` };
    }
    case 'qi_addons_for_elementor_animated_text':
      return { widgetType: 'heading', settings: { ...s, title: str(s.title), header_size: tag(s.title_tag, 'h2') } };
    case 'jkit_animated_text': {
      const rot = list(s.sg_text_rotating_list).map((r) => str(r.sg_text_rotating_list_text)).filter(Boolean);
      const mid = rot[0] || str(s.sg_text_animated);
      const t = tag(s.sg_text_html_tag, 'h2');
      return { html: `<${t} class="elementor-heading-title">${esc(str(s.sg_text_before))}<span style="color:var(--e-global-color-primary)">${esc(mid)}</span>${esc(str(s.sg_text_after))}</${t}>` };
    }
    // ── Text and buttons ───────────────────────────────────────
    case 'tp-adv-text-block':
      return { widgetType: 'text-editor', settings: { ...s, editor: str(s.content_description) } };
    case 'tp-button':
      return { widgetType: 'button', settings: { text: str(s.button_text) || 'Learn more', link: s.button_link ?? s.link } };
    // ── Counters and bars ──────────────────────────────────────
    case 'pp-counter':
      return { widgetType: 'counter', settings: { ending_number: num(s.ending_number), prefix: str(s.number_prefix), suffix: str(s.number_suffix), title: str(s.counter_title) } };
    case 'premium-counter':
      return { widgetType: 'counter', settings: { ending_number: num(s.premium_counter_end_value), prefix: str(s.premium_counter_prefix), suffix: str(s.premium_counter_suffix), title: str(s.premium_counter_title) } };
    case 'tp-number-counter':
      return { widgetType: 'counter', settings: { ending_number: num(s.max_number), suffix: str(s.symbol), title: str(s.title) } };
    case 'jkit_progress_bar':
      return { widgetType: 'progress', settings: { title: str(s.sg_progress_title), percent: { size: num(s.sg_progress_percentage) || 50 } } };
    case 'elementskit-piechart': {
      const p = Math.max(0, Math.min(100, num(s.ekit_piechart_percentage)));
      return { html: `<div class="sf-pie" style="text-align:center"><div style="width:140px;height:140px;margin:0 auto;border-radius:50%;background:conic-gradient(var(--e-global-color-primary,#6d28d9) ${p}%,rgba(0,0,0,.08) 0);display:flex;align-items:center;justify-content:center"><div style="width:112px;height:112px;border-radius:50%;background:#fff;display:flex;align-items:center;justify-content:center;font-size:28px;font-weight:700;color:#111">${p}%</div></div>${s.ekit_piechart_title ? `<h4 style="margin:14px 0 6px">${esc(str(s.ekit_piechart_title))}</h4>` : ''}${s.ekit_piechart_item_description ? `<p>${esc(str(s.ekit_piechart_item_description))}</p>` : ''}</div>` };
    }
    // ── Accordions ─────────────────────────────────────────────
    case 'rkit-accordion': return accordion(list(s.list_items), 'accordion_title', 'item_description');
    case 'tfaccordion': return accordion(list(s.accordion_list), 'list_title', 'list_content');
    case 'tp-accordion': return accordion(list(s.tabs), 'tab_title', 'tab_content');
    // ── Lists ──────────────────────────────────────────────────
    case 'elementskit-category-list':
      return { widgetType: 'icon-list', settings: { icon_list: list(s.icon_list).map((i) => ({ text: str(i.text), icon: i.icons })) } };
    case 'elementskit-header-info':
      return { widgetType: 'icon-list', settings: { icon_list: list(s.ekit_headerinfo_group).map((i) => ({ text: str(i.ekit_headerinfo_text), icon: i.ekit_headerinfo_icons })) } };
    case 'price-list':
      return { html: `<ul class="sf-price-list" style="list-style:none;margin:0;padding:0">${list(s.price_list).map((i) => `<li style="display:flex;gap:14px;align-items:flex-start;padding:10px 0">${url(i.image) ? img(url(i.image), str(i.title), 'width:64px;height:64px;object-fit:cover;border-radius:6px') : ''}<div style="flex:1"><div style="display:flex;gap:8px;align-items:baseline"><strong>${esc(str(i.title))}</strong><span style="flex:1;border-bottom:1px dotted currentColor;opacity:.3"></span><strong>${esc(str(i.price))}</strong></div>${i.item_description ? `<p style="margin:4px 0 0;opacity:.8">${esc(str(i.item_description))}</p>` : ''}</div></li>`).join('')}</ul>` };
    case 'list':
      return { html: `<div class="sf-list-card" style="display:flex;gap:16px;align-items:center">${img(url(s.list_image), str(s.list_title), 'width:90px;height:90px;object-fit:cover;border-radius:8px')}<div style="flex:1"><div style="display:flex;justify-content:space-between;gap:8px"><h4 style="margin:0">${esc(str(s.list_title))}</h4><strong>${esc(str(s.list_label))}</strong></div>${s.list_description ? `<p style="margin:6px 0 0;opacity:.8">${esc(str(s.list_description))}</p>` : ''}${s.list_cta ? `<span style="display:inline-block;margin-top:6px;font-size:12px;font-weight:700;color:var(--e-global-color-primary)">${esc(str(s.list_cta))}</span>` : ''}</div></div>` };
    // ── Boxes ──────────────────────────────────────────────────
    case 'jkit_image_box':
      return { html: `<div class="sf-image-box">${img(url(s.sg_image_choose), str((s.sg_image_choose as S | undefined)?.alt), 'width:100%;height:auto;display:block;border-radius:8px')}<div style="padding:16px 0"><h4 style="margin:0 0 6px">${esc(str(s.sg_body_title))}</h4>${s.sg_body_description ? `<p style="margin:0 0 10px">${esc(str(s.sg_body_description))}</p>` : ''}${s.sg_button_enable === 'yes' ? button(str(s.sg_button_label), url(s.sg_button_link)) : ''}</div></div>` };
    case 'tfimagebox':
      return { widgetType: 'image-box', settings: { image: s.image, title_text: str(s.title), description_text: str(s.description) } };
    case 'tficonbox':
      return s.icon_style === 'image' || url(s.image)
        ? { widgetType: 'image-box', settings: { image: s.image, title_text: str(s.title_text), description_text: str(s.description_text) } }
        : { widgetType: 'icon-box', settings: { selected_icon: s.icon ?? s.selected_icon, title_text: str(s.title_text), description_text: str(s.description_text) } };
    case 'pp-info-box':
      return url(s.image)
        ? { widgetType: 'image-box', settings: { image: s.image, title_text: str(s.heading), description_text: str(s.description) } }
        : { widgetType: 'icon-box', settings: { selected_icon: s.selected_icon, title_text: str(s.heading), description_text: str(s.description) } };
    case 'pp-info-box-carousel': {
      const items = list(s.pp_info_boxes);
      const cols = Math.max(1, Math.min(4, num(s.items) || 3));
      return { html: `<div class="sf-box-row" style="display:grid;grid-template-columns:repeat(${cols},minmax(0,1fr));gap:24px">${items.map((i) => `<div>${img(url(i.image), str(i.title), 'width:100%;height:auto;display:block;border-radius:8px;margin-bottom:12px')}<h4 style="margin:0 0 4px">${esc(str(i.title))}</h4>${i.subtitle ? `<div style="opacity:.7;margin-bottom:6px">${esc(str(i.subtitle))}</div>` : ''}<p style="margin:0">${esc(str(i.description))}</p></div>`).join('')}</div>` };
    }
    case 'pp-flipbox':
      return { widgetType: 'flip-box', settings: { title_text_a: str(s.title_front) || str(s.icon_text), description_text_a: str(s.description_front), title_text_b: str(s.title_back), description_text_b: str(s.description_back), button_text: str(s.flipbox_button_text), link: s.link, flip_effect: str(s.flip_effect) || 'flip' } };
    case 'elementskit-image-accordion': {
      const items = list(s.ekit_img_accordion_items);
      // Hover widens a panel (CSS only; the first panel is open by default).
      return { html: `<style>.sf-img-accordion>div{flex:1;transition:flex .4s}.sf-img-accordion>div:first-child,.sf-img-accordion:hover>div:hover{flex:3}.sf-img-accordion:hover>div:not(:hover){flex:1}</style><div class="sf-img-accordion" style="display:flex;gap:8px;height:420px">${items.map((i) => `<div style="position:relative;border-radius:8px;overflow:hidden;background:#222 center/cover url('${esc(url(i.ekit_img_accordion_bg))}')"><div style="position:absolute;inset:auto 0 0 0;padding:20px;background:linear-gradient(transparent,rgba(0,0,0,.7));color:#fff"><h4 style="margin:0;color:#fff">${esc(str(i.ekit_img_accordion_title))}</h4>${i.ekit_img_accordion_enable_button === 'yes' ? `<div style="margin-top:8px">${button(str(i.ekit_img_accordion_button_label), url(i.ekit_img_accordion_button_url))}</div>` : ''}</div></div>`).join('')}</div>` };
    }
    case 'tfteam':
      return { html: `<div class="sf-team" style="text-align:center">${img(url(s.image), str(s.team_name), 'width:100%;height:auto;display:block;border-radius:8px')}<h4 style="margin:14px 0 4px">${esc(str(s.team_name))}</h4>${s.team_position ? `<div style="opacity:.7">${esc(str(s.team_position))}</div>` : ''}<div style="display:flex;gap:10px;justify-content:center;margin-top:8px">${list(s.social_icon_list).map((i) => `<a href="${esc(url(i.social_link) || '#')}">${icon(i.social_icon)}</a>`).join('')}</div></div>` };
    // ── Header / forms / media ─────────────────────────────────
    case 'elementskit-header-offcanvas':
      return { html: `<button type="button" class="sf-offcanvas-toggle" aria-label="Menu" style="background:none;border:0;font-size:24px;cursor:pointer;color:inherit">${icon(s.ekit_offcanvas_menu_icons) || '&#9776;'}</button>` };
    case 'jkit_mailchimp':
      return { html: `<form class="sf-newsletter" onsubmit="return false" style="display:flex;gap:8px;flex-wrap:wrap">${s.sg_form_name_enable === 'yes' ? `<input type="text" placeholder="${esc(str(s.sg_form_name_placeholder) || 'Your name')}" style="flex:1;min-width:140px;padding:12px 14px;border:1px solid rgba(0,0,0,.15);border-radius:6px">` : ''}<input type="email" placeholder="${esc(str(s.sg_form_email_placeholder) || 'Your email')}" style="flex:2;min-width:180px;padding:12px 14px;border:1px solid rgba(0,0,0,.15);border-radius:6px"><button type="submit" class="elementor-button">${esc(str(s.sg_form_button_text) || 'Subscribe')}</button></form>` };
    case 'lottie':
      return { widgetType: 'elementskit-lottie', settings: { ekit_lottie_type: 'url', ekit_lottie_url: url(s.source_external_url) || url(s.source_json), ekit_lottie_autoplay: 'true', ekit_lottie_loop: s.loop === 'yes' ? 'true' : 'false' } };
    case 'tfcarousel': {
      const texts = list(s.carousel_list).map((i) => str(i.list_content)).filter(Boolean);
      return { html: texts.length ? `<div class="sf-carousel">${texts.map((t) => `<div>${t}</div>`).join('')}</div>` : '' };
    }
    default:
      return null;
  }
}

/**
 * Last resort for any other add-on: show what it contains (picture, title, text,
 * button, repeated items) instead of a grey placeholder.
 */
export function genericAddon(s: S): string | null {
  const keys = Object.keys(s).filter((k) => !/(color|typography|font|padding|margin|border|radius|shadow|width|height|size|align|gap|spacing|background|position|animation|css|class|^_|hover|tablet|mobile|icon)/i.test(k));
  const pick = (re: RegExp) => keys.find((k) => re.test(k) && typeof s[k] === 'string' && str(s[k]).trim());
  const titleK = pick(/(^|_)(title|heading|name)(_text)?$/i) ?? pick(/title|heading/i);
  const descK = pick(/(desc|content|text|editor|paragraph)/i);
  const btnK = pick(/(button|btn).*(text|label)|label$/i);
  const imgK = keys.find((k) => /image|img|photo|thumb/i.test(k) && /\.(jpe?g|png|webp|gif|svg)/i.test(url(s[k])));
  const rep = keys.map((k) => list(s[k])).find((l) => l.length > 0 && l.some((it) => Object.values(it).some((v) => typeof v === 'string' && v.trim() && v.length < 400)));
  const parts: string[] = [];
  if (imgK) parts.push(img(url(s[imgK]), '', 'width:100%;height:auto;display:block;border-radius:6px;margin-bottom:10px'));
  if (titleK) parts.push(`<h3>${esc(str(s[titleK]))}</h3>`);
  if (descK && descK !== titleK) { const d = str(s[descK]); parts.push(/<\w/.test(d) ? d : `<p>${esc(d)}</p>`); }
  if (rep && !titleK && !descK) {
    parts.push(`<ul style="margin:0;padding-left:18px">${rep.slice(0, 12).map((it) => {
      const t = Object.entries(it).find(([k, v]) => !k.startsWith('_') && typeof v === 'string' && v.trim() && !/^(https?:|#|yes|no|fa[srb]? )/.test(v) && v.length < 400);
      return t ? `<li>${esc(String(t[1]).replace(/<[^>]+>/g, ''))}</li>` : '';
    }).join('')}</ul>`);
  }
  if (btnK && btnK !== titleK && btnK !== descK) parts.push(button(str(s[btnK])));
  return parts.length ? `<div class="elementor-widget-container elementor-generic">${parts.join('')}</div>` : null;
}
