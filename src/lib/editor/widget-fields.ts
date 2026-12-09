/**
 * Which settings the editor shows for each widget, using Elementor's real
 * setting keys (verified against the kits in templates/). Widgets not listed
 * fall back to a heuristic that finds their human-readable text settings.
 */
import type { EditorNode } from './tree';
import { getSettingPath } from './tree';

export type FieldKind = 'text' | 'textarea' | 'richtext' | 'url' | 'image' | 'number' | 'color' | 'align';

export interface FieldDef {
  /** Dotted path inside settings, e.g. "link.url". */
  path: string;
  label: string;
  kind: FieldKind;
  /** Section in the properties panel. */
  group: 'content' | 'style';
  /** Unit stored next to a number, e.g. space.size with space.unit = "px". */
  unitPath?: string;
}

const align = (path = 'align'): FieldDef => ({ path, label: 'Alignment', kind: 'align', group: 'style' });

const KNOWN: Record<string, FieldDef[]> = {
  heading: [
    { path: 'title', label: 'Heading text', kind: 'textarea', group: 'content' },
    { path: 'link.url', label: 'Link', kind: 'url', group: 'content' },
    { path: 'title_color', label: 'Text colour', kind: 'color', group: 'style' },
    align(),
  ],
  'text-editor': [
    { path: 'editor', label: 'Text', kind: 'richtext', group: 'content' },
    { path: 'text_color', label: 'Text colour', kind: 'color', group: 'style' },
    align(),
  ],
  button: [
    { path: 'text', label: 'Button text', kind: 'text', group: 'content' },
    { path: 'link.url', label: 'Link', kind: 'url', group: 'content' },
    { path: 'button_text_color', label: 'Text colour', kind: 'color', group: 'style' },
    { path: 'background_color', label: 'Background colour', kind: 'color', group: 'style' },
    align(),
  ],
  image: [
    { path: 'image.url', label: 'Image', kind: 'image', group: 'content' },
    { path: 'image.alt', label: 'Alt text (for screen readers)', kind: 'text', group: 'content' },
    { path: 'link.url', label: 'Link', kind: 'url', group: 'content' },
    align(),
  ],
  'icon-box': [
    { path: 'title_text', label: 'Title', kind: 'text', group: 'content' },
    { path: 'description_text', label: 'Description', kind: 'textarea', group: 'content' },
    { path: 'link.url', label: 'Link', kind: 'url', group: 'content' },
    align('text_align'),
  ],
  'image-box': [
    { path: 'image.url', label: 'Image', kind: 'image', group: 'content' },
    { path: 'title_text', label: 'Title', kind: 'text', group: 'content' },
    { path: 'description_text', label: 'Description', kind: 'textarea', group: 'content' },
    { path: 'link.url', label: 'Link', kind: 'url', group: 'content' },
    align('text_align'),
  ],
  counter: [
    { path: 'starting_number', label: 'Start number', kind: 'number', group: 'content' },
    { path: 'ending_number', label: 'End number', kind: 'number', group: 'content' },
    { path: 'prefix', label: 'Prefix', kind: 'text', group: 'content' },
    { path: 'suffix', label: 'Suffix', kind: 'text', group: 'content' },
    { path: 'title', label: 'Title', kind: 'text', group: 'content' },
  ],
  spacer: [{ path: 'space.size', unitPath: 'space.unit', label: 'Height', kind: 'number', group: 'style' }],
  divider: [{ path: 'color', label: 'Colour', kind: 'color', group: 'style' }],
  icon: [{ path: 'primary_color', label: 'Colour', kind: 'color', group: 'style' }, align()],
  'elementskit-progressbar': [
    { path: 'ekit_progressbar_title', label: 'Title', kind: 'text', group: 'content' },
    { path: 'ekit_progressbar_percentage', label: 'Percentage', kind: 'number', group: 'content' },
  ],
  jkit_heading: [
    { path: 'sg_title_before', label: 'Text before', kind: 'text', group: 'content' },
    { path: 'sg_title_focused', label: 'Highlighted text', kind: 'text', group: 'content' },
    { path: 'sg_title_after', label: 'Text after', kind: 'text', group: 'content' },
    { path: 'sg_subtitle_heading', label: 'Subtitle', kind: 'text', group: 'content' },
  ],
  jkit_team: [
    { path: 'sg_member_name', label: 'Name', kind: 'text', group: 'content' },
    { path: 'sg_member_position', label: 'Position', kind: 'text', group: 'content' },
    { path: 'sg_member_description', label: 'Description', kind: 'textarea', group: 'content' },
  ],
};

