/**
 * Elementor JSON -> HTML renderer.
 *
 * Unified renderer that produces Elementor-faithful HTML with proper
 * elementor-section, elementor-column, and elementor-widget DOM structure.
 * Supports 30+ widget types, Global Kit colors/typography, brand tokens,
 * column widths, section backgrounds/overlays, and shape dividers.
 */

import { renderDocument, kitSiteCss, type RenderDocumentOptions } from './engine/document';

export interface ElementorNode {
  id: string;
  elType: 'section' | 'column' | 'container' | 'widget';
  widgetType?: string;
  isInner?: boolean;
  settings?: Record<string, unknown>;
  elements?: ElementorNode[];
}

export interface BrandTokens {
  colors?: { primary?: string; secondary?: string; accent?: string };
  typography?: { headingFont?: string; bodyFont?: string };
}

/**
 * Elementor Global Kit styles extracted from template settings.
 * These match the structure stored in Elementor's global kit.
 */
export interface ElementorKitStyles {
  // System colors (default Elementor colors)
  systemColors: Array<{ _id: string; title: string; color: string }>;
  // Custom colors added by template author
  customColors: Array<{ _id: string; title: string; color: string }>;
  // System typography (default Elementor fonts)
  systemTypography: Array<{
    _id: string;
    title: string;
    typography_typography?: string;
    typography_font_family?: string;
    typography_font_size?: { size?: number; unit?: string };
    typography_font_weight?: string;
    typography_line_height?: { size?: number; unit?: string };
    typography_letter_spacing?: { size?: number; unit?: string };
    typography_text_transform?: string;
    typography_font_style?: string;
  }>;
  // Custom typography added by template author
  customTypography: Array<{
    _id: string;
    title: string;
    typography_typography?: string;
    typography_font_family?: string;
    typography_font_size?: { size?: number; unit?: string };
    typography_font_weight?: string;
    typography_line_height?: { size?: number; unit?: string };
    typography_letter_spacing?: { size?: number; unit?: string };
    typography_text_transform?: string;
    typography_font_style?: string;
  }>;
  // Default generic font family
  defaultGenericFonts?: string;
  // Resolved page/body background color from Theme Styles (dark themes)
  pageBackground?: string;
}

/**
 * Resolved global values for CSS generation
 */
export interface GlobalTypography {
  fontFamily?: string;
  fontSize?: string;
  fontWeight?: string;
  lineHeight?: string;
  letterSpacing?: string;
  textTransform?: string;
  fontStyle?: string;
}

export interface ResolvedStyles {
  colors: Record<string, string>;
  typography: Record<string, GlobalTypography>;
  defaultFonts: {
    heading: string;
    body: string;
  };
  pageBackground?: string;
}

// Elementor Default Global Kit Values (from Elementor source)
const ELEMENTOR_DEFAULT_COLORS = {
  primary: '#6EC1E4',
  secondary: '#54595F',
  text: '#7A7A7A',
  accent: '#61CE70',
};

/**
 * Extract global kit styles from Elementor template settings.
 * Templates may embed their own global styles in settings or page settings.
 */
