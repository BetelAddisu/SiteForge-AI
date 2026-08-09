/**
 * Global Kit (Site Settings) engine.
 *
 * Reproduces Elementor's `core/kits/documents/*` behavior:
 *  - global colors -> `--e-global-color-{_id}` custom properties
 *  - global typography -> `--e-global-typography-{_id}-{prop}` custom properties
 *  - theme styles (body / headings / buttons / form fields / images / links)
 *    emitted as scoped rules
 *  - `globals/colors?id=x` / `globals/typography?id=x` resolution is handled
 *    by the values/controls modules via `var(--e-global-...)` tokens.
 */

import { Stylesheet } from './stylesheet';
import { resolveColorValue, unitize, dimensionsToCss, type SettingValue } from './values';

// Elementor default global kit values (from reference/includes/base + kits tabs).
export const ELEMENTOR_DEFAULT_COLORS = {
  primary: '#6EC1E4',
  secondary: '#54595F',
  text: '#7A7A7A',
  accent: '#61CE70',
};

export interface KitColorEntry {
  _id: string;
  title: string;
  color: string;
}

export interface KitTypographyEntry {
  _id: string;
  title: string;
  typography_typography?: string;
  typography_font_family?: string;
  typography_font_size?: { size?: number | string; unit?: string };
  typography_font_weight?: string | number;
  typography_line_height?: { size?: number | string; unit?: string };
  typography_letter_spacing?: { size?: number | string; unit?: string };
  typography_text_transform?: string;
  typography_font_style?: string;
  typography_text_decoration?: string;
  typography_word_spacing?: { size?: number | string; unit?: string };
}

/** Elementor Global Kit styles extracted from template settings. */
export interface ElementorKitStyles {
  systemColors: KitColorEntry[];
  customColors: KitColorEntry[];
  systemTypography: KitTypographyEntry[];
  customTypography: KitTypographyEntry[];
  defaultGenericFonts?: string;
  pageBackground?: string;
}

export interface GlobalTypography {
  fontFamily?: string;
  fontSize?: string;
  fontWeight?: string;
  lineHeight?: string;
  letterSpacing?: string;
  textTransform?: string;
  fontStyle?: string;
  textDecoration?: string;
  wordSpacing?: string;
}

export interface ResolvedStyles {
  colors: Record<string, string>;
  typography: Record<string, GlobalTypography>;
  defaultFonts: { heading: string; body: string };
  pageBackground?: string;
}

export interface KitContext {
  colors: Record<string, string>;
  typography: Record<string, GlobalTypography>;
  defaultGenericFonts: string;
  pageBackground?: string;
  /** Raw kit/page settings for theme-style generation. */
  pageSettings?: Record<string, unknown>;
}

function dim(v: unknown): string | undefined {
  if (v === undefined || v === null || v === '') return undefined;
  if (typeof v === 'object') {
    const o = v as { size?: unknown; unit?: unknown };
    if (o.size === undefined || o.size === null || o.size === '') return undefined;
    const n = parseFloat(String(o.size));
    if (Number.isNaN(n)) return undefined;
    return `${n}${(o.unit as string) || 'px'}`;
  }
  const s = String(v).trim();
  return s === '' ? undefined : s;
}

function toTypo(t: KitTypographyEntry): GlobalTypography {
  return {
    fontFamily: t.typography_font_family,
    fontSize: dim(t.typography_font_size),
    fontWeight: String(t.typography_font_weight ?? '400'),
    lineHeight: dim(t.typography_line_height),
    letterSpacing: dim(t.typography_letter_spacing),
    textTransform: t.typography_text_transform,
    fontStyle: t.typography_font_style,
    textDecoration: t.typography_text_decoration,
    wordSpacing: dim(t.typography_word_spacing),
  };
}

export function resolveKitStyles(kitStyles: ElementorKitStyles): ResolvedStyles {
  const colors: Record<string, string> = {};
  const typography: Record<string, GlobalTypography> = {};
  kitStyles.systemColors.forEach(c => { colors[c._id] = c.color; });
  kitStyles.customColors.forEach(c => { colors[c._id] = c.color; });
  kitStyles.systemTypography.forEach(t => { typography[t._id] = toTypo(t); });
  kitStyles.customTypography.forEach(t => { typography[t._id] = toTypo(t); });
  return {
    colors,
    typography,
    defaultFonts: {
      heading: typography.primary?.fontFamily || 'Roboto',
      body: typography.text?.fontFamily || 'Roboto',
    },
    pageBackground: kitStyles.pageBackground,
  };
}