/** Repeater lists whose items have a text field the editor can expose. */
const REPEATERS: Record<string, { path: string; itemFields: { key: string; label: string; kind: FieldKind }[] }> = {
  'icon-list': { path: 'icon_list', itemFields: [{ key: 'text', label: 'Item', kind: 'text' }, { key: 'link.url', label: 'Link', kind: 'url' }] },
  accordion: { path: 'tabs', itemFields: [{ key: 'tab_title', label: 'Title', kind: 'text' }, { key: 'tab_content', label: 'Content', kind: 'textarea' }] },
  toggle: { path: 'tabs', itemFields: [{ key: 'tab_title', label: 'Title', kind: 'text' }, { key: 'tab_content', label: 'Content', kind: 'textarea' }] },
  tabs: { path: 'tabs', itemFields: [{ key: 'tab_title', label: 'Title', kind: 'text' }, { key: 'tab_content', label: 'Content', kind: 'textarea' }] },
  slides: { path: 'slides', itemFields: [{ key: 'heading', label: 'Heading', kind: 'text' }, { key: 'description', label: 'Description', kind: 'textarea' }, { key: 'button_text', label: 'Button', kind: 'text' }] },
  'testimonial-carousel': { path: 'slides', itemFields: [{ key: 'content', label: 'Quote', kind: 'textarea' }, { key: 'name', label: 'Name', kind: 'text' }, { key: 'title', label: 'Title', kind: 'text' }] },
};

const TEXTY_KEY = /(title|text|name|desc|heading|subtitle|label|caption|content|editor|button|phone|email|address|prefix|suffix|before|after|focused|quote)/;
const STYLE_KEY = /(align|animation|shape|border|background|_size|size_|style|view|hover|hide|effect|concept|_shadow|shadow_|transform|scroll|toggle|_tag$|header_size|position_|_position$|_type$|layout|direction|overlay|icon_|_icon|selected_icon|font|typography|color|width|height|padding|margin|gap|duration|_bg|_unit)/;

/** Values that are switches or options, never text. */
const OPTION_WORDS = new Set(['yes', 'no', 'none', 'auto', 'self', 'show', 'hide', 'default', 'true', 'false', 'on', 'off', 'left', 'right', 'center', 'top', 'bottom', 'inherit', 'custom', 'classic']);

/** Heuristic for widgets we have no explicit map for: their readable text settings. */
export function guessTextFields(settings: Record<string, unknown> | undefined): FieldDef[] {
  if (!settings) return [];
  const out: FieldDef[] = [];
  for (const [key, value] of Object.entries(settings)) {
    if (key.startsWith('_') || key.startsWith('__')) continue;
    if (typeof value !== 'string' || value.trim().length < 2) continue;
    if (!TEXTY_KEY.test(key) || STYLE_KEY.test(key)) continue;
    // Skip values that look like option keywords ("yes", "left", "classic").
    // (Only the word lists of animated/rotating headlines may hold one real lowercase word.)
    if (/^[a-z0-9_-]+$/.test(value) && value.length < 16 && !(/(rotating|animated|typed|typing)[a-z_]*_text$/.test(key) && /^[a-z]{3,}$/.test(value) && !OPTION_WORDS.has(value))) continue;
    // …and longer option slugs ("underline-zigzag", "fade_in_up"): words joined without spaces.
    if (/^[a-z0-9]+([_-][a-z0-9]+)+$/.test(value) && value.length <= 40) continue;
    const isHtml = /<[a-z][\s\S]*>/i.test(value);
    out.push({
      path: key,
      label: humanize(key),
      kind: isHtml ? 'richtext' : value.length > 60 ? 'textarea' : 'text',
      group: 'content',
    });
  }
  return out;
}