export function extractKitStyles(
  elements: ElementorNode[],
  extraPageSettings?: Record<string, unknown>
): ElementorKitStyles {
  const kitStyles: ElementorKitStyles = {
    systemColors: [
      { _id: 'primary', title: 'Primary', color: ELEMENTOR_DEFAULT_COLORS.primary },
      { _id: 'secondary', title: 'Secondary', color: ELEMENTOR_DEFAULT_COLORS.secondary },
      { _id: 'text', title: 'Text', color: ELEMENTOR_DEFAULT_COLORS.text },
      { _id: 'accent', title: 'Accent', color: ELEMENTOR_DEFAULT_COLORS.accent },
    ],
    customColors: [],
    systemTypography: [
      { _id: 'primary', title: 'Primary', typography_font_family: 'Roboto', typography_font_weight: '600' },
      { _id: 'secondary', title: 'Secondary', typography_font_family: 'Roboto Slab', typography_font_weight: '400' },
      { _id: 'text', title: 'Text', typography_font_family: 'Roboto', typography_font_weight: '400' },
      { _id: 'accent', title: 'Accent', typography_font_family: 'Roboto', typography_font_weight: '500' },
    ],
    customTypography: [],
    defaultGenericFonts: 'Sans-serif',
  };

  // Helper: resolve a value that may be a globals/colors?id= ref against parsed colors
  function resolvePsColor(value: unknown): string | undefined {
    if (typeof value !== 'string') return undefined;
    const refMatch = value.match(/^globals\/colors\?id=(.+)$/);
    if (refMatch) {
      const id = refMatch[1];
      const found = [...kitStyles.systemColors, ...kitStyles.customColors].find(c => c._id === id);
      return found?.color;
    }
    return value;
  }

  // Helper: apply theme-style page_settings onto kitStyles
  function applyPageSettings(ps: Record<string, unknown>): void {
    const sysColors = Array.isArray(ps.system_colors) ? ps.system_colors as unknown as Array<{ _id?: string; title?: string; color?: string }> : null;
    const sysTypo = Array.isArray(ps.system_typography) ? ps.system_typography as unknown as Array<Record<string, unknown>> : null;
    const hasStructuredColors = sysColors !== null;
    const hasStructuredTypography = sysTypo !== null;
    // System colors array (Digicy format)
    if (sysColors) {
      sysColors.forEach(color => {
        if (color._id && color.color) {
          const existing = kitStyles.systemColors.find(sc => sc._id === color._id);
          if (existing) existing.color = resolvePsColor(color.color) || color.color;
        }
      });
    }
    // Custom colors array
    if (Array.isArray(ps.custom_colors)) {
      kitStyles.customColors = ps.custom_colors as ElementorKitStyles['customColors'];
    }
    // System typography array
    if (sysTypo) {
      sysTypo.forEach(typo => {
        const id = typo._id as string;
        if (id) {
          const existing = kitStyles.systemTypography.find(st => st._id === id);
          // Copy every typography_* setting (size, line height, spacing, transform…),
          // not just family/weight — otherwise kit headings lose their sizes.
          const copy: Record<string, unknown> = {};
          for (const [k, v] of Object.entries(typo)) {
            if (k.startsWith('typography_') && v !== '' && v !== null && v !== undefined) copy[k] = v;
          }
          if (existing) Object.assign(existing, copy);
          else kitStyles.systemTypography.push({ _id: id, title: (typo.title as string) || id, ...copy } as ElementorKitStyles['systemTypography'][number]);
        }
      });
    }
    // Custom typography array
    if (Array.isArray(ps.custom_typography)) {
      kitStyles.customTypography = ps.custom_typography as ElementorKitStyles['customTypography'];
    }

    // --- Theme Styles individual fields (Saras format) ---
    // Only apply this fallback when the kit does NOT provide the structured
    // system_colors/system_typography arrays. When those arrays exist they are
    // authoritative; mapping h1/h2/body colors onto the palette entries here
    // would clobber the real palette colors (e.g. h2_color pointing at the
    // kit's white "primary" must not redefine the near-black "secondary").
    // Map: h1 → primary, h2 → secondary, body → text, link → accent
    const headingColorMap: Record<string, string> = {
      h1_color: 'primary', h2_color: 'secondary', h3_color: 'primary',
      h4_color: 'secondary', h5_color: 'primary', h6_color: 'secondary',
      body_color: 'text',
      link_normal_color: 'accent',
    };
    const psGlobals = ps.__globals__ as Record<string, unknown> | undefined;
    if (!hasStructuredColors) {
      for (const [key, sysId] of Object.entries(headingColorMap)) {
        // __globals__ map takes priority over the direct (cached) value
        const rawVal = (psGlobals && psGlobals[key] as string) || (ps[key] as string | undefined);
        const val = resolvePsColor(rawVal);
        if (val) {
          const existing = kitStyles.systemColors.find(sc => sc._id === sysId);
          if (existing) existing.color = val;
        }
      }
    }

    // Individual font-family mappings
    const headingFontMap: Record<string, string> = {
      h1_typography_font_family: 'primary', body_typography_font_family: 'text',
      h2_typography_font_family: 'secondary', link_normal_typography_font_family: 'accent',
    };
    if (!hasStructuredTypography) {
      for (const [key, sysId] of Object.entries(headingFontMap)) {
        const val = ps[key] as string | undefined;
        if (val) {
          const existing = kitStyles.systemTypography.find(st => st._id === sysId);
          if (existing) existing.typography_font_family = val;
        }
      }
    }

    // Button theme styles
    const btnKey = (k: string) => (psGlobals && psGlobals[k] as string) || (ps[k] as string);
    const btnBg = resolvePsColor(btnKey('button_background_color'));
    const btnColor = resolvePsColor(btnKey('button_text_color'));
    const btnHoverBg = resolvePsColor(btnKey('button_hover_background_color'));
    const btnHoverColor = resolvePsColor(btnKey('button_hover_text_color'));
    if (btnBg) kitStyles.customColors.push({ _id: 'button-bg', title: 'Button Background', color: btnBg });
    if (btnColor) kitStyles.customColors.push({ _id: 'button-text', title: 'Button Text', color: btnColor });
    if (btnHoverBg) kitStyles.customColors.push({ _id: 'button-hover-bg', title: 'Button Hover Background', color: btnHoverBg });
    if (btnHoverColor) kitStyles.customColors.push({ _id: 'button-hover-text', title: 'Button Hover Text', color: btnHoverColor });

    // Page/body background (dark themes) so the preview backdrop matches the
    // real site instead of forcing a white page behind dark sections.
    const bodyBg = resolvePsColor((psGlobals && psGlobals['body_background_color'] as string) || (ps['body_background_color'] as string));
    if (bodyBg) kitStyles.pageBackground = bodyBg;
  }

  // Apply extra page settings first (from global-kit-styles.json)
  if (extraPageSettings) applyPageSettings(extraPageSettings);

  // Then search tree
  function searchForSettings(node: ElementorNode) {
    const settings = node.settings || {};
    if (settings.page_settings) {
      applyPageSettings(settings.page_settings as Record<string, unknown>);
    }
    if (node.elements) node.elements.forEach(searchForSettings);
  }
  elements.forEach(searchForSettings);
  return kitStyles;
}