export function buildKitContext(resolved: ResolvedStyles, pageSettings?: Record<string, unknown>, genericFonts = 'Sans-serif'): KitContext {
  return {
    colors: resolved.colors,
    typography: resolved.typography,
    defaultGenericFonts: genericFonts,
    pageBackground: resolved.pageBackground,
    pageSettings,
  };
}

/**
 * Emit the kit custom properties block (scoped to `:root` for the standalone
 * preview; Elementor scopes them to the `.elementor-kit-{id}` body class).
 */
export function buildKitCssVars(resolved: ResolvedStyles, genericFonts = 'Sans-serif'): string {
  const lines: string[] = [];
  for (const [id, color] of Object.entries(resolved.colors)) {
    if (color) lines.push(`--e-global-color-${id}: ${color};`);
  }
  const typoKeys: Array<[keyof GlobalTypography, string]> = [
    ['fontFamily', 'font-family'],
    ['fontSize', 'font-size'],
    ['fontWeight', 'font-weight'],
    ['lineHeight', 'line-height'],
    ['letterSpacing', 'letter-spacing'],
    ['textTransform', 'text-transform'],
    ['fontStyle', 'font-style'],
    ['textDecoration', 'text-decoration'],
    ['wordSpacing', 'word-spacing'],
  ];
  for (const [id, t] of Object.entries(resolved.typography)) {
    for (const [key, prop] of typoKeys) {
      const v = t[key];
      if (!v) continue;
      lines.push(`--e-global-typography-${id}-${prop}: ${v};`);
    }
  }
  return lines.join('\n');
}

// ============================================================================
// Theme styles (from kit page settings)
// ============================================================================

function psColor(ps: Record<string, unknown>, key: string, globals: Record<string, string> | undefined): string | null {
  const g = ps.__globals__ as Record<string, unknown> | undefined;
  const raw = (g && typeof g[key] === 'string' ? g[key] : ps[key]) as SettingValue;
  return resolveColorValue(raw, globals);
}

function psSize(ps: Record<string, unknown>, key: string): string {
  const v = ps[key] as SettingValue;
  const s = unitize(v);
  return s;
}

/**
 * Emit theme styles from the kit's page settings. `selector` is the scope for
 * the kit (in a standalone preview we use `body`, matching Elementor's body
 * class scope).
 */