/** Unknown widgets: the first list setting whose items have readable text (accordion items, price lists, …). */
export function guessRepeater(settings: Record<string, unknown> | undefined): { path: string; itemFields: { key: string; label: string; kind: FieldDef['kind'] }[] } | undefined {
  if (!settings) return undefined;
  for (const [path, value] of Object.entries(settings)) {
    if (path.startsWith('_') || !Array.isArray(value) || value.length === 0) continue;
    const keys = new Map<string, FieldDef['kind']>();
    for (const item of value) {
      if (!item || typeof item !== 'object') continue;
      for (const f of guessTextFields(item as Record<string, unknown>)) if (!keys.has(f.path)) keys.set(f.path, f.kind);
    }
    if (keys.size) return { path, itemFields: [...keys].map(([key, kind]) => ({ key, label: humanize(key), kind })) };
  }
  return undefined;
}

export function humanize(key: string): string {
  const cleaned = key
    .replace(/^(sg_|st_|ekit_|jkit_|ekit_)/, '')
    .replace(/[_-]+/g, ' ')
    .trim();
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

export interface RepeaterFieldGroup {
  path: string;
  items: { index: number; fields: FieldDef[] }[];
}

export function getFieldsFor(node: EditorNode): { fields: FieldDef[]; repeater: RepeaterFieldGroup | null } {
  const type = node.widgetType ?? '';
  const known = KNOWN[type];
  const fields = known ? known : node.elType === 'widget' ? guessTextFields(node.settings) : [];
  let repeater: RepeaterFieldGroup | null = null;
  const rep = REPEATERS[type] ?? (known || node.elType !== 'widget' ? undefined : guessRepeater(node.settings));
  if (rep) {
    const list = getSettingPath(node.settings, rep.path);
    if (Array.isArray(list)) {
      repeater = {
        path: rep.path,
        items: list.map((_, index) => ({
          index,
          fields: rep.itemFields.map((f) => ({ path: `${rep.path}.${index}.${f.key}`, label: f.label, kind: f.kind, group: 'content' as const })),
        })),
      };
    }
  }
  return { fields, repeater };
}

const TYPE_NAMES: Record<string, string> = {
  heading: 'Heading',
  'text-editor': 'Text',
  image: 'Image',
  button: 'Button',
  icon: 'Icon',
  'icon-list': 'Icon list',
  'icon-box': 'Icon box',
  'image-box': 'Image box',
  counter: 'Counter',
  spacer: 'Spacer',
  divider: 'Divider',
  'image-carousel': 'Image carousel',
  'social-icons': 'Social icons',
  video: 'Video',
  google_maps: 'Map',
};

/** Short label for layers and toolbars, using the element's own text when it has some. */
export function nodeLabel(node: EditorNode): string {
  if (node.elType === 'container') return node.settings?.content_width === 'full' ? 'Container (full width)' : 'Container';
  if (node.elType === 'section') return 'Section';
  if (node.elType === 'column') return 'Column';
  const type = node.widgetType ?? 'widget';
  const base = TYPE_NAMES[type] ?? humanize(type);
  const s = node.settings ?? {};
  const text = [s.title, s.text, s.title_text, s.sg_title_focused, s.sg_member_name, s.ekit_progressbar_title].find(
    (v) => typeof v === 'string' && v.trim()
  ) as string | undefined;
  if (text) return `${base}: ${stripTags(text).slice(0, 40)}`;
  return base;
}

export function stripTags(html: string): string {
  return html.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
}
