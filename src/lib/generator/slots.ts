/**
 * Text slots: every piece of visible text on a page that generation may
 * rewrite, with enough context (section role, kind, original length) for AI
 * or the deterministic filler to write a good replacement.
 */
import type { EditorNode } from '../editor/tree';
import { setSettingPath } from '../editor/tree';
import type { SectionRole } from '../library/sections';
import { guessTextFields } from '../editor/widget-fields';

export type SlotKind = 'heading' | 'subheading' | 'text' | 'button' | 'item-title' | 'item-text' | 'number' | 'label' | 'testimonial' | 'name';

export interface Slot {
  /** Stable key: `${nodeId}:${path}`. */
  key: string;
  nodeId: string;
  path: string;
  kind: SlotKind;
  html: boolean;
  original: string;
  /** Plain text version of original (what AI sees). */
  plain: string;
  sectionIndex: number;
  role: SectionRole;
  widgetType: string;
  /**
   * Decorative text, not content: e.g. a huge see-through word placed over the design
   * ("COFFEEINE" behind a hero). It gets a short word, never a sentence, and is not sent to AI.
   */
  decorative?: boolean;
}

/** A colour that is mostly see-through (#rrggbbaa / rgba with alpha ≤ 50%). */
function faint(v: unknown): boolean {
  if (typeof v !== 'string') return false;
  const hex = /^#[0-9a-f]{6}([0-9a-f]{2})$/i.exec(v.trim());
  if (hex) return parseInt(hex[1], 16) <= 0x80;
  const rgba = /^rgba?\([^)]*,\s*([\d.]+)\s*\)$/i.exec(v.trim());
  return Boolean(rgba && v.trim().toLowerCase().startsWith('rgba') && Number(rgba[1]) <= 0.5);
}

/**
 * Decoration, not content: headings drawn in a faint colour, or a single word laid over the layout
 * (absolute/fixed). A positioned badge with a phrase ("25 Years Experience") is content.
 */
export function isDecorative(settings: Record<string, unknown>, text = ''): boolean {
  if (['title_color', 'color', 'text_color', 'heading_color'].some((k) => faint(settings[k]))) return true;
  const pos = settings._position;
  return (pos === 'absolute' || pos === 'fixed') && Boolean(text) && !/\s/.test(text.trim());
}

const strip = (s: string) => s.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

interface FieldRule { path: string; kind: SlotKind; html?: boolean }

const RULES: Record<string, FieldRule[]> = {
  heading: [{ path: 'title', kind: 'heading' }],
  'text-editor': [{ path: 'editor', kind: 'text', html: true }],
  button: [{ path: 'text', kind: 'button' }],
  'icon-box': [{ path: 'title_text', kind: 'item-title' }, { path: 'description_text', kind: 'item-text' }],
  'image-box': [{ path: 'title_text', kind: 'item-title' }, { path: 'description_text', kind: 'item-text' }],
  counter: [{ path: 'title', kind: 'label' }],
  'elementskit-progressbar': [{ path: 'ekit_progressbar_title', kind: 'label' }],
  jkit_heading: [{ path: 'sg_title_before', kind: 'heading' }, { path: 'sg_title_focused', kind: 'heading' }, { path: 'sg_title_after', kind: 'heading' }, { path: 'sg_subtitle_heading', kind: 'subheading' }],
  jkit_team: [{ path: 'sg_member_name', kind: 'name' }, { path: 'sg_member_position', kind: 'label' }, { path: 'sg_member_description', kind: 'item-text' }],
  'elementskit-heading': [{ path: 'ekit_heading_title', kind: 'heading', html: true }, { path: 'ekit_heading_sub_title', kind: 'subheading' }, { path: 'ekit_heading_extra_title', kind: 'text', html: true }],
  'elementskit-icon-box': [{ path: 'ekit_icon_box_title_text', kind: 'item-title' }, { path: 'ekit_icon_box_description_text', kind: 'item-text' }, { path: 'ekit_icon_box_btn_text', kind: 'button' }],
  testimonial: [{ path: 'testimonial_content', kind: 'testimonial' }, { path: 'testimonial_name', kind: 'name' }, { path: 'testimonial_job', kind: 'label' }],
};

const LIST_RULES: Record<string, { list: string; fields: FieldRule[] }> = {
  'icon-list': { list: 'icon_list', fields: [{ path: 'text', kind: 'item-title' }] },
  accordion: { list: 'tabs', fields: [{ path: 'tab_title', kind: 'item-title' }, { path: 'tab_content', kind: 'item-text', html: true }] },
  toggle: { list: 'tabs', fields: [{ path: 'tab_title', kind: 'item-title' }, { path: 'tab_content', kind: 'item-text', html: true }] },
  tabs: { list: 'tabs', fields: [{ path: 'tab_title', kind: 'item-title' }, { path: 'tab_content', kind: 'item-text', html: true }] },
  'testimonial-carousel': { list: 'slides', fields: [{ path: 'content', kind: 'testimonial' }, { path: 'name', kind: 'name' }, { path: 'title', kind: 'label' }] },
  'elementskit-testimonial': { list: 'ekit_testimonial_data', fields: [{ path: 'review', kind: 'testimonial' }, { path: 'client_name', kind: 'name' }, { path: 'designation', kind: 'label' }] },
  jkit_testimonials: { list: 'sg_testimonials_list', fields: [{ path: 'sg_testimonials_list_review', kind: 'testimonial' }, { path: 'sg_testimonials_list_client_name', kind: 'name' }, { path: 'sg_testimonials_list_designation', kind: 'label' }] },
  slides: { list: 'slides', fields: [{ path: 'heading', kind: 'heading' }, { path: 'description', kind: 'text' }, { path: 'button_text', kind: 'button' }] },
};

