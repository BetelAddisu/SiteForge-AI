/**
 * Kit global styles ↔ the user's brand, and "baking" a section's kit
 * references into plain values so it can move to a page built on another kit.
 */
import type { EditorNode } from '../editor/tree';
import { extractKitStyles, resolveKitStyles, type ResolvedStyles, type ElementorNode } from '../preview/render';

export interface BrandInput {
  primary?: string;
  secondary?: string;
  accent?: string;
  text?: string;
  headingFont?: string;
  bodyFont?: string;
}

type Entry = { _id?: string; title?: string; color?: string; typography_font_family?: string; [k: string]: unknown };

const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
/** Plain font family names only (letters, digits, spaces, hyphens). */
export const FONT_NAME = /^[\p{L}\p{N} \-]{1,60}$/u;
export const safeFont = (f?: string) => (f && FONT_NAME.test(f.trim()) ? f.trim() : undefined);

/** Copy of the kit settings with the user's colours/fonts mapped onto the kit's global slots. */
export function applyBrandToKitSettings(kit: Record<string, unknown> | null | undefined, brand: BrandInput | null | undefined): Record<string, unknown> {
  const settings: Record<string, unknown> = JSON.parse(JSON.stringify(kit ?? {}));
  if (!brand) return settings;
  brand = { ...brand, headingFont: safeFont(brand.headingFont), bodyFont: safeFont(brand.bodyFont) };
  const colorMap: Record<string, string | undefined> = { primary: brand.primary, secondary: brand.secondary, accent: brand.accent, text: brand.text };
  const sys = Array.isArray(settings.system_colors) ? (settings.system_colors as Entry[]) : [];
  for (const [id, value] of Object.entries(colorMap)) {
    if (!value || !HEX.test(value)) continue;
    const existing = sys.find((e) => e._id === id);
    if (existing) existing.color = value;
    else sys.push({ _id: id, title: id[0].toUpperCase() + id.slice(1), color: value });
  }
  settings.system_colors = sys;
  // Theme-style kits (no palette) colour links/buttons directly.
  if (brand.primary && HEX.test(brand.primary)) {
    if (typeof settings.link_normal_color === 'string') settings.link_normal_color = brand.primary;
    if (typeof settings.button_background_color === 'string') settings.button_background_color = brand.primary;
  }

  const typo = Array.isArray(settings.system_typography) ? (settings.system_typography as Entry[]) : [];
  const fontMap: Record<string, string | undefined> = { primary: brand.headingFont, secondary: brand.headingFont, text: brand.bodyFont, accent: brand.bodyFont };
  for (const [id, family] of Object.entries(fontMap)) {
    if (!family) continue;
    const existing = typo.find((e) => e._id === id);
    if (existing) {
      existing.typography_typography = 'custom';
      existing.typography_font_family = family;
    } else typo.push({ _id: id, title: id, typography_typography: 'custom', typography_font_family: family });
  }
  settings.system_typography = typo;
  if (brand.bodyFont && typeof settings.body_typography_font_family === 'string') settings.body_typography_font_family = brand.bodyFont;
  if (brand.headingFont) for (const h of ['h1', 'h2', 'h3']) if (typeof settings[`${h}_typography_font_family`] === 'string') settings[`${h}_typography_font_family`] = brand.headingFont;
  return settings;
}

export function resolvedKit(kitSettings: Record<string, unknown> | null | undefined): ResolvedStyles {
  return resolveKitStyles(extractKitStyles([] as ElementorNode[], kitSettings ?? undefined));
}

const TYPO_PROPS: Array<[string, keyof ResolvedStyles['typography'][string]]> = [
  ['font_family', 'fontFamily'], ['font_weight', 'fontWeight'], ['font_size', 'fontSize'], ['line_height', 'lineHeight'],
  ['letter_spacing', 'letterSpacing'], ['text_transform', 'textTransform'], ['font_style', 'fontStyle'],
];

function cssSize(v: string | undefined): { unit: string; size: number; sizes: [] } | undefined {
  if (!v) return undefined;
  const m = String(v).match(/^(-?[\d.]+)(px|em|rem|%|vw|vh)?$/);
  return m ? { unit: m[2] || 'px', size: Number(m[1]), sizes: [] } : undefined;
}

/**
 * Replace every `__globals__` reference in a section with the concrete value
 * from its own kit, so it looks the same when inserted into a page that uses
 * a different kit. Returns a new tree.
 */
export function bakeGlobals(node: EditorNode, kitSettings: Record<string, unknown> | null | undefined): EditorNode {
  const kit = resolvedKit(kitSettings);
  const visit = (n: EditorNode): EditorNode => {
    let settings = n.settings;
    const globals = settings?.__globals__ as Record<string, unknown> | undefined;
    if (settings && globals && typeof globals === 'object') {
      settings = { ...settings };
      const remaining: Record<string, unknown> = {};
      for (const [key, ref] of Object.entries(globals)) {
        if (typeof ref !== 'string' || !ref) continue;
        const color = ref.match(/^globals\/colors\?id=(.+)$/);
        const typoRef = ref.match(/^globals\/typography\?id=(.+)$/);
        if (color) {
          const value = kit.colors[color[1]];
          if (value) settings[key] = value;
          else remaining[key] = ref;
        } else if (typoRef) {
          const t = kit.typography[typoRef[1]];
          if (t) {
            // key is like "typography_typography" or "title_typography_typography"
            const prefix = key.replace(/typography$/, '');
            settings[key] = 'custom';
            for (const [suffix, prop] of TYPO_PROPS) {
              const v = t[prop];
              if (v === undefined || v === '') continue;
              settings[`${prefix}${suffix}`] = ['font_size', 'line_height', 'letter_spacing'].includes(suffix) ? cssSize(String(v)) ?? v : v;
            }
          } else remaining[key] = ref;
        } else remaining[key] = ref;
      }
      if (Object.keys(remaining).length) settings.__globals__ = remaining;
      else delete settings.__globals__;
    }
    const elements = n.elements?.map(visit);
    return { ...n, ...(settings ? { settings } : {}), ...(elements ? { elements } : {}) };
  };
  return visit(node);
}