/**
 * Parse a global color reference like "globals/colors?id=primary" and return the actual color.
 */
export function resolveGlobalColor(ref: unknown, kitStyles: ResolvedStyles): string | null {
  if (typeof ref !== 'string') return null;
  
  // Match "globals/colors?id=xxx" pattern
  const match = ref.match(/^globals\/colors\?id=(.+)$/);
  if (match) {
    const colorId = match[1];
    return kitStyles.colors[colorId] || null;
  }
  
  // If it's already a hex color, return as-is
  if (ref.startsWith('#') || ref.startsWith('rgb')) {
    return ref;
  }
  
  return null;
}

/**
 * Parse a global typography reference like "globals/typography?id=primary" and return font info.
 */
export function resolveGlobalTypography(ref: unknown, kitStyles: ResolvedStyles): GlobalTypography | null {
  if (typeof ref !== 'string') return null;
  
  // Match "globals/typography?id=xxx" pattern
  const match = ref.match(/^globals\/typography\?id=(.+)$/);
  if (match) {
    const typoId = match[1];
    return kitStyles.typography[typoId] || null;
  }
  
  return null;
}

/**
 * Resolve kit styles to a simple lookup map for fast access.
 */
export function resolveKitStyles(kitStyles: ElementorKitStyles): ResolvedStyles {
  const colors: Record<string, string> = {};
  const typography: Record<string, GlobalTypography> = {};

  const dim = (v: unknown): string | undefined => {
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
  };

  const toTypo = (t: ElementorKitStyles['systemTypography'][number]): GlobalTypography => ({
    fontFamily: t.typography_font_family,
    fontSize: dim(t.typography_font_size),
    fontWeight: (t.typography_font_weight as string) || '400',
    lineHeight: dim(t.typography_line_height),
    letterSpacing: dim(t.typography_letter_spacing),
    textTransform: t.typography_text_transform,
    fontStyle: t.typography_font_style,
  });

  // Add system colors
  kitStyles.systemColors.forEach(c => {
    colors[c._id] = c.color;
  });
  
  // Add custom colors (override system colors with same ID)
  kitStyles.customColors.forEach(c => {
    colors[c._id] = c.color;
  });
  
  // Add system typography
  kitStyles.systemTypography.forEach(t => {
    typography[t._id] = toTypo(t);
  });
  
  // Add custom typography
  kitStyles.customTypography.forEach(t => {
    typography[t._id] = toTypo(t);
  });
  
  // Default fonts
  const defaultHeading = typography.primary?.fontFamily || 'Roboto';
  const defaultBody = typography.text?.fontFamily || 'Roboto';
  
  return {
    colors,
    typography,
    defaultFonts: {
      heading: defaultHeading,
      body: defaultBody,
    },
    pageBackground: kitStyles.pageBackground,
  };
}
/**
 * Render Elementor JSON elements to a complete standalone HTML preview.
 * Delegates to the engine document assembly (src/lib/preview/engine/document.ts),
 * supplying this module's kit extractor so the engine never depends back on
 * render.ts (no circular imports).
 */
export function renderElementorToHtml(
  elements: ElementorNode[],
  options?: {
    title?: string;
    brandTokens?: BrandTokens;
    globalKitPageSettings?: Record<string, unknown>;
    resolveTemplate?: (templateId: string) => ElementorNode[] | null;
    menu?: { label: string; href: string; active?: boolean }[];
    fonts?: RenderDocumentOptions['fonts'];
  }
): string {
  return renderDocument(elements, {
    fonts: options?.fonts,
    title: options?.title,
    brandTokens: options?.brandTokens,
    globalKitPageSettings: options?.globalKitPageSettings,
    extractKit: extractKitStyles,
    resolveTemplate: options?.resolveTemplate,
    menu: options?.menu,
  });
}

/** Kit-wide styles (colours, fonts, theme styles) to send along when publishing to WordPress. */
export function kitStylesForPublish(globalKitPageSettings: Record<string, unknown> | undefined, uploadedFamilies: string[] = []): { css: string; fontsUrl: string } {
  return kitSiteCss(globalKitPageSettings, extractKitStyles, 'body.siteforge-page', uploadedFamilies);
}
