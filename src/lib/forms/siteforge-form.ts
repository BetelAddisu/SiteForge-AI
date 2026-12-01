/**
 * Working forms (contact, booking request, newsletter) — SiteForge side.
 *
 * On the page a form is Elementor's free "Shortcode" widget holding
 * [siteforge_form type="…"]. The SiteForge Connector plugin (forms.php)
 * renders it on WordPress, stores submissions and emails the owner.
 * Here we build those widgets, preview them, and convert kit forms that
 * would not work on the target site.
 */
export const FORM_TYPES = ['contact', 'booking', 'newsletter'] as const;
export type FormType = (typeof FORM_TYPES)[number];

export interface FormOptions {
  type: FormType;
  title?: string;
  button?: string;
  success?: string;
  services?: string[];
}

type Node = { id: string; elType: string; widgetType?: string; settings?: Record<string, unknown>; elements?: Node[] };

const DEFAULTS: Record<FormType, { button: string; success: string; label: string }> = {
  contact: { button: 'Send message', success: 'Thank you! Your message has been sent.', label: 'Contact form' },
  booking: { button: 'Request booking', success: 'Thank you! We received your booking request and will confirm soon.', label: 'Booking request form' },
  newsletter: { button: 'Subscribe', success: 'Thank you for subscribing!', label: 'Newsletter sign-up' },
};
export const formLabel = (t: FormType) => DEFAULTS[t].label;