/** Slot kind from a setting name for widgets without an explicit rule. */
export function guessKind(key: string, text: string): SlotKind {
  const k = key.toLowerCase();
  if (/(member|client|author|person)_?name/.test(k)) return 'name';
  if (/review|testimonial|quote/.test(k)) return 'testimonial';
  if (/button|btn|label|link_text|cta/.test(k)) return text.length > 40 ? 'text' : 'button';
  if (/sub|before|after|prefix|suffix|focused|animated/.test(k)) return 'subheading';
  if (/title|heading|header/.test(k) && !/desc/.test(k)) return 'heading';
  if (/desc|content|text|editor|paragraph|excerpt/.test(k)) return text.length > 50 ? 'text' : 'item-text';
  if (/name/.test(k)) return 'heading';
  return text.length > 60 ? 'text' : 'label';
}

/** Collect slots from sections (one entry per top-level section, with its role). */
export function collectSlots(sections: { node: EditorNode; role: SectionRole }[], maxSlots = 320): Slot[] {
  const slots: Slot[] = [];
  sections.forEach(({ node, role }, sectionIndex) => {
    const visit = (n: EditorNode) => {
      if (slots.length >= maxSlots) return;
      if (n.elType === 'widget' && n.widgetType) {
        const widgetType = n.widgetType;
        const s = n.settings ?? {};
        const testimonialWidget = /testimonial/.test(n.widgetType);
        const mark = (slot: Slot): Slot => ((slot.kind === 'heading' || slot.kind === 'subheading' || slot.kind === 'label') && isDecorative(s, slot.plain) ? { ...slot, decorative: true } : slot);
        for (const r of RULES[n.widgetType] ?? []) {
          const v = s[r.path];
          if (typeof v === 'string' && strip(v)) {
            const kind = testimonialWidget || role !== 'testimonials' ? r.kind : r.kind === 'text' || r.kind === 'item-text' ? 'testimonial' : r.kind;
            slots.push(mark({ key: `${n.id}:${r.path}`, nodeId: n.id, path: r.path, kind, html: !!r.html, original: v, plain: strip(v), sectionIndex, role, widgetType }));
          }
        }
        if (!RULES[widgetType] && !LIST_RULES[widgetType]) {
          // Plugin widgets without a specific rule: find their readable text fields…
          for (const f of guessTextFields(s)) {
            const v = s[f.path];
            if (typeof v !== 'string' || !strip(v)) continue;
            slots.push(mark({ key: `${n.id}:${f.path}`, nodeId: n.id, path: f.path, kind: guessKind(f.path, strip(v)), html: f.kind === 'richtext', original: v, plain: strip(v), sectionIndex, role, widgetType }));
          }
          // …including inside their repeater lists (e.g. list[].list_title).
          for (const [listKey, list] of Object.entries(s)) {
            if (!Array.isArray(list) || listKey.startsWith('_')) continue;
            list.forEach((item, i) => {
              if (!item || typeof item !== 'object' || Array.isArray(item)) return;
              for (const f of guessTextFields(item as Record<string, unknown>)) {
                const v = (item as Record<string, unknown>)[f.path];
                if (typeof v !== 'string' || !strip(v)) continue;
                const path = `${listKey}.${i}.${f.path}`;
                slots.push({ key: `${n.id}:${path}`, nodeId: n.id, path, kind: guessKind(f.path, strip(v)), html: f.kind === 'richtext', original: v, plain: strip(v), sectionIndex, role, widgetType });
              }
            });
          }
        }
        const lr = LIST_RULES[n.widgetType];
        const list = lr ? s[lr.list] : undefined;
        if (lr && Array.isArray(list)) {
          list.forEach((item, i) => {
            if (!item || typeof item !== 'object') return;
            for (const f of lr.fields) {
              const v = (item as Record<string, unknown>)[f.path];
              if (typeof v === 'string' && strip(v)) {
                const path = `${lr.list}.${i}.${f.path}`;
                slots.push({ key: `${n.id}:${path}`, nodeId: n.id, path, kind: f.kind, html: !!f.html, original: v, plain: strip(v), sectionIndex, role, widgetType });
              }
            }
          });
        }
      }
      n.elements?.forEach(visit);
    };
    visit(node);
  });
  return slots.slice(0, maxSlots);
}

/** Wrap plain replacement text the way the original stored it. */
export function formatForSlot(slot: Slot, text: string): string {
  if (!slot.html) return text;
  const esc = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const paras = esc.split(/\n{2,}/).map((p) => p.replace(/\n/g, '<br>'));
  return paras.map((p) => `<p>${p}</p>`).join('');
}

/** Apply replacements (slot key → plain text) to a tree, immutably. */
export function applySlots(tree: EditorNode[], slots: Slot[], replacements: Record<string, string>): EditorNode[] {
  const byNode = new Map<string, { path: string; value: string }[]>();
  for (const slot of slots) {
    const text = replacements[slot.key];
    if (typeof text !== 'string' || !text.trim()) continue;
    const list = byNode.get(slot.nodeId) ?? [];
    list.push({ path: slot.path, value: formatForSlot(slot, text.trim()) });
    byNode.set(slot.nodeId, list);
  }
  if (!byNode.size) return tree;
  const walk = (nodes: EditorNode[]): EditorNode[] =>
    nodes.map((n) => {
      const edits = byNode.get(n.id);
      let next = n;
      if (edits) {
        let settings = n.settings ?? {};
        for (const e of edits) settings = setSettingPath(settings, e.path, e.value);
        next = { ...n, settings };
      }
      if (n.elements?.length) {
        const children = walk(n.elements);
        if (children !== n.elements) next = { ...next, elements: children };
      }
      return next;
    });
  return walk(tree);
}
