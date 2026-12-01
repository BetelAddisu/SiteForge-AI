/**
 * Responsive engine for Elementor-style templates.
 *
 * Elementor stores responsive control values as `key` (desktop),
 * `key_tablet`, `key_mobile` and `key_widescreen`, and hides elements per
 * device with the `hide_on` array (mapped to `elementor-hidden-{device}`).
 * This module turns those values into per-breakpoint CSS emitted alongside the
 * rendered page, using Elementor's default breakpoints.
 */

export const BREAKPOINTS = {
  // Elementor default custom-breakpoints values (px).
  mobileMax: 767,
  tabletMax: 1024,
  widescreenMin: 2400,
} as const;

export type ResponsiveDevice = 'desktop' | 'tablet' | 'mobile' | 'widescreen';

export interface ResponsiveValue {
  desktop?: unknown;
  tablet?: unknown;
  mobile?: unknown;
  widescreen?: unknown;
}

const DEVICE_KEYS: Array<[ResponsiveDevice, string]> = [
  ['desktop', ''],
  ['tablet', '_tablet'],
  ['mobile', '_mobile'],
  ['widescreen', '_widescreen'],
];

/**
 * Return the per-device values for a setting key, trying both the plain key
 * (sections) and the `_`-prefixed key (columns/containers/widgets).
 */
export function getResponsiveValue(
  settings: Record<string, unknown>,
  key: string
): ResponsiveValue {
  const out: ResponsiveValue = {};
  for (const [device, suffix] of DEVICE_KEYS) {
    const k = `${key}${suffix}`;
    const val = settings[k];
    if (val !== undefined && val !== null && val !== '') {
      out[device] = val;
      continue;
    }
    const underscored = settings[`_${k}`];
    if (underscored !== undefined && underscored !== null && underscored !== '') {
      out[device] = underscored;
    }
  }
  return out;
}

/** Convert an Elementor dimension value to CSS (handles both `{size,unit}`
 * single values and `{top,right,bottom,left,unit}` shorthand objects). */
export function dimToCss(v: unknown): string | null {
  if (v === undefined || v === null || v === '') return null;
  if (typeof v === 'number') return Number.isNaN(v) ? null : `${v}px`;
  if (typeof v === 'object') {
    const o = v as { size?: unknown; unit?: unknown; top?: unknown; right?: unknown; bottom?: unknown; left?: unknown };
    if (o.top !== undefined && o.top !== null && o.top !== '') {
      const u = typeof o.unit === 'string' && o.unit ? o.unit : 'px';
      const num = (x: unknown): string | null => {
        if (x === undefined || x === null || x === '') return null;
        const n = parseFloat(String(x));
        return Number.isNaN(n) ? null : `${n}${u}`;
      };
      const t = num(o.top) ?? '0' + u;
      const r = num(o.right ?? o.top) ?? t;
      const b = num(o.bottom ?? o.top) ?? t;
      const l = num(o.left ?? o.right ?? o.top) ?? r;
      return `${t} ${r} ${b} ${l}`;
    }
    if (o.size !== undefined && o.size !== null && o.size !== '') {
      const n = parseFloat(String(o.size));
      if (Number.isNaN(n)) return null;
      const unit = typeof o.unit === 'string' && o.unit ? o.unit : 'px';
      return `${n}${unit}`;
    }
  }
  const s = String(v).trim();
  return s === '' ? null : s;
}

const ALIGN_MAP: Record<string, string> = {
  left: 'left',
  center: 'center',
  right: 'right',
  justify: 'justify',
};

const CONTENT_POSITION_MAP: Record<string, string> = {
  top: 'flex-start',
  middle: 'center',
  bottom: 'flex-end',
  center: 'center',
};

export interface ResponsiveProp {
  keys: string[];
  css: string;
  /** Convert the raw value to a CSS value (defaults to passthrough). */
  convert?: (v: unknown) => string | null;
  /** Emit the declaration with `!important` so it overrides the inline
   * desktop value on the element (required for the CSS-variable flex props). */
  important?: boolean;
}

/** Props that apply to every element type (padding/margin mostly `_`-prefixed). */
const BASE_PROPS: ResponsiveProp[] = [
  { keys: ['padding'], css: 'padding' },
  { keys: ['margin'], css: 'margin' },
  { keys: ['gap'], css: 'gap' },
  { keys: ['min_height', 'min_height_size'], css: 'min-height' },
];

const STRING_PROPS: ResponsiveProp[] = [
  { keys: ['flex_direction'], css: '--flex-direction', important: true },
  { keys: ['flex_justify_content'], css: '--justify-content', important: true },
  { keys: ['flex_align_items'], css: '--align-items', important: true },
  { keys: ['flex_wrap'], css: '--flex-wrap', important: true },
  { keys: ['flex_align_content'], css: '--align-content', important: true },
  { keys: ['justify_content'], css: 'justify-content' },
  { keys: ['align_items'], css: 'align-items' },
  { keys: ['content_position'], css: 'align-items', convert: v => CONTENT_POSITION_MAP[String(v)] ?? String(v) },
  { keys: ['align'], css: 'text-align', convert: v => ALIGN_MAP[String(v)] ?? null },
  { keys: ['text_align'], css: 'text-align' },
];