/** Attribute values can't contain quotes or square brackets (they'd end the shortcode). */
const clean = (v: string) => v.replace(/["\[\]\r\n]/g, '').replace(/\s+/g, ' ').trim().slice(0, 300);

export function buildShortcode(o: FormOptions): string {
  const parts = [`type="${o.type}"`];
  if (o.title) parts.push(`title="${clean(o.title)}"`);
  if (o.button) parts.push(`button="${clean(o.button)}"`);
  if (o.success) parts.push(`success="${clean(o.success)}"`);
  const services = (o.services ?? []).map((s) => clean(s).replace(/,/g, ' ')).filter(Boolean);
  if (services.length) parts.push(`services="${services.join(',')}"`);
  return `[siteforge_form ${parts.join(' ')}]`;
}

export function parseShortcode(code: unknown): FormOptions | null {
  if (typeof code !== 'string') return null;
  const m = code.trim().match(/^\[siteforge_form\b([^\]]*)\]$/);
  if (!m) return null;
  const attrs: Record<string, string> = {};
  for (const a of m[1].matchAll(/(\w+)="([^"]*)"/g)) attrs[a[1]] = a[2];
  const type = (FORM_TYPES as readonly string[]).includes(attrs.type) ? (attrs.type as FormType) : 'contact';
  return {
    type,
    ...(attrs.title ? { title: attrs.title } : {}),
    ...(attrs.button ? { button: attrs.button } : {}),
    ...(attrs.success ? { success: attrs.success } : {}),
    ...(attrs.services ? { services: attrs.services.split(',').map((s) => s.trim()).filter(Boolean) } : {}),
  };
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const FIELDS: Record<FormType, [string, string, string, boolean][]> = {
  // name, label, input type, required
  contact: [['name', 'Name', 'text', true], ['email', 'Email', 'email', true], ['phone', 'Phone', 'tel', false], ['message', 'Message', 'textarea', true]],
  booking: [['name', 'Name', 'text', true], ['email', 'Email', 'email', true], ['phone', 'Phone', 'tel', false], ['service', 'Service', 'select', false], ['date', 'Preferred date', 'date', true], ['time', 'Preferred time', 'time', false], ['message', 'Notes', 'textarea', false]],
  newsletter: [['name', 'Name', 'text', false], ['email', 'Email', 'email', true]],
};

/** Same markup/classes as the plugin, so kit styles apply alike. Submitting only works on WordPress. */
export function renderFormPreview(o: FormOptions): string {
  const d = DEFAULTS[o.type];
  const field = ([name, label, type, req]: [string, string, string, boolean]) => {
    const l = `${esc(label)}${req ? ' *' : ''}`;
    const style = 'width:100%;padding:12px;border:1px solid #d3d3d3;border-radius:3px;font:inherit;background:#fff;color:#333;';
    let input: string;
    if (type === 'textarea') input = `<textarea name="sf_${name}" rows="5" style="${style}"></textarea>`;
    else if (type === 'select') input = `<select name="sf_${name}" style="${style}"><option value="">—</option>${(o.services ?? []).map((s) => `<option>${esc(s)}</option>`).join('')}</select>`;
    else input = `<input type="${type}" name="sf_${name}" style="${style}" />`;
    return `<p class="sf-field sf-field-${name}" style="margin:0 0 12px;"><label>${l}<br>${input}</label></p>`;
  };
  // Without a list of services the plugin shows a text box for "Service".
  const fields = FIELDS[o.type].map((f): [string, string, string, boolean] => (f[2] === 'select' && !(o.services ?? []).length ? [f[0], f[1], 'text', f[3]] : f));
  return `<form class="sf-form sf-form-${o.type}" data-sf-preview="1" onsubmit="event.preventDefault();var s=this.querySelector('.sf-form-status');if(s)s.textContent='This form sends for real on your published WordPress page.';">
  ${o.title ? `<h3 class="sf-form-title" style="margin:0 0 16px;">${esc(o.title)}</h3>` : ''}
  ${fields.map(field).join('\n  ')}
  <p style="margin:0;"><button type="submit" class="elementor-button sf-form-submit">${esc(o.button || d.button)}</button></p>
  <p class="sf-form-status" role="status" style="margin:8px 0 0;font-size:.9em;opacity:.8;"></p>
</form>`;
}

const newId = () => Math.floor(Math.random() * 0xfffffff).toString(16).padStart(7, '0');

export function formWidget(o: FormOptions, id = newId()): Node {
  return { id, elType: 'widget', widgetType: 'shortcode', settings: { shortcode: buildShortcode(o) } };
}

/** A ready-to-insert section: heading, short text, the form. */
export function formSection(type: FormType, p: { businessName?: string; services?: string[]; email?: string } = {}): Node {
  const heading = { contact: 'Get in touch', booking: 'Book an appointment', newsletter: 'Stay up to date' }[type];
  const text = {
    contact: `Send ${p.businessName ? esc(p.businessName) : 'us'} a message and we will reply as soon as possible.`,
    booking: 'Choose a date and time that suits you. We will confirm your booking by email.',
    newsletter: 'Sign up to hear about news and offers.',
  }[type];
  return {
    id: newId(),
    elType: 'container',
    settings: { content_width: 'boxed', boxed_width: { unit: 'px', size: 720 }, padding: { unit: 'px', top: '60', right: '20', bottom: '60', left: '20', isLinked: false } },
    elements: [
      { id: newId(), elType: 'widget', widgetType: 'heading', settings: { title: heading, header_size: 'h2', align: 'center' } },
      { id: newId(), elType: 'widget', widgetType: 'text-editor', settings: { editor: `<p style="text-align:center">${text}</p>` } },
      formWidget({ type, services: type === 'booking' ? p.services : undefined }),
    ],
  };
}

/** Kit forms that won't work on the published site → working SiteForge forms. */
export function convertForms(elements: Node[], opts: { hasElementorPro: boolean; services?: string[] }): { elements: Node[]; converted: number } {
  let converted = 0;
  const walk = (nodes: Node[]): Node[] => nodes.map((n) => {
    const s = n.settings || {};
    const dead3rdParty = n.widgetType === 'shortcode' && typeof s.shortcode === 'string' && /\[(contact-form-7|wpforms|ninja_form|formidable|gravityform)\b/i.test(s.shortcode);
    const thirdPartyWidget = /^(wpforms|contact-form-7|elementskit-contact-form7|elementskit-wpforms|elementskit-ninja-forms|ekit-cf7|ninja-forms)/i.test(n.widgetType || '');
    const proForm = n.widgetType === 'form' && !opts.hasElementorPro;
    if (n.elType === 'widget' && (dead3rdParty || thirdPartyWidget || proForm)) {
      converted++;
      const title = typeof s.form_name === 'string' && s.form_name !== 'New Form' ? s.form_name : undefined;
      const button = typeof s.button_text === 'string' ? s.button_text : undefined;
      return { ...formWidget({ type: 'contact', title, button }, n.id) };
    }
    return n.elements?.length ? { ...n, elements: walk(n.elements) } : n;
  });
  return { elements: walk(elements), converted };
}

/** Does the page contain a SiteForge form? */
export function hasForms(elements: Node[]): boolean {
  return elements.some((n) => (n.widgetType === 'shortcode' && parseShortcode(n.settings?.shortcode) !== null) || (n.elements ? hasForms(n.elements) : false));
}