export function buildKitThemeCss(ps: Record<string, unknown>, globals: Record<string, string> | undefined, ss: Stylesheet, scope = 'body'): void {
  // Body text color + typography
  const bodyColor = psColor(ps, 'body_color', globals);
  if (bodyColor) ss.add(scope, `color: ${bodyColor};`);
  const bodyFamily = ps['body_typography_font_family'] as string | undefined;
  const bodyWeight = ps['body_typography_font_weight'] as string | undefined;
  if (bodyFamily || bodyWeight) {
    const decls: string[] = [];
    if (bodyFamily) decls.push(`font-family: ${bodyFamily}, Sans-serif;`);
    if (bodyWeight) decls.push(`font-weight: ${bodyWeight};`);
    ss.add(scope, decls.join(''));
  }
  const bodySize = psSize(ps, 'body_typography_font_size');
  if (bodySize) ss.add(scope, `font-size: ${bodySize};`);
  const bodyLineHeight = psSize(ps, 'body_typography_line_height');
  if (bodyLineHeight) ss.add(scope, `line-height: ${bodyLineHeight};`);

  // Paragraph spacing
  const paraSpacing = psSize(ps, 'paragraph_spacing');
  if (paraSpacing) ss.add(`${scope} p`, `margin-block-end: ${paraSpacing};`);

  // Links
  const linkColor = psColor(ps, 'link_normal_color', globals);
  if (linkColor) ss.add(`${scope} a`, `color: ${linkColor};`);
  const linkHoverColor = psColor(ps, 'link_hover_color', globals);
  if (linkHoverColor) ss.add(`${scope} a:hover`, `color: ${linkHoverColor};`);

  // Headings h1-h6
  for (const tag of ['h1', 'h2', 'h3', 'h4', 'h5', 'h6']) {
    const decls: string[] = [];
    const color = psColor(ps, `${tag}_color`, globals);
    if (color) decls.push(`color: ${color};`);
    const fam = ps[`${tag}_typography_font_family`] as string | undefined;
    const weight = ps[`${tag}_typography_font_weight`] as string | undefined;
    if (fam) decls.push(`font-family: ${fam}, Sans-serif;`);
    if (weight) decls.push(`font-weight: ${weight};`);
    const size = psSize(ps, `${tag}_typography_font_size`);
    if (size) decls.push(`font-size: ${size};`);
    const lh = psSize(ps, `${tag}_typography_line_height`);
    if (lh) decls.push(`line-height: ${lh};`);
    if (decls.length) ss.add(`${scope} ${tag}`, decls.join(''));
  }

  // Buttons (theme-style-buttons)
  const btnSelectors = [
    `${scope} .elementor-button`,
    `${scope} button`,
    `${scope} input[type="button"]`,
    `${scope} input[type="submit"]`,
  ].join(', ');
  const btnBg = psColor(ps, 'button_background_color', globals);
  const btnText = psColor(ps, 'button_text_color', globals);
  const btnBorderRadius = ps['button_border_radius'] as SettingValue;
  const btnPadding = ps['button_padding'] as SettingValue;
  if (btnBg || btnText) {
    const decls: string[] = [];
    if (btnBg) decls.push(`background-color: ${btnBg};`);
    if (btnText) decls.push(`color: ${btnText};`);
    if (btnText) decls.push(`fill: ${btnText};`);
    ss.add(btnSelectors, decls.join(''));
  }
  if (btnBorderRadius) ss.add(btnSelectors, `border-radius: ${dimensionsToCss(btnBorderRadius)};`);
  if (btnPadding) ss.add(btnSelectors, `padding: ${dimensionsToCss(btnPadding)};`);
  const btnFamily = ps['button_typography_font_family'] as string | undefined;
  const btnWeight = ps['button_typography_font_weight'] as string | undefined;
  const btnSize = psSize(ps, 'button_typography_font_size');
  if (btnFamily || btnWeight || btnSize) {
    const decls: string[] = [];
    if (btnFamily) decls.push(`font-family: ${btnFamily}, Sans-serif;`);
    if (btnWeight) decls.push(`font-weight: ${btnWeight};`);
    if (btnSize) decls.push(`font-size: ${btnSize};`);
    ss.add(btnSelectors, decls.join(''));
  }
  const btnHoverBg = psColor(ps, 'button_hover_background_color', globals);
  const btnHoverText = psColor(ps, 'button_hover_text_color', globals);
  const btnHoverSelectors = [
    `${scope} .elementor-button:hover`,
    `${scope} .elementor-button:focus`,
    `${scope} button:hover`,
    `${scope} button:focus`,
  ].join(', ');
  if (btnHoverBg || btnHoverText) {
    const decls: string[] = [];
    if (btnHoverBg) decls.push(`background-color: ${btnHoverBg};`);
    if (btnHoverText) decls.push(`color: ${btnHoverText};`);
    ss.add(btnHoverSelectors, decls.join(''));
  }

  // Form fields (theme-style-form-fields)
  const fieldSelectors = [
    `${scope} input:not([type="button"]):not([type="submit"])`,
    `${scope} textarea`,
    `${scope} .elementor-field-textual`,
  ].join(', ');
  const fieldBg = psColor(ps, 'form_field_background_color', globals);
  const fieldText = psColor(ps, 'form_field_text_color', globals);
  if (fieldBg || fieldText) {
    const decls: string[] = [];
    if (fieldBg) decls.push(`background-color: ${fieldBg};`);
    if (fieldText) decls.push(`color: ${fieldText};`);
    ss.add(fieldSelectors, decls.join(''));
  }
  const fieldBorderRadius = ps['form_field_border_radius'] as SettingValue;
  if (fieldBorderRadius) ss.add(fieldSelectors, `border-radius: ${dimensionsToCss(fieldBorderRadius)};`);

  // Body/site background
  const bodyBg = psColor(ps, 'body_background_color', globals);
  if (bodyBg) ss.add(scope, `background-color: ${bodyBg};`);
  const bodyBgImage = ps['body_background_image'] as { url?: string } | undefined;
  if (bodyBgImage?.url) ss.add(scope, `background-image: url(${bodyBgImage.url}); background-size: cover; background-position: center;`);
}