/** Convert Elementor's `flex_gap` object to `gap` CSS value for a breakpoint. */
function flexGapToCss(v: unknown): string | null {
  if (!v || typeof v !== 'object') return null;
  const g = v as { column?: unknown; row?: unknown; size?: unknown; unit?: unknown };
  const unit = typeof g.unit === 'string' && g.unit ? g.unit : 'px';
  const row = g.row ?? g.size;
  const col = g.column ?? g.size;
  const fmt = (x: unknown): string | null => (x === undefined || x === null || x === '') ? null : `${x}${unit}`;
  const r = fmt(row);
  const c = fmt(col);
  if (!r && !c) return null;
  return `${r || c} ${c || r}`;
}

const DIM_PROPS: ResponsiveProp[] = BASE_PROPS.map(p => ({
  ...p,
  convert: (v: unknown) => dimToCss(v),
}));

const GAP_PROPS: ResponsiveProp[] = [
  { keys: ['flex_gap'], css: 'gap', convert: v => flexGapToCss(v) },
];

const MEDIA_QUERIES: Array<[ResponsiveDevice, string]> = [
  ['tablet', `@media (max-width: ${BREAKPOINTS.tabletMax}px)`],
  ['mobile', `@media (max-width: ${BREAKPOINTS.mobileMax}px)`],
  ['widescreen', `@media (min-width: ${BREAKPOINTS.widescreenMin}px)`],
];

/**
 * Build responsive CSS rules for a single element keyed on
 * `.elementor-element-{id}`. Desktop is ignored here because it is already
 * applied via inline styles / static classes; only overrides that differ from
 * the desktop value are emitted.
 */
export function collectElementResponsiveCss(
  id: string,
  elType: 'section' | 'column' | 'container' | 'widget',
  settings: Record<string, unknown>
): string {
  const props = elType === 'widget' ? [...DIM_PROPS, ...STRING_PROPS, ...GAP_PROPS] : [...DIM_PROPS, ...STRING_PROPS, ...GAP_PROPS];
  const selectors: string[] = [];
  const declsByDevice = new Map<ResponsiveDevice, string[]>();

  for (const prop of props) {
    const values = getResponsiveValue(settings, prop.keys[0]);
    const desktop = values.desktop;
    for (const [device] of MEDIA_QUERIES) {
      const raw = values[device];
      if (raw === undefined) continue;
      if (raw === desktop) continue;
      const val = prop.convert ? prop.convert(raw) : String(raw);
      if (val === null) continue;
      if (!declsByDevice.has(device)) declsByDevice.set(device, []);
      declsByDevice.get(device)!.push(`${prop.css}:${val}${prop.important ? ' !important' : ''}`);
    }
  }

  // Column widths: `_inline_size_tablet` / `_inline_size_mobile` must override
  // the hardcoded full-width column collapse, hence `!important`.
  if (elType === 'column') {
    const inline = getResponsiveValue(settings, '_inline_size');
    for (const [device] of MEDIA_QUERIES) {
      const raw = inline[device];
      if (raw === undefined || raw === null || raw === '') continue;
      if (raw === inline.desktop) continue;
      const n = parseFloat(String(raw));
      if (Number.isNaN(n) || n <= 0) continue;
      if (!declsByDevice.has(device)) declsByDevice.set(device, []);
      declsByDevice.get(device)!.push(`width:${n}% !important`);
    }
  }

  // Container width per device (`width_tablet` / `width_mobile`).
  if (elType === 'container') {
    const w = getResponsiveValue(settings, 'width');
    for (const [device] of MEDIA_QUERIES) {
      const raw = w[device];
      if (raw === undefined || raw === null || raw === '' || raw === w.desktop) continue;
      const val = dimToCss(raw);
      if (!val) continue;
      if (!declsByDevice.has(device)) declsByDevice.set(device, []);
      declsByDevice.get(device)!.push(`--width:${val} !important`);
    }
  }

  // Custom element width (`_element_width: custom` + `_element_custom_width`).
  const customWidth = getResponsiveValue(settings, '_element_custom_width');
  const elementWidth = getResponsiveValue(settings, '_element_width');
  for (const [device] of MEDIA_QUERIES) {
    const widthMode = elementWidth[device] ?? elementWidth.desktop;
    const raw = customWidth[device];
    if (raw === undefined || raw === null || raw === '') continue;
    if (widthMode !== 'custom') continue;
    if (raw === customWidth.desktop) continue;
    const val = dimToCss(raw);
    if (!val) continue;
    if (!declsByDevice.has(device)) declsByDevice.set(device, []);
    declsByDevice.get(device)!.push(`width:${val}`);
  }

  for (const [device, mq] of MEDIA_QUERIES) {
    const decls = declsByDevice.get(device);
    if (!decls || decls.length === 0) continue;
    selectors.push(`${mq} { .elementor-element-${id} { ${decls.join(';')}; } }`);
  }

  return selectors.join('\n');
}

/** Minimal element shape (kept local to avoid importing the renderer). */
export interface ResponsiveNode {
  id?: string;
  elType?: string;
  settings?: Record<string, unknown>;
  elements?: ResponsiveNode[];
}

/** Walk an element tree and collect responsive CSS for every element with an id. */
export function collectResponsiveCss(elements: ResponsiveNode[]): string {
  const rules: string[] = [];
  const walk = (nodes: ResponsiveNode[]): void => {
    for (const node of nodes) {
      const elType = node.elType as 'section' | 'column' | 'container' | 'widget';
      const settings = node.settings || {};
      if (node.id && ['section', 'column', 'container', 'widget'].includes(elType)) {
        const css = collectElementResponsiveCss(String(node.id), elType, settings);
        if (css) rules.push(css);
      }
      if (Array.isArray(node.elements)) walk(node.elements);
    }
  };
  walk(elements);
  return rules.join('\n');
}
