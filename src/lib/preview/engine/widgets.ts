/**
 * Widget content renderers + per-widget CSS generation.
 *
 * Each renderer reproduces the markup Elementor's widget `render()` methods
 * produce, using the same class names and container structure. Per-widget CSS
 * is emitted via `applyWidgetCss`, which feeds control->selector templates into
 * the shared Stylesheet so settings become stylesheet rules (not inline styles),
 * mirroring Elementor's `print_widget_css()`.
 */

import { parseShortcode, renderFormPreview } from '../../forms/siteforge-form';
import type { ElementorNode } from './elements';
import type { RenderContext } from './elements';
import type { ResolvedStyles, GlobalTypography, KitContext } from './kit';
import { Stylesheet } from './stylesheet';
import { translateAddon, genericAddon } from './addon-map';
import { applyCssControls, type CssControl } from './controls';
import { collectResponsiveCss, type ResponsiveNode } from '../responsive';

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

/** Build a widget-facing ResolvedStyles view from the engine KitContext. */
export function resolvedStylesFromKit(kit: KitContext): ResolvedStyles {
  return {
    colors: kit.colors,
    typography: kit.typography,
    defaultFonts: {
      heading: kit.typography.primary?.fontFamily || 'Roboto',
      body: kit.typography.text?.fontFamily || 'Roboto',
    },
    pageBackground: kit.pageBackground,
  };
}
function esc(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * Upgrade `http://` asset URLs to `https://` in the final HTML. Template kits
 * hotlink their media from `http://` CDN hosts; when the preview iframe is
 * served over https the browser blocks those as mixed content and every image
 * silently fails. Most hosts (kit.nirmanavisual.com, kitpro.site, ...) serve
 * the same bytes over https, so rewriting them keeps images loading.
 */
function upgradeAssetUrls(html: string): string {
  return html
    .replace(/(src|href|poster|data-path|data-src)="http:\/\//g, '$1="https://')
    .replace(/url\(('|")?http:\/\//g, 'url($1https://')
    .replace(/srcset="[^"]*\bhttp:\/\//g, (m) => m.replace(/http:\/\//g, 'https://'));
}

/**
 * SVG placeholder used when an external image hotlink fails to load.
 * Keeps layout intact so dead template images degrade gracefully.
 */
const IMG_FALLBACK = 'data:image/svg+xml;utf8,' + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><rect width="100%" height="100%" fill="#e5e7eb"/><text x="50%" y="50%" font-family="Arial" font-size="24" fill="#9ca3af" text-anchor="middle">Image unavailable</text></svg>'
);

function imgFallbackAttr(): string {
  return ` onerror="this.onerror=null;this.src='${IMG_FALLBACK}';"`;
}

/**
 * Resolve a color value - handles both direct hex colors and global color references.
 */
function resolveColor(value: unknown, resolvedStyles: ResolvedStyles, fallback: string): string {
  if (typeof value === 'string' && value.startsWith('globals/colors')) {
    const resolved = resolveGlobalColor(value, resolvedStyles);
    return resolved || fallback;
  }
  return (value as string) || fallback;
}

/**
 * Resolve a setting that may be overridden by a global reference in __globals__.
 * Elementor stores global refs in settings.__globals__ as a map of
 * { settingKey: 'globals/colors?id=primary' | 'globals/typography?id=primary' }.
 * When present, the plain setting value is usually empty â€” so we must check
 * the __globals__ map first and resolve the ref to its actual color/font.
 */
function resolveSetting(
  settings: Record<string, unknown>,
  key: string,
  resolvedStyles: ResolvedStyles
): string {
  const globals = settings.__globals__ as Record<string, string> | undefined;
  const globalRef = globals?.[key];
  if (typeof globalRef === 'string') {
    if (globalRef.startsWith('globals/colors')) {
      return resolveGlobalColor(globalRef, resolvedStyles) || '';
    }
    if (globalRef.startsWith('globals/typography')) {
      const typo = resolveGlobalTypography(globalRef, resolvedStyles);
      return typo?.fontFamily || '';
    }
    return '';
  }
  // Some templates store the global ref directly in the setting value
  // (e.g. "title_color": "globals/colors?id=primary") rather than in __globals__.
  const direct = settings[key] as string | undefined;
  if (typeof direct === 'string' && direct.startsWith('globals/colors')) {
    return resolveGlobalColor(direct, resolvedStyles) || '';
  }
  if (typeof direct === 'string' && direct.startsWith('globals/typography')) {
    const typo = resolveGlobalTypography(direct, resolvedStyles);
    return typo?.fontFamily || '';
  }
  return direct || '';
}

/**
 * Parse a CSS color into RGB (plus alpha when known). Returns null for
 * unparseable values (named colors, var() references, etc.) so callers can
 * skip them. Handles 3/6/8-digit hex and rgba(). Elementor kit colors are
 * frequently 8-digit hex like "#FFFFFF14" (near-transparent white).
 */
function parseColor(color: string): { r: number; g: number; b: number; a?: number } | null {
  const c = (color || '').trim();
  let m = c.match(/^#([0-9a-f]{3})$/i);
  if (m) {
    return {
      r: parseInt(m[1][0] + m[1][0], 16),
      g: parseInt(m[1][1] + m[1][1], 16),
      b: parseInt(m[1][2] + m[1][2], 16),
    };
  }
  m = c.match(/^#([0-9a-f]{6})$/i);
  if (m) {
    return {
      r: parseInt(m[1].slice(0, 2), 16),
      g: parseInt(m[1].slice(2, 4), 16),
      b: parseInt(m[1].slice(4, 6), 16),
    };
  }
  m = c.match(/^#([0-9a-f]{8})$/i);
  if (m) {
    return {
      r: parseInt(m[1].slice(0, 2), 16),
      g: parseInt(m[1].slice(2, 4), 16),
      b: parseInt(m[1].slice(4, 6), 16),
      a: parseInt(m[1].slice(6, 8), 16) / 255,
    };
  }
  m = c.match(/rgba?\((\d+)[,\s]+(\d+)[,\s]+(\d+)(?:[,\s]+([\d.]+))?\)/);
  if (m) {
    return {
      r: +m[1],
      g: +m[2],
      b: +m[3],
      a: m[4] !== undefined ? +m[4] : undefined,
    };
  }
  return null;
}

/**
 * Determine whether a CSS color is visually dark (low luminance).
 * Unparseable colors are treated as light so we never assume white text
 * on an unknown (possibly light) background. Near-transparent colors defer
 * to whatever is behind them, so they are never treated as solid dark/light.
 */
function isDarkColor(color: string): boolean {
  const rgb = parseColor(color);
  if (!rgb) return false;
  if (rgb.a !== undefined && rgb.a < 0.5) return false;
  const lum = (0.299 * rgb.r + 0.587 * rgb.g + 0.114 * rgb.b) / 255;
  return lum < 0.5;
}

/**
 * Pick a readable text color for the given background: white for dark
 * backgrounds, dark gray for light backgrounds. Returns '' when the
 * background is unknown (e.g. a plain image with no color) or too
 * transparent to judge, so the browser's natural inheritance is preserved.
 */
function contrastTextColor(bgColor: string): string {
  if (!bgColor) return '';
  const parsed = parseColor(bgColor);
  // A mostly-transparent color paints very little of the actual backdrop;
  // let the parent's text color inherit instead of guessing.
  if (parsed && parsed.a !== undefined && parsed.a < 0.5) return '';
  return isDarkColor(bgColor) ? '#ffffff' : '#333333';
}

/**
 * Compute the effective background color of an element, considering a solid
 * background, a gradient (uses the darker end for contrast), and any
 * background overlay that sits on top of them. Returns '' when no usable
 * color exists.
 */
function getEffectiveBackgroundColor(settings: Record<string, unknown>, resolvedStyles?: ResolvedStyles): string {
  const bg = (settings.background_background as string) || (settings._background_background as string) || '';
  if (!bg || bg === 'none' || bg === '' || bg === 'video') return '';
  const c1 = resolvedStyles
    ? resolveSetting(settings, 'background_color', resolvedStyles) || resolveSetting(settings, '_background_color', resolvedStyles)
    : (settings.background_color as string) || (settings._background_color as string) || '';
  const c2 = resolvedStyles
    ? resolveSetting(settings, 'background_gradient_second_color', resolvedStyles) || resolveSetting(settings, '_background_gradient_second_color', resolvedStyles)
    : (settings.background_gradient_second_color as string) || (settings._background_gradient_second_color as string) || '';
  let color = c1;
  if (bg === 'gradient' && c2) {
    // Text must stay readable across the whole gradient; assume the darker end.
    color = isDarkColor(c2) && !isDarkColor(c1) ? c2 : c1;
  }
  const overlayType = settings.background_overlay_background as string;
  if (overlayType === 'classic' || overlayType === 'gradient') {
    const overlayColor = resolvedStyles
      ? resolveSetting(settings, 'background_overlay_color', resolvedStyles)
      : (settings.background_overlay_color as string) || '';
    if (overlayColor) color = overlayColor;
  }
  return color;
}

// ============================================================
// Elementor Dimension Helpers
// ============================================================

/**
 * Attach a unit to a dimension value. Elementor stores values as bare numbers
 * OR strings (e.g. "200") with the unit in a sibling `unit` field, so we must
 * append it ourselves â€” a unitless padding/margin is invalid CSS and silently
 * drops the whole declaration. If the value already carries a unit, keep it.
 */
function unitize(raw: unknown, unit?: unknown): string {
  if (raw == null) return '';
  const s = String(raw).trim();
  if (s === '') return '';
  if (/[a-z%]$/i.test(s)) return s;
  const u = unit && String(unit) !== '' ? String(unit) : 'px';
  return `${s}${u}`;
}

function dimVal(v: unknown, fallback = ''): string {
  if (v == null || v === '') return fallback;
  if (typeof v === 'number') return `${v}px`;
  if (typeof v === 'object') {
    const o = v as Record<string, unknown>;
    if (o.size != null && o.size !== '') return unitize(o.size, o.unit);
  }
  const s = String(v).trim();
  return s === '' ? fallback : s;
}

function dimStr(v: unknown, fallback = ''): string {
  if (v == null || v === '') return fallback;
  if (typeof v === 'number') return `${v}px`;
  if (typeof v === 'object') {
    const o = v as Record<string, unknown>;
    if (o.top != null && o.top !== '') {
      const u = o.unit || 'px';
      const t = unitize(o.top, u);
      const r = unitize(o.right ?? o.top, u);
      const b = unitize(o.bottom ?? o.top, u);
      const l = unitize(o.left ?? o.right ?? o.top, u);
      return `${t} ${r} ${b} ${l}`;
    }
    if (o.size != null && o.size !== '') return unitize(o.size, o.unit);
  }
  const s = String(v).trim();
  return s === '' ? fallback : s;
}

function buildContainerStyle(settings: Record<string, unknown>, resolvedStyles?: ResolvedStyles): string {
  const parts: string[] = [];

  // Elementor stores advanced widget styling under "_"-prefixed keys
  // (_padding, _background_*, _border_*, ...). Fall back to those so boxes,
  // cards and widgets keep their padding/background/border in the preview.
  const bg = (settings.background_background as string) || (settings._background_background as string) || '';
  const bgColor = resolvedStyles
    ? resolveSetting(settings, 'background_color', resolvedStyles) || resolveSetting(settings, '_background_color', resolvedStyles)
    : (settings.background_color as string) || (settings._background_color as string) || '';
  const bgColor2 = resolvedStyles
    ? resolveSetting(settings, 'background_gradient_second_color', resolvedStyles) || resolveSetting(settings, '_background_gradient_second_color', resolvedStyles)
    : (settings.background_gradient_second_color as string) || (settings._background_gradient_second_color as string) || '';
  if (bg === 'gradient') {
    const type = (settings.background_gradient_type as string) || 'linear';
    const angle = ((settings.background_gradient_angle as { size?: number })?.size) ?? 180;
    const pos = (settings.background_gradient_position as string) || 'center center';
    if (bgColor && bgColor2) {
      const grad = type === 'radial' ? `radial-gradient(at ${pos}, ${bgColor}, ${bgColor2})` : `linear-gradient(${angle}deg, ${bgColor}, ${bgColor2})`;
      parts.push(`background:${grad}`);
    } else if (bgColor) {
      parts.push(`background:${bgColor}`);
    }
  } else if (bg === 'classic' && bgColor) {
    parts.push(`background:${bgColor}`);
  }

  // Readable text color on this element: only emit when there is an actual
  // background, so descendants that don't set their own color inherit it.
  const effBg = getEffectiveBackgroundColor(settings, resolvedStyles);
  // An explicitly chosen "Text Color" (Section/Container typography tab) is
  // authoritative â€” templates use it to force light text over dark images
  // where the background darkness cannot be computed from the color alone.
  const explicitText = resolvedStyles
    ? resolveSetting(settings, 'text_color', resolvedStyles) || resolveSetting(settings, '_text_color', resolvedStyles)
    : (settings.text_color as string) || (settings._text_color as string) || '';
  const textColor = explicitText || contrastTextColor(effBg);
  if (textColor) parts.push(`color:${textColor}`);

  // Padding
  const pad = dimStr(settings.padding) || dimStr(settings._padding);
  if (pad) parts.push(`padding:${pad}`);

  // Margin
  const marg = dimStr(settings.margin) || dimStr(settings._margin);
  if (marg) parts.push(`margin:${marg}`);

  // Border
  const bs = (settings.border_border as string) || (settings._border_border as string) || '';
  if (bs && bs !== 'none') {
    const bw = dimStr(settings.border_width) || dimStr(settings._border_width) || '1px';
    const bc = resolvedStyles
      ? resolveSetting(settings, 'border_color', resolvedStyles) || resolveSetting(settings, '_border_color', resolvedStyles)
      : (settings.border_color as string) || (settings._border_color as string) || '';
    parts.push(`border:${bw} ${bs} ${bc || '#e5e7eb'}`);
  }
  const br = dimStr(settings.border_radius) || dimStr(settings._border_radius);
  if (br) parts.push(`border-radius:${br}`);

  // Box shadow
  if (settings.box_shadow_box_shadow === 'yes') {
    const h = dimVal(settings.box_shadow_horizontal) || '0';
    const v = dimVal(settings.box_shadow_vertical) || '2px';
    const bl = dimVal(settings.box_shadow_blur) || '4px';
    const sp = dimVal(settings.box_shadow_spread) || '0';
    const cl = (settings.box_shadow_color as string) || 'rgba(0,0,0,0.1)';
    parts.push(`box-shadow:${h} ${v} ${bl} ${sp} ${cl}`);
  }

  // Opacity
  const opacity = settings.hover_opacity as { size?: number } | number | undefined;
  const opVal = typeof opacity === 'object' ? opacity?.size : (opacity as number | undefined);
  if (opVal != null) parts.push(`opacity:${opVal}`);

  return parts.join(';');
}

function buildTypoStyle(settings: Record<string, unknown>, resolvedStyles?: ResolvedStyles): string {
  // Start from the global typography the element references (if any), then let
  // per-field local settings override it. Elementor stores the group ref under
  // "__globals__[typography_typography]" like "globals/typography?id=primary".
  const out: Record<string, string> = {};
  const set = (k: string, v: unknown): void => {
    if (v !== undefined && v !== null && v !== '') out[k] = String(v);
  };
  if (resolvedStyles) {
    const globals = settings.__globals__ as Record<string, string> | undefined;
    const ref = globals?.['typography_typography'];
    if (typeof ref === 'string' && ref.startsWith('globals/typography')) {
      const typo = resolveGlobalTypography(ref, resolvedStyles);
      if (typo) {
        set('font-family', typo.fontFamily);
        set('font-size', typo.fontSize);
        set('font-weight', typo.fontWeight);
        set('line-height', typo.lineHeight);
        set('letter-spacing', typo.letterSpacing);
        if (typo.textTransform && typo.textTransform !== 'none') set('text-transform', typo.textTransform);
        set('font-style', typo.fontStyle);
      }
    }
  }
  set('font-family', settings.typography_font_family);
  set('font-size', dimVal(settings.typography_font_size));
  set('font-weight', settings.typography_font_weight);
  set('line-height', dimVal(settings.typography_line_height));
  set('letter-spacing', dimVal(settings.typography_letter_spacing));
  const tt = settings.typography_text_transform as string;
  if (tt && tt !== 'none') set('text-transform', tt);
  set('font-style', settings.typography_font_style);
  return Object.entries(out).map(([k, v]) => `${k}:${v}`).join(';');
}

// Like buildTypoStyle but for prefixed typography keys (e.g. the Slides
// widget's heading_typography_* / description_typography_* controls).
function buildPrefixedTypoStyle(settings: Record<string, unknown>, prefix: string, resolvedStyles?: ResolvedStyles): string {
  const out: Record<string, string> = {};
  const set = (k: string, v: unknown): void => {
    if (v !== undefined && v !== null && v !== '') out[k] = String(v);
  };
  if (resolvedStyles) {
    const globals = settings.__globals__ as Record<string, string> | undefined;
    const ref = globals?.[`${prefix}_typography`];
    if (typeof ref === 'string' && ref.startsWith('globals/typography')) {
      const typo = resolveGlobalTypography(ref, resolvedStyles);
      if (typo) {
        set('font-family', typo.fontFamily);
        set('font-size', typo.fontSize);
        set('font-weight', typo.fontWeight);
        set('line-height', typo.lineHeight);
        set('letter-spacing', typo.letterSpacing);
        if (typo.textTransform && typo.textTransform !== 'none') set('text-transform', typo.textTransform);
        set('font-style', typo.fontStyle);
      }
    }
  }
  const pick = (key: string) => settings[`${prefix}_${key}`];
  set('font-family', pick('font_family'));
  set('font-size', dimVal(pick('font_size')));
  set('font-weight', pick('font_weight'));
  set('line-height', dimVal(pick('line_height')));
  set('letter-spacing', dimVal(pick('letter_spacing')));
  const tt = pick('text_transform') as string;
  if (tt && tt !== 'none') set('text-transform', tt);
  set('font-style', pick('font_style'));
  return Object.entries(out).map(([k, v]) => `${k}:${v}`).join(';');
}

/** Elementor's `hide_on` array -> `elementor-hidden-{device}` classes. */
function responsiveHideClasses(settings: Record<string, unknown>): string[] {
  const hideOn = settings.hide_on as string[] | undefined;
  if (!Array.isArray(hideOn)) return [];
  return hideOn
    .filter(h => h === 'mobile' || h === 'tablet' || h === 'desktop' || h === 'widescreen')
    .map(h => `elementor-hidden-${h}`);
}

function buildHoverContainerStyle(settings: Record<string, unknown>): string {
  const parts: string[] = [];
  if (settings.background_hover_color) parts.push(`background:${settings.background_hover_color}`);
  if (settings.hover_color) parts.push(`color:${settings.hover_color}`);
  if (settings.border_hover_color) parts.push(`border-color:${settings.border_hover_color}`);
  if (settings.box_shadow_box_shadow_hover === 'yes') {
    const h = dimVal(settings.box_shadow_horizontal_hover) || '0';
    const v = dimVal(settings.box_shadow_vertical_hover) || '2px';
    const bl = dimVal(settings.box_shadow_blur_hover) || '4px';
    const sp = dimVal(settings.box_shadow_spread_hover) || '0';
    const cl = (settings.box_shadow_color_hover as string) || 'rgba(0,0,0,0.1)';
    parts.push(`box-shadow:${h} ${v} ${bl} ${sp} ${cl}`);
  }
  return parts.join(';');
}


/** Menu items: the project's real pages when known (multi-page sites), else the kit's placeholder labels. */
type NavItem = { label: string; href: string; active?: boolean };
function navItems(settings: Record<string, unknown>, fallback: string[]): NavItem[] {
  const menu = settings.__sfMenu as NavItem[] | undefined;
  return Array.isArray(menu) && menu.length ? menu : fallback.map((label) => ({ label, href: '#' }));
}

export function renderWidgetContent(node: ElementorNode, ctx: RenderContext): string {
  const settings: Record<string, unknown> = ctx.menu ? { ...(node.settings || {}), __sfMenu: ctx.menu } : node.settings || {};
  const resolvedStyles = resolvedStylesFromKit(ctx.kit);
  switch (node.widgetType) {
    case 'heading': return renderHeading(settings, resolvedStyles);
    case 'text-editor': return renderTextEditor(settings, resolvedStyles);
    case 'image': return renderImage(settings);
    case 'button': return renderButton(settings, resolvedStyles);
    case 'icon': return renderIcon(settings);
    case 'spacer': return renderSpacer(settings);
    case 'counter': return renderCounter(settings, resolvedStyles);
    case 'image-box': return renderImageBox(settings, resolvedStyles);
    case 'icon-box': return renderIconBox(settings, resolvedStyles);
    case 'icon-list': return renderIconList(settings);
    case 'divider': return renderDivider(settings);
    case 'video': return renderVideo(settings);
    case 'elementskit-video': return renderElementsKitVideo(settings);
    case 'image-carousel': return renderImageCarousel(settings);
    case 'social-icons': return renderSocialIcons(settings);
    case 'progress': return renderProgress(settings, resolvedStyles);
    case 'accordion':
    case 'elementskit-accordion': return renderAccordion(settings);
    case 'elementskit-countdown-timer': return renderCountdownTimer(settings);
    case 'posts':
    case 'elementskit-blog-posts': return renderPosts(settings);
    case 'call-to-action': return renderCallToAction(settings, resolvedStyles);
    case 'blockquote': return renderBlockquote(settings);
    case 'google_maps': return renderGoogleMaps(settings);
    case 'form': return renderForm(settings);
    case 'slides': return renderSlides(settings, resolvedStyles);
    case 'testimonial-carousel': return renderTestimonial(settings, resolvedStyles);
    case 'media-carousel': return renderImageCarousel(settings);
    case 'shortcode': return renderShortcode(settings);
    case 'html': return renderHtmlWidget(settings);
    case 'menu-anchor': return renderMenuAnchor(settings);
    case 'sidebar': return renderSidebar(settings);
    case 'metform': return renderMetForm(settings);
    case 'tabs': return renderTabs(settings, resolvedStyles);
    case 'rating': return renderRating(settings, resolvedStyles);
    case 'star-rating': return renderStarRating(settings, resolvedStyles);
    case 'testimonial': return renderTestimonial(settings, resolvedStyles);
    case 'elementskit-testimonial': return renderElementsKitTestimonial(settings, resolvedStyles);
    case 'elementskit-progressbar': return renderElementsKitProgressbar(settings, resolvedStyles);
    case 'ekit-nav-menu': return renderEKitNavMenu(settings, resolvedStyles);
    case 'elementskit-lottie': return renderElementsKitLottie(settings);
    case 'elementskit-heading': return renderElementsKitHeading(settings, resolvedStyles);
    case 'elementskit-button': return renderElementsKitButton(settings, resolvedStyles);
    case 'elementskit-icon-box': return renderElementsKitIconBox(settings, resolvedStyles);
    case 'elementskit-image-box': return renderElementsKitImageBox(settings, resolvedStyles);
    case 'elementskit-funfact': return renderElementsKitFunfact(settings, resolvedStyles);
    case 'qi_addons_for_elementor_separator': return renderQiSeparator(settings);
    case 'qi_addons_for_elementor_parallax_images': return renderQiParallaxImages(settings);
    case 'qi_addons_for_elementor_text_marquee': return renderQiTextMarquee(settings);
    case 'jkit_testimonials': return renderJkitTestimonials(settings, resolvedStyles);
    case 'jkit_client_logo': return renderJkitClientLogo(settings);
    case 'jkit_heading': return renderJkitHeading(settings, resolvedStyles);
    case 'jkit_accordion': return renderJkitAccordion(settings);
    case 'jkit_video_button': return renderJkitVideoButton(settings);
    case 'jkit_team': return renderJkitTeam(settings, resolvedStyles);
    case 'jkit_search': return renderJkitSearch(settings);
    case 'nested-accordion': return renderNestedAccordion(node, ctx);
    case 'nested-tabs': return renderNestedTabs(node, ctx);
    case 'navigation-menu': return renderNavigationMenu(settings, resolvedStyles);
    case 'nav-menu': return renderProNavMenu(settings, resolvedStyles);
    case 'template': return renderTemplateWidget(node, ctx);
    case 'theme-post-title':
    case 'theme-page-title':
    case 'theme-archive-title':
    case 'theme-site-title': return renderThemeTitle(settings, resolvedStyles);
    case 'theme-post-content': return renderThemePostContent(settings, resolvedStyles);
    case 'theme-post-featured-image':
    case 'theme-site-logo': return renderThemeImage(settings);
    case 'search-form': return renderSearchForm(settings, resolvedStyles);
    case 'post-info': return renderPostInfo(settings, resolvedStyles);
    case 'post-comments': return renderPostComments(settings);
    case 'post-navigation': return renderPostNavigation(settings, resolvedStyles);
    case 'author-box': return renderAuthorBox(settings, resolvedStyles);
    case 'archive-posts': return renderArchivePosts(settings);
    case 'share-buttons': return renderShareButtons(settings, resolvedStyles);
    case 'gallery': return renderProGallery(settings, resolvedStyles);
    case 'image-gallery': return renderImageGallery(settings, resolvedStyles);
    case 'animated-headline': return renderAnimatedHeadline(settings, resolvedStyles);
    case 'text-path': return renderTextPath(settings, resolvedStyles);
    case 'flip-box': return renderFlipBox(settings, resolvedStyles);
    case 'countdown': return renderProCountdown(settings, resolvedStyles);
    case 'elementskit-team': return renderElementsKitTeam(settings, resolvedStyles);
    case 'elementskit-social-media': return renderElementsKitSocialMedia(settings, resolvedStyles);
    case 'elementskit-social-share': return renderElementsKitSocialShare(settings, resolvedStyles);
    case 'elementskit-client-logo': return renderElementsKitClientLogo(settings);
    case 'elementskit-pricing': return renderElementsKitPricing(settings, resolvedStyles);
    case 'elementskit-wp-forms': return renderElementsKitWPForms(settings);
    case 'elementskit-post-list': return renderElementsKitPostList(settings, resolvedStyles);
    case 'jkit_icon_box': return renderJkitIconBox(settings, resolvedStyles);
    case 'jkit_button': return renderJkitButton(settings, resolvedStyles);
    case 'jkit_fun_fact': return renderJkitFunFact(settings, resolvedStyles);
    case 'jkit_post_block': return renderJkitPostBlock(settings, resolvedStyles);
    case 'jkit_nav_menu': return renderJkitNavMenu(settings, resolvedStyles);
    case 'mf-text':
    case 'mf-email':
    case 'mf-textarea':
    case 'mf-button':
    case 'mf-telephone':
    case 'mf-select':
    case 'mf-multi-select':
    case 'mf-date':
    case 'mf-time':
    case 'mf-number':
    case 'mf-url':
    case 'mf-radio':
    case 'mf-checkbox':
    case 'mf-file-upload':
    case 'mf-gdpr-consent':
    case 'mf-recaptcha':
    case 'mf-range':
    case 'mf-switch':
    case 'mf-rating':
    case 'mf-signature':
    case 'mf-mobile':
    case 'mf-color-picker':
    case 'mf-listing-fname':
    case 'mf-listing-lname':
    case 'mf-listing-optin':
    case 'mf-captcha':
    case 'mf-hidden':
    case 'mf-summary':
    case 'mf-calculation': return renderMetFormField(node.widgetType, settings, resolvedStyles);
    case 'toggle': return renderToggle(settings);
    case 'alert': return renderAlert(settings, resolvedStyles);
    default: {
      if (node.widgetType && node.widgetType.startsWith('mf-')) {
        return renderMetFormField(node.widgetType, settings, resolvedStyles);
      }
      // Any other plugin's navigation menu (tf-nav-menu, hfe-nav-menu, …):
      // a simple menu is far closer to the design than a placeholder.
      if (node.widgetType && /(^|[-_])(nav|menu)([-_]|$)|navmenu|navigation/i.test(node.widgetType)) {
        return renderProNavMenu(settings, resolvedStyles);
      }
      // Add-on widgets: reuse the matching core renderer (or small HTML).
      const addon = node.widgetType ? translateAddon(node.widgetType, settings) : null;
      if (addon) {
        if ('html' in addon) return `<div class="elementor-widget-container sf-addon" data-widget="${esc(node.widgetType || '')}">${addon.html}</div>`;
        if (addon.widgetType !== node.widgetType) return renderWidgetContent({ ...node, widgetType: addon.widgetType, settings: addon.settings }, ctx);
      }
      const titleKey = Object.keys(settings).find(k => k === 'title_text' || k === 'title' || k === 'heading');
      const descKey = Object.keys(settings).find(k => k === 'description_text' || k === 'description' || k === 'editor');
      if (titleKey || descKey) {
        const parts: string[] = [];
        if (titleKey && settings[titleKey]) parts.push(`<h3>${esc(settings[titleKey])}</h3>`);
        if (descKey && settings[descKey]) parts.push(`<p>${esc(settings[descKey])}</p>`);
        return `<div class="elementor-widget-container elementor-generic">${parts.join('')}</div>`;
      }
      const generic = genericAddon(settings);
      if (generic) return generic;
      return `<div class="elementor-widget-container sf-unsupported" data-widget="${esc(node.widgetType || '')}">[${esc(node.widgetType || 'widget')} not yet supported in preview]</div>`;
    }
  }
}

function renderHeading(settings: Record<string, unknown>, resolvedStyles: ResolvedStyles): string {
  const text = (settings.heading as string) || (settings.title as string) || '';
  const tag = (settings.header_size as string) || 'h2';
  const align = (settings.align as string) || 'left';
  // Only emit an explicit color when the user actually set one. Otherwise let
  // the element inherit from its section/container so dark backgrounds stay readable.
  const titleColor = resolveSetting(settings, 'title_color', resolvedStyles);
  const typoStyle = buildTypoStyle(settings, resolvedStyles);
  const colorStyle = titleColor ? `color:${titleColor}` : '';
  const sizeClass = settings.size ? ` elementor-size-${settings.size}` : ' elementor-size-default';
  return `<${tag} class="elementor-heading-title${sizeClass}" style="text-align:${align};${colorStyle};${typoStyle}">${esc(text)}</${tag}>`;
}

function renderTextEditor(settings: Record<string, unknown>, resolvedStyles?: ResolvedStyles): string {
  const html = (settings.editor as string) || (settings.wysiwyg as string) || '';
  const align = (settings.align as string) || 'left';
  const typoStyle = buildTypoStyle(settings, resolvedStyles);
  return `<div class="elementor-text-editor elementor-clearfix" style="text-align:${align};${typoStyle}">${html}</div>`;
}

function renderImage(settings: Record<string, unknown>): string {
  const image = settings.image as { url?: string; alt?: string; id?: number } | undefined;
  const url = image?.url || (settings.image_url as string) || '';
  const alt = image?.alt || (settings.alt as string) || '';
  if (!url) return '';
  const link = (settings.link as { url?: string })?.url;
  let imgStyle = '';
  const w = settings.width as { size?: number; unit?: string } | undefined;
  const h = settings.height as { size?: number; unit?: string } | undefined;
  if (w?.size && w.size > 0) imgStyle += `width:${w.size}${w.unit || 'px'};`;
  if (h?.size && h.size > 0) imgStyle += `height:${h.size}${h.unit || 'px'};`;
  // Elementor stores custom image dimensions either with image_size === 'custom'
  // or (in some kits) a legacy image_size_type flag.
  const imageSize = settings.image_size as string | undefined;
  if ((imageSize === 'custom' || settings.image_size_type === 'custom') && settings.image_custom_dimension) {
    const dim = settings.image_custom_dimension as { width?: number; height?: number };
    if (dim?.width) imgStyle += `width:${dim.width}px;`;
    if (dim?.height) imgStyle += `height:${dim.height}px;`;
  }
  const radius = dimStr(settings.image_border_radius);
  if (radius) imgStyle += `border-radius:${radius};`;
  if (settings.hover_animation) imgStyle += `transition:transform 0.3s;`;
  if (settings.object_fit) imgStyle += `object-fit:${settings.object_fit};`;
  const imgAttr = imgStyle ? ` style="${imgStyle}"` : '';
  const imgHtml = `<img decoding="async" src="${esc(url)}" class="attachment-large size-large" alt="${esc(alt)}" loading="lazy"${imgAttr}${imgFallbackAttr()} />`;
  if (link) return `<a href="${esc(link)}">${imgHtml}</a>`;
  return `<div class="elementor-image">${imgHtml}</div>`;
}

function renderButton(settings: Record<string, unknown>, resolvedStyles: ResolvedStyles): string {
  const text = (settings.text as string) || 'Click Here';
  const link = ((settings.link as { url?: string })?.url) || '#';
  const align = (settings.align as string) || 'left';
  const size = (settings.size as string) || 'md';
  // No colour of its own → leave it to the kit's theme button style (no inline blue).
  const bgColor = resolveSetting(settings, 'background_color', resolvedStyles)
    || (settings.background_color ? resolveColor(settings.background_color, resolvedStyles, '') : '');
  const hoverBg = settings.background_hover_color as string || '';
  const hoverColor = settings.hover_color as string || '';
  const btnClasses = ['elementor-button', `elementor-size-${size}`];
  if (settings.button_type) btnClasses.push(`elementor-button-${settings.button_type}`);
  const typoStyle = buildTypoStyle(settings, resolvedStyles);
  const radius = dimStr(settings.border_radius) || (settings.button_border_radius ? dimStr(settings.button_border_radius) : '');
  let btnStyle = '';
  if (radius) btnStyle += `border-radius:${radius};`;
  const bs = settings.border_border as string;
  if (bs && bs !== 'none') {
    const bw = dimStr(settings.border_width) || '1px';
    const bc = (settings.border_color as string) || '#e5e7eb';
    btnStyle += `border:${bw} ${bs} ${bc};`;
  }
  if (settings.box_shadow_box_shadow === 'yes') {
    const h = dimVal(settings.box_shadow_horizontal) || '0';
    const v = dimVal(settings.box_shadow_vertical) || '2px';
    const bl = dimVal(settings.box_shadow_blur) || '4px';
    const sp = dimVal(settings.box_shadow_spread) || '0';
    const cl = (settings.box_shadow_color as string) || 'rgba(0,0,0,0.1)';
    btnStyle += `box-shadow:${h} ${v} ${bl} ${sp} ${cl};`;
  }
  const hoverAttr = hoverBg || hoverColor ? ` data-sf-normal-bg="${bgColor}" data-sf-hover-bg="${hoverBg}" data-sf-normal-color="inherit" data-sf-hover-color="${hoverColor}" onmouseover="var el=this;if(el.dataset.sfHoverBg)el.style.background=el.dataset.sfHoverBg;if(el.dataset.sfHoverColor)el.style.color=el.dataset.sfHoverColor;" onmouseout="var el=this;if(el.dataset.sfHoverBg)el.style.background=el.dataset.sfNormalBg;if(el.dataset.sfHoverColor)el.style.color=el.dataset.sfNormalColor;"` : '';
  return `<div class="elementor-button-wrapper" style="text-align:${align}">
    <a href="${esc(link)}" class="${btnClasses.join(' ')}" style="${bgColor ? `background-color:${bgColor};` : ''}${typoStyle}${btnStyle}"${hoverAttr}>
      <span class="elementor-button-content-wrapper">
        ${settings.icon ? `<span class="elementor-button-icon elementor-align-icon-left"><i class="${settings.icon}"></i></span>` : ''}
        <span class="elementor-button-text">${esc(text)}</span>
      </span>
    </a>
  </div>`;
}

function renderIcon(settings: Record<string, unknown>): string {
  const iconObj = settings.selected_icon as { value?: string; library?: string } | undefined;
  const iconValue = iconObj?.value || (settings.icon as string) || 'â˜…';
  const iconLibrary = iconObj?.library || 'fa';
  const view = (settings.view as string) || 'default';
  const viewClass = view !== 'default' ? ` elementor-view-${view}` : '';
  const shape = (settings.shape as string) || '';
  const shapeClass = shape ? ` elementor-shape-${shape}` : '';
  return `<div class="elementor-icon-wrapper">
    <div class="elementor-icon${viewClass}${shapeClass}">
      <i class="${iconLibrary} ${iconValue}" aria-hidden="true"></i>
    </div>
  </div>`;
}

function renderSpacer(settings: Record<string, unknown>): string {
  const space = settings.space as { size?: number; unit?: string } | number | undefined;
  const height = typeof space === 'object' ? space?.size ?? 50 : (space as number) ?? 50;
  const unit = typeof space === 'object' ? (space?.unit || 'px') : 'px';
  return `<div class="elementor-spacer"><div class="elementor-spacer-inner" style="height:${height}${unit}"></div></div>`;
}

function renderCounter(settings: Record<string, unknown>, resolvedStyles: ResolvedStyles): string {
  const endingNumber = (settings.ending_number as number) ?? 0;
  const prefix = (settings.prefix as string) || '';
  const suffix = (settings.suffix as string) || '';
  const title = (settings.title as string) || '';
  // Only emit explicit colors; otherwise inherit so dark sections stay readable.
  const numberColor = resolveSetting(settings, 'number_color', resolvedStyles);
  const titleColor = resolveSetting(settings, 'title_color', resolvedStyles);
  const numTypo = buildTypoStyle(settings, resolvedStyles);
  return `<div class="elementor-counter">
    <div class="elementor-counter-number-wrapper">
      <span class="elementor-counter-number-prefix">${esc(prefix)}</span>
      <span class="elementor-counter-number" data-target="${endingNumber}" style="${numberColor ? `color:${numberColor};` : ''}${numTypo}">${endingNumber}</span>
      <span class="elementor-counter-number-suffix">${esc(suffix)}</span>
    </div>
    ${title ? `<div class="elementor-counter-title" style="${titleColor ? `color:${titleColor};` : ''}">${esc(title)}</div>` : ''}
  </div>`;
}

function renderImageBox(settings: Record<string, unknown>, resolvedStyles: ResolvedStyles): string {
  const image = settings.image as { url?: string; alt?: string } | undefined;
  const url = image?.url || '';
  const imageAlt = image?.alt || '';
  const title = (settings.title_text as string) || '';
  const description = (settings.description_text as string) || '';
  const position = (settings.image_position as string) || 'top';
  const titleColor = resolveSetting(settings, 'title_color', resolvedStyles);
  const descColor = resolveSetting(settings, 'description_color', resolvedStyles);
  const titleTypo = buildTypoStyle(settings, resolvedStyles);
  // image_size controls the image width as a % of the box (Elementor default 100%).
  const imageSize = settings.image_size as { size?: number; unit?: string } | undefined;
  const imgWidth = imageSize?.size != null && imageSize.size > 0 ? imageSize.size : 100;
  const borderRadius = dimStr(settings.image_border_radius);
  const imageSpace = settings.image_space as { size?: number; unit?: string } | undefined;
  const space = imageSpace?.size != null ? `${imageSpace.size}${imageSpace.unit || 'px'}` : '';
  let figureStyle = `width:${imgWidth}%;`;
  if (position === 'left' || position === 'right') {
    if (space) figureStyle += `margin-right:${space};`;
  } else {
    figureStyle += 'margin-left:auto;margin-right:auto;';
    if (space) figureStyle += `margin-bottom:${space};`;
  }
  let imgStyle = 'width:100%;height:auto;display:block;';
  if (borderRadius) imgStyle += `border-radius:${borderRadius};`;
  const imageHtml = url
    ? `<figure class="elementor-image-box-img" style="${figureStyle}"><img src="${esc(url)}" alt="${esc(imageAlt)}" loading="lazy" style="${imgStyle}"${imgFallbackAttr()} /></figure>`
    : '';
  const contentHtml = `<div class="elementor-image-box-content">
    <h3 class="elementor-image-box-title" style="${titleColor ? `color:${titleColor};` : ''}${titleTypo}">${esc(title)}</h3>
    <p class="elementor-image-box-description" style="${descColor ? `color:${descColor};` : ''}">${esc(description)}</p>
  </div>`;
  const cls = position === 'left' || position === 'right' ? ` elementor-image-box-${position}` : '';
  return `<div class="elementor-image-box-wrapper${cls}">${imageHtml}${contentHtml}</div>`;
}

function renderIconBox(settings: Record<string, unknown>, resolvedStyles: ResolvedStyles): string {
  const iconObj = settings.selected_icon as { value?: string; library?: string } | undefined;
  const iconValue = iconObj?.value || 'fa-star';
  const iconLibrary = iconObj?.library || 'fa';
  const title = (settings.title_text as string) || '';
  const description = (settings.description_text as string) || '';
  const position = (settings.icon_position as string) || 'top';
  const titleColor = resolveSetting(settings, 'title_color', resolvedStyles);
  const descColor = resolveSetting(settings, 'description_color', resolvedStyles);
  const titleTypo = buildTypoStyle(settings, resolvedStyles);
  // Resolve the per-widget primary color (may be a __globals__ ref) for the icon badge
  const primaryColor = resolveSetting(settings, 'primary_color', resolvedStyles)
    || (settings.primary_color as string)
    || '';
  const view = (settings.view as string) || 'default';
  const shape = (settings.shape as string) || '';
  const viewClass = view !== 'default' ? ` elementor-view-${view}` : '';
  const shapeClass = shape ? ` elementor-shape-${shape}` : '';
  const iconStyle = primaryColor
    ? ` style="--e-global-color-primary:${primaryColor};"`
    : '';
  return `<div class="elementor-icon-box-wrapper elementor-icon-box-${position}">
    <div class="elementor-icon-box-icon">
      <span class="elementor-icon${viewClass}${shapeClass}"${iconStyle}>
        <i class="${iconLibrary} ${iconValue}" aria-hidden="true"></i>
      </span>
    </div>
    <div class="elementor-icon-box-content">
      <h3 class="elementor-icon-box-title" style="${titleColor ? `color:${titleColor};` : ''}${titleTypo}">${esc(title)}</h3>
      <p class="elementor-icon-box-description" style="${descColor ? `color:${descColor};` : ''}">${esc(description)}</p>
    </div>
  </div>`;
}

function renderIconList(settings: Record<string, unknown>): string {
  const iconList = (settings.icon_list as Array<{ text?: string; icon?: { value?: string } }>) || [];
  const items = iconList.map(item => {
    const text = item.text || '';
    const iconVal = item.icon?.value || '';
    return `<li class="elementor-icon-list-item">
      ${iconVal ? `<span class="elementor-icon-list-icon"><i class="${esc(iconVal)}"></i></span>` : ''}
      <span class="elementor-icon-list-text">${esc(text)}</span>
    </li>`;
  }).join('');
  return `<ul class="elementor-icon-list-items">${items}</ul>`;
}

function renderDivider(settings: Record<string, unknown>): string {
  const color = (settings.color as string) || '#e2e8f0';
  const weight = (settings.weight as { size?: number })?.size ?? ((settings.weight as number) ?? 1);
  const style = (settings.divider_style as string) || 'solid';
  const width = (settings.width as { size?: number })?.size ?? ((settings.width as number) ?? 100);
  const align = (settings.align as string) || '';
  const alignStyle = align ? ` margin-${align === 'center' ? 'left:auto;margin-right:auto' : align === 'right' ? 'left:auto;margin-right:0' : 'right:auto;margin-left:0'}` : ' margin:0 auto';
  return `<div class="elementor-divider">
    <span class="elementor-divider-separator" style="border-top-style:${style};border-top-width:${weight}px;border-top-color:${color};width:${width}%;${alignStyle}"></span>
  </div>`;
}

function renderVideo(settings: Record<string, unknown>): string {
  const source = (settings.video_type as string) || 'youtube';
  const url = (settings.youtube_url as string) || (settings.vimeo_url as string) || (settings.dailymotion_url as string) || (settings.url as string) || '';
  if (!url) return '';
  let embedUrl = url;
  if (source === 'youtube') {
    const match = url.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/)([^&\s]+)/);
    if (match) embedUrl = `https://www.youtube.com/embed/${match[1]}`;
  }
  return `<div class="elementor-wrapper elementor-open-lightbox">
    <div class="elementor-video-container">
      <div class="elementor-video">
        <iframe src="${esc(embedUrl)}" frameborder="0" allowfullscreen loading="lazy"></iframe>
      </div>
    </div>
  </div>`;
}

function renderElementsKitVideo(settings: Record<string, unknown>): string {
  const videoUrl = (settings.video_url as string) || '';
  const thumbnail = (settings.thumbnail_image as { url?: string }) || {};
  const thumbUrl = thumbnail?.url || '';
  if (videoUrl) {
    let embedUrl = videoUrl;
    const match = videoUrl.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/)([^&\s]+)/);
    if (match) embedUrl = `https://www.youtube.com/embed/${match[1]}`;
    return `<div class="elementor-wrapper elementor-open-lightbox">
      <div class="elementor-video-container">
        <div class="elementor-video">
          <iframe src="${esc(embedUrl)}" frameborder="0" allowfullscreen loading="lazy"></iframe>
        </div>
      </div>
    </div>`;
  }
  return `<div class="elementor-wrapper">
    ${thumbUrl ? `<img src="${esc(thumbUrl)}" alt="Video thumbnail" style="width:100%;display:block;"${imgFallbackAttr()} />` : ''}
    <div class="elementor-video" style="display:flex;align-items:center;justify-content:center;background:#1a1a1a;color:#fff;min-height:200px;">
      <span style="font-size:48px;">â–¶</span>
    </div>
  </div>`;
}

function renderImageCarousel(settings: Record<string, unknown>): string {
  const images = (settings.carousel as Array<{ url?: string; alt?: string; _id?: string }>) || [];
  const slides = (settings.slides as Array<{ image?: { url?: string; alt?: string }; _id?: string }>) || [];
  const carouselImages = images.length > 0 ? images : slides.map(s => ({ ...(s.image || { url: '', alt: '' }), _id: s._id }));
  if (carouselImages.length === 0) return `<div class="elementor-swiper"><div class="elementor-image-carousel-wrapper elementor-main-swiper" style="padding:40px;text-align:center;color:#999;">[Image Carousel]</div></div>`;
  // slides_to_show governs how many images fit side by side. Single-show
  // carousels (e.g. fade) get full-width slides so the images stay large.
  const slidesToShow = (settings.slides_to_show as number) || 1;
  const gap = 16;
  const slideWidth = slidesToShow > 1
    ? `calc(${100 / slidesToShow}% - ${Math.round((gap * (slidesToShow - 1)) / slidesToShow)}px)`
    : '100%';
  const radius = dimStr(settings.image_border_radius);
  const imgStyle = `width:100%;display:block;${radius ? `border-radius:${radius};` : ''}`;
  // Elementor carousel markup: elementor-swiper > wrapper > swiper-wrapper >
  // swiper-slide > figure.swiper-slide-inner > img.swiper-slide-image.
  const items = carouselImages.map((img, i) =>
    `<div class="swiper-slide${img._id ? ` elementor-repeater-item-${esc(img._id)}` : ''}" role="group" aria-roledescription="slide" data-slide="${i}" style="width:${slideWidth}">
      <figure class="swiper-slide-inner"><img class="swiper-slide-image" src="${esc(img.url || '')}" alt="${esc(img.alt || '')}" loading="lazy" style="${imgStyle}"${imgFallbackAttr()} /></figure>
    </div>`
  ).join('');
  const bullets = carouselImages.map((_, i) =>
    `<span class="swiper-pagination-bullet${i === 0 ? ' swiper-pagination-bullet-active' : ''}" role="button" tabindex="0" aria-label="Go to slide ${i + 1}" data-slide="${i}"></span>`
  ).join('');
  const n = carouselImages.length;
  return `<div class="elementor-swiper">
    <div class="elementor-image-carousel-wrapper elementor-main-swiper swiper" role="region" aria-roledescription="carousel" aria-label="${esc((settings.slides_name as string) || 'Carousel')}" dir="ltr" data-total="${n}"${settings.autoplay !== 'no' ? ` data-autoplay="${Number((settings.autoplay_speed as number) || 5000)}"` : ''}>
      <div class="swiper-wrapper">${items}</div>
      ${n > 1 ? `<div class="swiper-pagination">${bullets}</div>
      <div class="elementor-swiper-button elementor-swiper-button-prev" role="button" tabindex="0" aria-label="Previous"><i class="eicon-chevron-left" aria-hidden="true"></i></div>
      <div class="elementor-swiper-button elementor-swiper-button-next" role="button" tabindex="0" aria-label="Next"><i class="eicon-chevron-right" aria-hidden="true"></i></div>` : ''}
    </div>
  </div>`;
}

function renderSocialIcons(settings: Record<string, unknown>): string {
  const icons = (settings.social_icon_list as Array<{ social?: string; icon?: { value?: string }; link?: { url?: string }; _id?: string }>) || [];
  const items = icons.map(item => {
    const social = item.social || 'custom';
    const iconVal = item.icon?.value || 'fa-star';
    const linkUrl = item.link?.url || '#';
    return `<li class="elementor-icon-list-item">
      <a href="${esc(linkUrl)}" class="elementor-icon-list-icon" target="_blank">
        <i class="fa ${esc(iconVal)}"></i>
      </a>
      <span class="elementor-icon-list-text">${esc(social)}</span>
    </li>`;
  }).join('');
  return `<div class="elementor-social-icons-wrapper"><ul class="elementor-icon-list-items">${items}</ul></div>`;
}

function renderProgress(settings: Record<string, unknown>, resolvedStyles: ResolvedStyles): string {
  const percent = (settings.percent as { size?: number })?.size ?? ((settings.percent as number) ?? 50);
  const title = (settings.title as string) || '';
  const innerColor = resolveColor(settings.inner_color, resolvedStyles, '#3B82F6');
  const bgColor = resolveColor(settings.background_color, resolvedStyles, '#e2e8f0');
  return `<div class="elementor-progress-bar-wrapper">
    ${title ? `<span class="elementor-progress-title">${esc(title)}</span>` : ''}
    <div class="elementor-progress-bar" style="background-color:${bgColor};border-radius:2px;overflow:hidden;">
      <div class="elementor-progress-fill" style="width:${percent}%;background-color:${innerColor};height:20px;"></div>
    </div>
    <span class="elementor-progress-percentage">${percent}%</span>
  </div>`;
}

function renderElementsKitProgressbar(settings: Record<string, unknown>, resolvedStyles: ResolvedStyles): string {
  const title = (settings.ekit_progressbar_title as string) || '';
  const percent = (settings.ekit_progressbar_percentage as number) ?? 0;
  const barHeight = ((settings.ekit_progressbar_bar_height as { size?: number })?.size) ?? 14;
  const radius = dimStr(settings.ekit_progressbar_bar_radius) || `${barHeight / 2}px`;
  // Fill uses the gradient "track color" (primary â†’ secondary); bg is the track container
  const fillA = resolveSetting(settings, 'ekit_progressbar_track_color_color', resolvedStyles)
    || resolveColor(settings.ekit_progressbar_track_color_color, resolvedStyles, '#3B82F6');
  const fillB = resolveSetting(settings, 'ekit_progressbar_track_color_color_b', resolvedStyles)
    || (settings.ekit_progressbar_track_color_color_b as string) || '';
  const trackColor = resolveSetting(settings, 'ekit_progressbar_background_color', resolvedStyles)
    || resolveColor(settings.ekit_progressbar_background_color, resolvedStyles, '#e2e8f0');
  const titleColor = resolveSetting(settings, 'ekit_progressbar_title_color', resolvedStyles);
  const percentColor = resolveSetting(settings, 'ekit_progressbar_percent_color', resolvedStyles);
  const fill = fillB && settings.ekit_progressbar_track_color_background === 'gradient'
    ? `linear-gradient(${((settings.ekit_progressbar_track_color_gradient_angle as { size?: number })?.size) ?? 90}deg, ${fillA}, ${fillB})`
    : fillA;
  return `<div class="ekit-progressbar" style="margin-bottom:18px;">
    ${title ? `<div class="ekit-progressbar-title" style="${titleColor ? `color:${titleColor};` : ''}font-weight:600;margin-bottom:8px;">${esc(title)}</div>` : ''}
    <div class="ekit-progressbar-track" style="background-color:${trackColor};border-radius:${radius};overflow:hidden;">
      <div class="ekit-progressbar-fill" style="width:${percent}%;background:${fill};height:${barHeight}px;border-radius:${radius};"></div>
    </div>
    <div class="ekit-progressbar-percent" style="${percentColor ? `color:${percentColor};` : ''}font-weight:600;margin-top:6px;">${percent}%</div>
  </div>`;
}

function renderElementsKitLottie(settings: Record<string, unknown>): string {
  // Source-verified field names from elementskit-lite/widgets/lottie/lottie.php
  const type = (settings.ekit_lottie_type as string) || 'file';
  const jsonFile = settings.ekit_lottie_json as { url?: string } | undefined;
  const jsonUrl = (settings.ekit_lottie_url as string) || '';
  const path = type === 'url' ? jsonUrl : (jsonFile?.url || '');
  if (!path) return `<div class="ekit_lottie" style="padding:24px;text-align:center;color:#999;">[Lottie animation]</div>`;

  const autoplay = settings.ekit_lottie_autoplay === 'true' ? 'true' : 'false';
  const loop = settings.ekit_lottie_loop === 'true' ? 'true' : 'false';
  const reverse = settings.ekit_lottie_reverse ? 'true' : 'false';
  const speed = ((settings.ekit_lottie_speed as { size?: number })?.size) ?? 1;
  const action = (settings.ekit_lottie_action as string) || '';
  const opacity = ((settings.ekit_lottie_opacity as { size?: number })?.size) ?? 1;
  const link = settings.ekit_lottie_link as { url?: string } | undefined;
  const linked = settings.ekit_lottie_link_check === 'yes' && !!link?.url;

  const inner = `<div class="ekit_lottie" data-path="${esc(path)}" data-autoplay="${autoplay}" data-loop="${loop}" data-reverse="${reverse}" data-speed="${speed}" data-action="${esc(action)}" style="opacity:${opacity};" aria-label="Lottie animation"></div>`;
  return linked
    ? `<a href="${esc(link!.url)}" style="display:block;">${inner}</a>`
    : inner;
}

function renderEKitNavMenu(settings: Record<string, unknown>, resolvedStyles: ResolvedStyles): string {
  const logo = settings.elementskit_nav_menu_logo as { url?: string; alt?: string } | undefined;
  const logoUrl = logo?.url || '';
  const textColor = resolveSetting(settings, 'elementskit_menu_text_color', resolvedStyles) || 'inherit';
  const hoverColor = (settings.elementskit_item_text_color_hover as string) || textColor;
  const barHeight = ((settings.elementskit_menubar_height as { size?: number })?.size) ?? 70;
  // The template stores a WP menu reference by name; render the kit's page
  // structure as a sensible placeholder nav.
  const links = navItems(settings, ['Home', 'Services', 'Portfolios', 'About', 'Pricing', 'Contact']).map(({ label, href }) =>
    `<a href="${esc(href)}" class="ekit-nav-menu-item" style="color:${textColor};text-decoration:none;font-weight:500;font-size:15px;padding:0 16px;transition:color 0.2s;" onmouseover="this.style.color='${hoverColor}'" onmouseout="this.style.color='${textColor}'">${esc(label)}</a>`
  ).join('');
  const logoHtml = logoUrl
    ? `<img src="${esc(logoUrl)}" alt="${esc(logo?.alt || 'logo')}" style="height:36px;width:auto;${imgFallbackAttr()}" />`
    : '<span style="font-weight:700;font-size:22px;color:' + textColor + ';">Creato</span>';
  return `<div class="ekit-nav-menu" style="display:flex;align-items:center;justify-content:space-between;min-height:${barHeight}px;padding:0 24px;">
    <div class="ekit-nav-menu-logo">${logoHtml}</div>
    <nav class="ekit-nav-menu-links" style="display:flex;align-items:center;gap:4px;">${links}</nav>
  </div>`;
}

/**
 * Render an Elementor Icons_Manager icon object ({ value, library }) to an <i>.
 * Returns '' when the icon is empty so callers can skip optional icons.
 */
function renderIconEl(icon: unknown, extraClass = ''): string {
  const obj = icon as { value?: string; library?: string } | undefined;
  const value = obj?.value || '';
  const library = obj?.library || 'fa';
  if (!value) return '';
  const cls = extraClass ? ` ${extraClass}` : '';
  return `<i class="${esc(library)} ${esc(value)}${cls}" aria-hidden="true"></i>`;
}

/**
 * ElementsKit heading (`elementskit-heading`).
 * Matches elementskit-lite/widgets/heading/heading.php render_raw(): the
 * {{focused}} segments become highlighted spans, and the optional separator,
 * subtitle and extra description are positioned around the title.
 */
function renderElementsKitHeading(settings: Record<string, unknown>, resolvedStyles: ResolvedStyles): string {
  const title = (settings.ekit_heading_title as string) || '';
  const titleTag = (settings.ekit_heading_title_tag as string) || 'h2';
  const align = (settings.ekit_heading_title_align as string) || 'text_left';
  const textAlign = align.replace('text_', '');
  const titleColor = resolveSetting(settings, 'ekit_heading_title_color', resolvedStyles) || 'inherit';
  const focusedColor = resolveSetting(settings, 'ekit_heading_focused_title_color', resolvedStyles) || titleColor;
  const linkUrl = ((settings.ekit_heading_link as { url?: string })?.url) || '';

  const highlightTitle = String(title).replace(/\{\{([^}]+)\}\}/g, (_, m) =>
    `<span class="elementskit-highlight" style="color:${focusedColor};">${esc(m)}</span>`);

  const subtitle = (settings.ekit_heading_sub_title as string) || '';
  const subtitleShow = (settings.ekit_heading_sub_title_show as string) !== 'no';
  const subtitleTag = (settings.ekit_heading_sub_title_tag as string) || 'p';
  const subtitlePosition = (settings.ekit_heading_sub_title_position as string) || 'after_title';
  const subtitleColor = resolveSetting(settings, 'ekit_heading_sub_title_color', resolvedStyles) || 'inherit';

  const extraTitle = (settings.ekit_heading_extra_title as string) || '';
  const extraTitleShow = (settings.ekit_heading_section_extra_title_show as string) !== 'no';

  const showShadow = (settings.show_shadow_text as string) === 'yes';
  const shadowText = (settings.shadow_text_content as string) || '';

  const showSeparator = (settings.ekit_heading_show_seperator as string) === 'yes';
  const sepStyle = (settings.ekit_heading_seperator_style as string) || 'elementskit-border-divider ekit-dotted';
  const sepPosition = (settings.ekit_heading_seperator_position as string) || 'after';
  const sepColor = resolveSetting(settings, 'ekit_heading_seperator_color', resolvedStyles) || titleColor;
  const sepWidth = dimVal(settings.ekit_heading_seperator_width);
  const sepHeight = dimVal(settings.ekit_heading_seperator_height);
  const sepImage = settings.ekit_heading_seperator_image as { url?: string } | undefined;

  let separator = '';
  if (showSeparator) {
    const inner = sepImage?.url
      ? `<img src="${esc(sepImage.url)}" alt="" loading="lazy"${imgFallbackAttr()} />`
      : `<div class="${esc(sepStyle)}" style="${sepColor ? `border-top-color:${sepColor};` : ''}${sepWidth ? `width:${sepWidth};` : ''}${sepHeight ? `border-top-width:${sepHeight};` : ''}"></div>`;
    separator = `<div class="ekit_heading_separetor_wraper ekit_heading_${esc(sepStyle)}"><div class="${esc(sepStyle)}">${inner}</div></div>`;
  }

  const titleHtml = title ? `<${titleTag} class="ekit-heading--title elementskit-section-title" style="color:${titleColor};${buildTypoStyle(settings, resolvedStyles)}">${highlightTitle}</${titleTag}>` : '';
  const titleWithLink = linkUrl ? `<a href="${esc(linkUrl)}" style="text-decoration:none;color:inherit;">${titleHtml}</a>` : titleHtml;
  const subtitleHtml = subtitle && subtitleShow
    ? `<${subtitleTag} class="elementskit-section-subtitle" style="color:${subtitleColor};">${esc(subtitle)}</${subtitleTag}>`
    : '';
  const extraHtml = extraTitle && extraTitleShow ? `<div class="ekit-heading__description">${extraTitle}</div>` : '';
  const shadowHtml = showShadow && shadowText ? `<span class="ekit-heading__shadow-text">${esc(shadowText)}</span>` : '';

  const sepTop = sepPosition === 'top' ? separator : '';
  const sepBefore = sepPosition === 'before' ? separator : '';
  const sepAfter = sepPosition === 'after' ? separator : '';
  const sepBottom = sepPosition === 'bottom' ? separator : '';
  const subtitleBefore = subtitlePosition === 'before_title' ? subtitleHtml : '';
  const subtitleAfter = subtitlePosition === 'after_title' ? subtitleHtml : '';

  return `<div class="ekit-wid-con">
  <div class="ekit-heading elementskit-section-title-wraper ${esc(align)}" style="text-align:${textAlign};">
    ${shadowHtml}
    ${sepTop}
    ${subtitleBefore}
    ${sepBefore}
    ${titleWithLink}
    ${sepAfter}
    ${subtitleAfter}
    ${extraHtml}
    ${sepBottom}
  </div>
</div>`;
}

/**
 * ElementsKit button (`elementskit-button`).
 * Matches elementskit-lite/widgets/button/button.php render_raw(): an
 * elementskit-btn link with optional icon before/after the label.
 */
function renderElementsKitButton(settings: Record<string, unknown>, resolvedStyles: ResolvedStyles): string {
  const text = (settings.ekit_btn_text as string) || 'Learn more';
  const url = ((settings.ekit_btn_url as { url?: string })?.url) || '';
  const align = (settings.ekit_btn_align as string) || 'center';
  const btnClass = (settings.ekit_btn_class as string) || '';
  const btnId = (settings.ekit_btn_id as string) || '';
  const iconAlign = (settings.ekit_btn_icon_align as string) || 'left';
  const color = resolveSetting(settings, 'ekit_btn_text_color', resolvedStyles) || '#fff';
  const bgColor = resolveSetting(settings, 'ekit_btn_bg_color', resolvedStyles)
    || resolveSetting(settings, 'ekit_btn_bg_color_color', resolvedStyles)
    || 'var(--e-global-color-primary)';
  const hoverColor = settings.ekit_btn_hover_color as string || '';
  const hoverBg = (settings.ekit_btn_bg_hover_color as string) || (settings.ekit_btn_bg_hover_color_color as string) || '';
  const radius = dimStr(settings.ekit_btn_border_radius);
  const borderStyle = (settings.ekit_btn_border_style as string) || 'none';
  const borderWidth = dimStr(settings.ekit_btn_border_dimensions) || '0px';
  const borderColor = (settings.ekit_btn_border_color as string) || color;

  const iconHtml = renderIconEl(settings.ekit_btn_icons, 'elementskit-btn-icon');
  const inner = iconAlign === 'right' ? `${esc(text)}${iconHtml}` : `${iconHtml}${esc(text)}`;

  let style = `background-color:${bgColor};color:${color};`;
  if (radius) style += `border-radius:${radius};`;
  if (borderStyle && borderStyle !== 'none') style += `border:${borderWidth} ${borderStyle} ${borderColor};`;
  const hoverAttr = hoverBg || hoverColor
    ? ` data-sf-normal-bg="${bgColor}" data-sf-hover-bg="${hoverBg || bgColor}" data-sf-normal-color="${color}" data-sf-hover-color="${hoverColor || color}" onmouseover="var el=this;if(el.dataset.sfHoverBg)el.style.background=el.dataset.sfHoverBg;if(el.dataset.sfHoverColor)el.style.color=el.dataset.sfHoverColor;" onmouseout="var el=this;if(el.dataset.sfNormalBg)el.style.background=el.dataset.sfNormalBg;if(el.dataset.sfNormalColor)el.style.color=el.dataset.sfNormalColor;"`
    : '';

  return `<div class="ekit-wid-con">
  <div class="ekit-btn-wraper" style="text-align:${align};">
    <a${url ? ` href="${esc(url)}"` : ''} class="elementskit-btn whitespace--normal${btnClass ? ` ${esc(btnClass)}` : ''}"${btnId ? ` id="${esc(btnId)}"` : ''} style="${style}"${hoverAttr}>
      ${inner}
    </a>
  </div>
</div>`;
}

/**
 * ElementsKit icon box (`elementskit-icon-box`).
 * Matches elementskit-lite/widgets/icon-box/icon-box.php render_raw(): an
 * elementskit-infobox with icon/image header, box-body title + description,
 * optional button, watermark icon, image overlay and badge.
 */
function renderElementsKitIconBox(settings: Record<string, unknown>, resolvedStyles: ResolvedStyles): string {
  const iconPosition = (settings.ekit_icon_box_icon_position as string) || 'top';
  const textAlign = (settings.ekit_icon_box_text_align_responsive as string) || 'center';
  const titleText = (settings.ekit_icon_box_title_text as string) || '';
  const titleTag = (settings.ekit_icon_box_title_size as string) || 'h3';
  const description = (settings.ekit_icon_box_description_text as string) || '';
  const titleColor = resolveSetting(settings, 'ekit_icon_title_color', resolvedStyles) || 'inherit';
  const descColor = resolveSetting(settings, 'ekit_icon_description_color', resolvedStyles) || 'inherit';

  const headerIcon = settings.ekit_icon_box_header_icons
    || settings.ekit_icon_box_header_icon;
  const enableHeaderIcon = (settings.ekit_icon_box_enable_header_icon as string) || 'icon';
  const headerImage = settings.ekit_icon_box_header_image as { url?: string } | undefined;

  let header = '';
  if (enableHeaderIcon === 'image' && headerImage?.url) {
    header = `<div class="elementskit-box-header">
      <div class="elementskit-info-box-icon${iconPosition !== 'top' ? ' text-center' : ''}">
        <img src="${esc(headerImage.url)}" alt="" loading="lazy"${imgFallbackAttr()} />
      </div>
    </div>`;
  } else if (enableHeaderIcon === 'icon' && headerIcon) {
    header = `<div class="elementskit-box-header">
      <div class="elementskit-info-box-icon${iconPosition !== 'top' ? ' text-center' : ''}">
        ${renderIconEl(headerIcon, 'elementkit-infobox-icon')}
      </div>
    </div>`;
  }

  const enableBtn = (settings.ekit_icon_box_enable_btn as string) === 'yes';
  const btnText = (settings.ekit_icon_box_btn_text as string) || 'Learn more';
  const btnUrl = ((settings.ekit_icon_box_btn_url as { url?: string })?.url) || '';
  const btnIconAlign = (settings.ekit_icon_box_icon_align as string) || '';
  const btnIcon = renderIconEl(settings.ekit_icon_box_icons);
  const button = enableBtn ? `<div class="box-footer ${(settings.ekit_icon_box_enable_hover_btn as string) === 'yes' ? 'enable_hover_btn' : 'disable_hover_button'}">
    <div class="btn-wraper">
      <a${btnUrl ? ` href="${esc(btnUrl)}"` : ''} class="elementskit-btn whitespace--normal">
        ${btnIconAlign === 'right' ? `${esc(btnText)}${btnIcon}` : `${btnIcon}${esc(btnText)}`}
      </a>
    </div>
  </div>` : '';

  const showGlobalLink = (settings.ekit_icon_box_show_global_link as string) === 'yes'
    && (settings.ekit_icon_box_enable_btn as string) !== 'yes';
  const globalLink = ((settings.ekit_icon_box_global_link as { url?: string })?.url) || '';
  const watermark = (settings.ekit_icon_box_enable_water_mark as string) === 'yes' ? settings.ekit_icon_box_water_mark_icons : '';
  const imageOverlay = (settings.ekit_icon_box_show_image_overlay as string) === 'yes' ? settings.ekit_icon_box_show_image as { url?: string } : undefined;
  const badgeOn = (settings.ekit_icon_box_badge_control as string) === 'yes' && (settings.ekit_icon_box_badge_title as string) !== '';
  const badgeTitle = (settings.ekit_icon_box_badge_title as string) || '';
  const badgePosition = (settings.ekit_icon_box_badge_position as string) || 'top_left';

  const content = `<div class="elementskit-infobox text-${esc(textAlign)} text-${esc(iconPosition === 'top' ? textAlign + ' icon-top-align' : iconPosition + ' icon-lef-right-aligin')}${iconPosition === 'left' ? ' media' : ''}${iconPosition === 'right' ? ' elementskit-icon-right' : ''}">
    ${header}
    <div class="box-body">
      ${titleText ? `<${titleTag} class="elementskit-info-box-title" style="color:${titleColor};">${esc(titleText)}</${titleTag}>` : ''}
      ${description ? `<p style="color:${descColor};">${description}</p>` : ''}
      ${button}
    </div>
    ${watermark ? `<div class="icon-hover">${renderIconEl(watermark)}</div>` : ''}
    ${imageOverlay?.url ? `<figure class="image-hover"><img src="${esc(imageOverlay.url)}" alt="" loading="lazy"${imgFallbackAttr()} /></figure>` : ''}
    ${badgeOn ? `<div class="ekit-icon-box-badge ekit_position_${esc(badgePosition)}"><span class="ekit-badge">${esc(badgeTitle)}</span></div>` : ''}
  </div>`;

  if (showGlobalLink && globalLink) {
    return `<div class="ekit-wid-con"><a href="${esc(globalLink)}" class="ekit_global_links" style="display:block;">${content}</a></div>`;
  }
  return `<div class="ekit-wid-con">${content}</div>`;
}

/**
 * ElementsKit image box (`elementskit-image-box`).
 * Matches elementskit-lite/widgets/image-box/image-box.php render_raw(): an
 * elementskit-info-image-box with header image, title/description body and
 * optional button.
 */
function renderElementsKitImageBox(settings: Record<string, unknown>, resolvedStyles: ResolvedStyles): string {
  const image = settings.ekit_image_box_image as { url?: string; alt?: string } | undefined;
  const imageUrl = image?.url || '';
  const title = (settings.ekit_image_box_title_text as string) || '';
  const titleTag = (settings.ekit_image_box_title_size as string) || 'h3';
  const description = (settings.ekit_image_box_description_text as string) || '';
  const textAlign = (settings.ekit_image_box_content_text_align as string) || 'center';
  const styleSimple = (settings.ekit_image_box_style_simple as string) || '';
  const titleColor = resolveSetting(settings, 'ekit_image_box_heading_color', resolvedStyles) || 'inherit';
  const descColor = resolveSetting(settings, 'ekit_image_box_heading_color_description', resolvedStyles) || 'inherit';

  const enableLink = (settings.ekit_image_box_enable_link as string) === 'yes';
  const linkUrl = ((settings.ekit_image_box_website_link as { url?: string })?.url) || '';

  const enableBtn = (settings.ekit_image_box_enable_btn as string) === 'yes';
  const btnText = (settings.ekit_image_box_btn_text as string) || 'Learn more';
  const btnUrl = ((settings.ekit_image_box_btn_url as { url?: string })?.url) || '';
  const btnIconAlign = (settings.ekit_image_box_icon_align as string) || '';
  const btnIcon = renderIconEl(settings.ekit_image_box_icons);

  const titleIconLeft = (settings.ekit_image_box_style_simple as string) === 'floating-style'
    && (settings.ekit_image_box_front_title_icon_position as string) === 'left'
    ? renderIconEl(settings.ekit_image_box_front_title_icons) : '';
  const titleIconRight = (settings.ekit_image_box_style_simple as string) === 'floating-style'
    && (settings.ekit_image_box_front_title_icon_position as string) === 'right'
    ? renderIconEl(settings.ekit_image_box_front_title_icons) : '';

  const headerImage = imageUrl ? `<div class="elementskit-box-header image-box-img-${esc(textAlign)}">
    <img src="${esc(imageUrl)}" alt="${esc(image?.alt || title)}" loading="lazy"${imgFallbackAttr()} />
  </div>` : '';
  const headerWithLink = enableLink && linkUrl ? `<a href="${esc(linkUrl)}">${headerImage}</a>` : headerImage;

  const button = enableBtn ? `<div class="elementskit-box-footer">
    <div class="box-footer"><div class="btn-wraper">
      <a${btnUrl ? ` href="${esc(btnUrl)}"` : ''} class="elementskit-btn whitespace--normal">
        ${btnIconAlign === 'right' ? `${esc(btnText)}${btnIcon}` : `${btnIcon}${esc(btnText)}`}
      </a>
    </div></div>
  </div>` : '';

  return `<div class="ekit-wid-con">
  <div class="elementskit-info-image-box ekit-image-box text-${esc(textAlign)}${styleSimple ? ` ${esc(styleSimple)}` : ''}">
    ${headerWithLink}
    <div class="elementskit-box-body ekit-image-box-body">
      <div class="elementskit-box-content ekit-image-box-body-inner">
        ${title ? `<${titleTag} class="elementskit-info-box-title" style="color:${titleColor};">${titleIconLeft}${esc(title)}${titleIconRight}</${titleTag}>` : ''}
        ${description ? `<div class="elementskit-box-style-content" style="color:${descColor};">${description}</div>` : ''}
      </div>
      ${button}
    </div>
  </div>
</div>`;
}

/**
 * ElementsKit funfact / counter (`elementskit-funfact`).
 * Matches elementskit-lite/widgets/funfact/funfact.php render_raw(): an
 * elementskit-funfact with icon, animated number-percentage and title.
 */
function renderElementsKitFunfact(settings: Record<string, unknown>, resolvedStyles: ResolvedStyles): string {
  const textAlign = (settings.ekit_funfact_text_align as string) || 'center';
  const number = (settings.ekit_funfact_number as number) || 0;
  const prefix = (settings.ekit_funfact_number_prefix as string) || '';
  const suffix = (settings.ekit_funfact_number_suffix as string) || '';
  const animationDuration = (settings.ekit_funfact_animation_duration as number) ?? 3500;
  const style = (settings.ekit_funfact_style as string) || '';
  const titleText = (settings.ekit_funfact_title_text as string) || '';
  const titleTag = (settings.ekit_funfact_title_size as string) || 'h3';
  const iconType = (settings.ekit_funfact_icon_type as string) || 'icon';
  const iconPosition = (settings.ekit_funfact_icon_position as string) || '';
  const icon = settings.ekit_funfact_icons;
  const iconImage = settings.ekit_funfact_icon_image as { url?: string } | undefined;
  const superOn = (settings.ekit_funfact_super as string) === 'yes';
  const superText = (settings.ekit_funfact_super_text as string) || '';
  const titleColor = resolveSetting(settings, 'ekit_funfact_title_color', resolvedStyles) || 'inherit';
  const numberColor = resolveSetting(settings, 'ekit_funfact_heading_number', resolvedStyles)
    || (settings.ekit_funfact_heading_number as string)
    || 'var(--e-global-color-primary)';
  const descColor = resolveSetting(settings, 'ekit_funfact_description_color', resolvedStyles) || 'inherit';

  let iconHtml = '';
  if (iconType === 'image_icon' && iconImage?.url) {
    iconHtml = `<div class="funfact-icon"><img src="${esc(iconImage.url)}" alt="" loading="lazy"${imgFallbackAttr()} /></div>`;
  } else if (iconType === 'icon' && icon) {
    iconHtml = `<div class="funfact-icon">${renderIconEl(icon, 'elementskit-funfact-icon')}</div>`;
  }

  return `<div class="ekit-wid-con">
  <div class="elementskit-funfact text-${esc(textAlign)}" style="text-align:${textAlign};">
    <div class="elementskit-funfact-inner${iconPosition ? ` ${esc(iconPosition)}` : ''}">
      ${iconHtml}
      <div class="funfact-content">
        <div class="number-percentage-wraper">
          ${prefix ? `<span style="color:${numberColor};">${esc(prefix)}</span>` : ''}
          <span class="number-percentage" data-value="${number}" data-animation-duration="${animationDuration}" data-style="${esc(style)}" style="color:${numberColor};font-size:48px;font-weight:700;line-height:1;">0</span>
          ${suffix ? `<span style="color:${numberColor};">${esc(suffix)}</span>` : ''}
          ${superOn ? `<span class="super" style="color:${numberColor};">${esc(superText)}</span>` : ''}
        </div>
        ${titleText ? `<${titleTag} class="funfact-title" style="color:${titleColor};">${esc(titleText)}</${titleTag}>` : ''}
        <span style="display:block;color:${descColor};font-size:0.95rem;"></span>
      </div>
    </div>
  </div>
</div>`;
}

/**
 * QI Addons separator (`qi_addons_for_elementor_separator`).
 * Matches qi-addons-for-elementor separator shortcode + standard template:
 * a single .qodef-m-line inside a qodef-qi-separator holder.
 */
function renderQiSeparator(settings: Record<string, unknown>): string {
  const layout = (settings.separator_layout as string) || 'standard';
  const position = (settings.position as string) || '';
  const color = (settings.separator_color as string) || '#e2e8f0';
  const borderStyle = (settings.separator_border_style as string) || 'solid';
  const width = dimVal(settings.separator_width);
  const thickness = dimVal(settings.separator_thickness) || '1px';
  const marginTop = dimVal(settings.separator_margin_top);
  const marginBottom = dimVal(settings.separator_margin_bottom);

  let lineStyle = `border-top-style:${borderStyle};border-top-width:${thickness};border-top-color:${color};width:${width || '100%'};`;
  if (marginTop) lineStyle += `margin-top:${marginTop};`;
  if (marginBottom) lineStyle += `margin-bottom:${marginBottom};`;
  if (position === 'center') lineStyle += 'margin-left:auto;margin-right:auto;';
  if (position === 'right') lineStyle += 'margin-left:auto;margin-right:0;';
  if (position === 'left') lineStyle += 'margin-left:0;margin-right:auto;';

  return `<div class="qodef-qi-separator qodef-qi-clear qodef-separator--${esc(layout)}${position ? ` qodef-position--${esc(position)}` : ''}">
    <div class="qodef-m-line" style="${lineStyle}"></div>
  </div>`;
}

/**
 * QI Addons parallax image showcase (`qi_addons_for_elementor_parallax_images`).
 * Matches qi-addons-for-elementor parallax-images default template: a main
 * image plus a repeater of absolutely-positioned parallax images.
 */
function renderQiParallaxImages(settings: Record<string, unknown>): string {
  const layout = (settings.layout as string) || 'default';
  const mainImage = settings.main_image as { url?: string } | undefined;
  const mainImageUrl = mainImage?.url || '';
  const items = (settings.children as Array<Record<string, unknown>>) || [];

  const mainHtml = mainImageUrl
    ? `<div class="qodef-e-main-image-holder"><div class="qodef-e-main-image-zoom-holder">
        <div class="qodef-e-main-image"><img src="${esc(mainImageUrl)}" alt="" loading="lazy"${imgFallbackAttr()} /></div>
      </div></div>`
    : '';

  const itemHtml = items.map((item) => {
    const img = item.parallax_image as { url?: string } | undefined;
    const imgUrl = img?.url || '';
    if (!imgUrl) return '';
    const posClass = item.parallax_image_position ? ` qodef-position--${esc(String(item.parallax_image_position))}` : '';
    const repeaterId = item._id ? ` elementor-repeater-item-${esc(String(item._id))}` : '';
    const maxWidth = ((item.parallax_image_max_width as { size?: number })?.size) || '';
    const vertical = ((item.parallax_image_vertical_offset as { size?: number })?.size) || '';
    const horizontal = ((item.parallax_image_horizontal_offset as { size?: number })?.size) || '';
    const zIndex = (item.parallax_image_index as number) || '';
    let style = '';
    if (maxWidth) style += `max-width:${maxWidth}%;`;
    if (vertical) style += `top:${vertical}%;`;
    if (horizontal) style += `left:${horizontal}%;`;
    if (zIndex) style += `z-index:${zIndex};`;
    return `<div class="qodef-e-parallax-image${posClass}${repeaterId}"${style ? ` style="${style}"` : ''}>
      <img src="${esc(imgUrl)}" alt="" loading="lazy"${imgFallbackAttr()} />
    </div>`;
  }).join('');

  return `<div class="qodef-qi-parallax-images qodef-layout--${esc(layout)}">
    <div class="qodef-m-images">
      ${mainHtml}
      ${itemHtml}
    </div>
  </div>`;
}

/**
 * QI Addons text marquee (`qi_addons_for_elementor_text_marquee`).
 * Matches qi-addons-for-elementor text-marquee default template: two copies
 * of the repeater items (original + copy) animated in CSS.
 */
function renderQiTextMarquee(settings: Record<string, unknown>): string {
  const layout = (settings.layout as string) || 'default';
  const items = (settings.children as Array<{ item_text?: string; _id?: string }>) || [];
  const separatorIcon = settings.separator_icon;
  const duration = ((settings.duration as number)) ?? 12;
  const reverse = (settings.reverse_direction as string) === 'yes';
  const color = (settings.color as string) || 'inherit';
  const iconColor = (settings.icon_color as string) || color;
  const spaceBetween = ((settings.space_between_items as { size?: number })?.size) || '';

  if (items.length === 0) return `<div class="qodef-qi-text-marquee qodef-layout--${esc(layout)}"><div class="qodef-m-content"></div></div>`;

  const separator = separatorIcon ? `<span class="qodef-e-icon-holder" style="color:${iconColor};font-size:${dimVal(settings.icon_size) || '18px'};">${renderIconEl(separatorIcon)}</span>` : '';

  const buildText = () => items.map(item => {
    const repeaterId = item._id ? ` elementor-repeater-item-${esc(item._id)}` : '';
    const space = spaceBetween ? ` style="margin-right:${spaceBetween}px;"` : '';
    return `<span class="qodef-m-text-item${repeaterId}"${space}>${item.item_text || ''}</span>${separator}`;
  }).join('');

  const marqueeStyle = `animation-duration:${duration}s;${reverse ? 'animation-direction:reverse;' : ''}color:${color};`;

  return `<div class="qodef-qi-text-marquee qodef-layout--${esc(layout)}" style="overflow:hidden;white-space:nowrap;">
    <div class="qodef-m-content" style="${marqueeStyle}">
      <div class="qodef-m-text qodef-text--original">${buildText()}</div>
      <div class="qodef-m-text qodef-text--copy" aria-hidden="true">${buildText()}</div>
    </div>
  </div>`;
}

/**
 * Jeg Elementor Kit testimonials (`jkit_testimonials`).
 * Matches jeg-elementor-kit class/elements/views/class-testimonials-view.php
 * build_content(): a testimonials-list / testimonials-track of testimonial-item
 * cards with profile image, rating stars and review.
 */
function renderJkitTestimonials(settings: Record<string, unknown>, resolvedStyles: ResolvedStyles): string {
  const list = (settings.sg_testimonials_list as Array<Record<string, unknown>>) || [];
  if (list.length === 0) return `<div class="jeg-elementor-kit jkit-testimonials"><div class="testimonials-list"></div></div>`;

  const layout = (settings.sg_layout_testimonial_choose as string) || 'style-1';
  const arrowPosition = (settings.sg_setting_arrow_position as string) || 'bottom-right';
  const quotePosition = (settings.st_quote_override_position as string) === 'yes' ? 'quote-override' : '';
  const fixHeight = (settings.st_wrapper_fix_height as string) === 'yes' ? 'fix-height' : '';
  const hoverDirection = (settings.st_layout_hover_direction as string) || 'top';
  const showQuote = (settings.sg_setting_quote as string) === 'yes';
  const quoteIcon = renderIconEl(settings.sg_setting_quote_icon);
  const showRating = (settings.sg_setting_rating as string) === 'yes';
  const imageSize = ((settings.sg_testimonials_image_size_imagesize_size as { size?: number })?.size) || 60;
  const layoutBg = resolveSetting(settings, 'st_content_wrapper_background_background_color', resolvedStyles) || '#f9fafb';

  const cards = list.map((item) => {
    const name = (item.sg_testimonials_list_client_name as string) || '';
    const designation = (item.sg_testimonials_list_designation as string) || '';
    const review = (item.sg_testimonials_list_review as string) || '';
    const avatar = item.sg_testimonials_list_client_avatar as { url?: string } | undefined;
    const id = item._id ? ` elementor-repeater-item-${esc(String(item._id))}` : '';
    const rating = ((item.sg_testimonials_list_rating as { size?: number })?.size) ?? 0;

    let stars = '';
    if (showRating) {
      stars = '<ul class="rating-stars" style="list-style:none;display:flex;gap:2px;padding:0;margin:8px 0;">';
      for (let i = 0; i < 5; i++) {
        const filled = i < Math.round(rating);
        stars += `<li style="color:${filled ? '#f0ad4e' : '#d1d5db'};">&#9733;</li>`;
      }
      stars += '</ul>';
    }

    const iconContent = showQuote && quoteIcon ? `<div class="icon-content">${quoteIcon}</div>` : '';
    const bio = `<div class="comment-bio">
      ${avatar?.url ? `<div class="profile-image"><img src="${esc(avatar.url)}" alt="${esc(name)}" loading="lazy" style="width:${imageSize}px;height:${imageSize}px;border-radius:50%;object-fit:cover;"${imgFallbackAttr()} /></div>` : ''}
      ${stars}
      <span class="profile-info">
        <strong class="profile-name">${esc(name)}</strong>
        <p class="profile-des">${esc(designation)}</p>
      </span>
    </div>`;
    const comment = `<div class="comment-content"><p>${esc(review)}</p></div>`;
    const content = quotePosition ? iconContent + bio + comment : bio + `<div class="comment-content">${iconContent}${esc(review) ? comment : ''}</div>`;

    return `<div class="testimonial-item${fixHeight ? ' ' + fixHeight : ''}${id}">
      <div class="testimonial-box" style="background-color:${layoutBg};">
        <div class="testimonial-slider hover-from-${esc(hoverDirection)}">
          ${content}
        </div>
      </div>
    </div>`;
  }).join('');

  return `<div class="jeg-elementor-kit jkit-testimonials arrow-${esc(arrowPosition)} ${esc(layout)}${quotePosition ? ' ' + quotePosition : ''}">
    <div class="testimonials-list">
      <div class="testimonials-track">${cards}</div>
    </div>
  </div>`;
}

/**
 * Jeg Elementor Kit client logo carousel (`jkit_client_logo`).
 * Matches jeg-elementor-kit class/elements/views/class-client-logo-view.php
 * build_content(): a client-list / client-track of logo items with optional
 * hover image and link.
 */
function renderJkitClientLogo(settings: Record<string, unknown>): string {
  const list = (settings.sg_logo_list as Array<Record<string, unknown>>) || [];
  if (list.length === 0) return `<div class="jeg-elementor-kit jkit-client-logo"><div class="client-list"></div></div>`;

  const arrowPosition = (settings.sg_setting_arrow_position as string) || 'bottom-right';

  const items = list.map((item) => {
    const title = (item.sg_logo_list_title as string) || '';
    const image = item.sg_logo_list_image as { url?: string } | undefined;
    const hoverEnable = (item.sg_logo_list_hover_enable as string) === 'yes';
    const hoverImage = item.sg_logo_list_hover_logo as { url?: string } | undefined;
    const linkEnable = (item.sg_logo_list_link_enable as string) === 'yes';
    const link = ((item.sg_logo_list_link as { url?: string })?.url) || '';
    if (!image?.url && !hoverImage?.url) return '';

    const mainImg = image?.url ? `<img class="main-image" src="${esc(image.url)}" alt="${esc(title)}" loading="lazy"${imgFallbackAttr()} />` : '';
    const hoverImg = hoverEnable && hoverImage?.url ? `<img class="hover-image" src="${esc(hoverImage.url)}" alt="${esc(title)}" loading="lazy"${imgFallbackAttr()} />` : '';
    const contentImage = `<div class="content-image">${mainImg}${hoverImg}</div>`;
    const content = linkEnable && link
      ? `<a href="${esc(link)}" class="client-logo-link" style="display:block;">${contentImage}</a>`
      : contentImage;

    return `<div class="client-slider item${hoverImg ? ' hover-enable' : ''}">
      <div class="image-list">${content}</div>
    </div>`;
  }).join('');

  return `<div class="jeg-elementor-kit jkit-client-logo arrow-${esc(arrowPosition)}">
    <div class="client-list"><div class="client-track">${items}</div></div>
  </div>`;
}

/**
 * Jeg Elementor Kit heading (`jkit_heading`).
 * The title supports the `{{focused}}` highlight syntax (as does
 * ElementsKit), with the highlighted span taking the kit's focused color.
 */
function renderJkitHeading(settings: Record<string, unknown>, resolvedStyles: ResolvedStyles): string {
  const titleText = (settings.sg_title_text as string) || '';
  const titleTag = (settings.sg_title_tag as string) || 'h2';
  const align = (settings.st_general_alignment_responsive as string) || (settings.st_general_alignment as string) || 'left';
  const titleColor = resolveSetting(settings, 'st_title_color_responsive', resolvedStyles) || resolveSetting(settings, 'st_title_color', resolvedStyles) || 'inherit';
  const focusedColor = resolveSetting(settings, 'st_focused_color_color', resolvedStyles)
    || resolveSetting(settings, 'st_focused_gradient_color_background_color', resolvedStyles)
    || titleColor;

  let title: string;
  if (titleText) {
    title = String(titleText).replace(/\{\{([^}]+)\}\}/g, (_, m) =>
      `<span class="focused-text" style="color:${focusedColor};">${esc(m)}</span>`);
  } else {
    const before = (settings.sg_title_before as string) || '';
    const focused = (settings.sg_title_focused as string) || '';
    const after = (settings.sg_title_after as string) || '';
    title = `${esc(before)}${focused ? `<span class="focused-text" style="color:${focusedColor};">${esc(focused)}</span>` : ''}${esc(after)}`;
  }

  const subtitle = (settings.sg_subtitle_heading as string) || '';
  const showSeparator = (settings.sg_separator_enable as string) === 'yes';
  const separator = showSeparator
    ? `<div class="heading-separator" style="width:80px;height:3px;background:${focusedColor};margin:0 auto 12px;"></div>`
    : '';
  return `<div class="jeg-elementor-kit jkit-heading" style="text-align:${esc(align)};">
    <div class="heading-title-wrapper">
      <${titleTag} class="heading-title" style="color:${titleColor};margin:0;${subtitle ? 'margin-bottom:8px;' : ''}">${title}</${titleTag}>
    </div>
    ${separator}
    ${subtitle ? `<p class="heading-subtitle" style="margin:0;font-size:1rem;">${esc(subtitle)}</p>` : ''}
  </div>`;
}

/**
 * Jeg Elementor Kit accordion (`jkit_accordion`). Items live under
 * `sg_accordion_list` with title/content fields.
 */
function renderJkitAccordion(settings: Record<string, unknown>): string {
  const items = (settings.sg_accordion_list as Array<{ sg_accordion_list_title?: string; sg_accordion_list_content?: string; _id?: string }>) || [];
  if (items.length === 0) return `<div class="jeg-elementor-kit jkit-accordion"></div>`;
  const body = items.map((item, i) =>
    `<div class="accordion-item elementor-repeater-item-${esc(item._id || String(i))}">
      <div class="accordion-item-header" data-tab="${i}" style="padding:16px;border-bottom:1px solid #e5e7eb;cursor:pointer;font-weight:600;display:flex;justify-content:space-between;align-items:center;">
        <span>${esc(item.sg_accordion_list_title || `Item ${i + 1}`)}</span>
        <span style="font-size:0.8rem;opacity:0.6;">${i === 0 ? 'âˆ’' : '+'}</span>
      </div>
      <div class="accordion-item-body" style="padding:16px;display:${i === 0 ? 'block' : 'none'};">${item.sg_accordion_list_content || ''}</div>
    </div>`).join('');
  return `<div class="jeg-elementor-kit jkit-accordion" style="border:1px solid #e5e7eb;border-radius:8px;overflow:hidden;">${body}</div>`;
}

/**
 * Jeg Elementor Kit video button (`jkit_video_button`): a circular play
 * button that opens the linked video in a new tab.
 */
function renderJkitVideoButton(settings: Record<string, unknown>): string {
  const title = (settings.sg_video_button_title as string) || '';
  const videoUrl = (settings.sg_video_url as string) || '';
  const align = (settings.st_general_alignment_responsive as string) || (settings.st_general_alignment as string) || 'center';
  const size = ((settings.st_button_width_responsive as { size?: number })?.size) || ((settings.st_button_width as { size?: number })?.size) || 80;
  const iconSize = ((settings.st_button_icon_size_responsive as { size?: number })?.size) || 32;
  const icon = renderIconEl(settings.sg_video_button_icon) || 'â–¶';
  const btn = `<span class="video-button-icon-wrap" style="width:${size}px;height:${size}px;border-radius:50%;background:#fff;color:#000;display:inline-flex;align-items:center;justify-content:center;font-size:${iconSize}px;box-shadow:0 4px 20px rgba(0,0,0,0.25);line-height:1;">${icon}</span>`;
  return `<div class="jeg-elementor-kit jkit-video-button" style="text-align:${esc(align)};">
    ${videoUrl
      ? `<a href="${esc(videoUrl)}" target="_blank" rel="noopener" style="display:inline-flex;flex-direction:column;align-items:center;gap:12px;text-decoration:none;color:inherit;">${btn}${title ? `<span class="video-button-title">${esc(title)}</span>` : ''}</a>`
      : btn}
  </div>`;
}

/**
 * Jeg Elementor Kit team member (`jkit_team`): image, name, position,
 * description and social icon row.
 */
function renderJkitTeam(settings: Record<string, unknown>, resolvedStyles: ResolvedStyles): string {
  const image = settings.sg_member_image as { url?: string; alt?: string } | undefined;
  const name = (settings.sg_member_name as string) || '';
  const position = (settings.sg_member_position as string) || '';
  const description = (settings.sg_member_description as string) || '';
  const socials = (settings.sg_social_icon as Array<{ sg_social_icon?: { value?: string; library?: string }; sg_social_link?: { url?: string } }>) || [];
  const nameColor = resolveSetting(settings, 'st_member_name_color', resolvedStyles) || 'inherit';
  const posColor = resolveSetting(settings, 'st_member_position_color', resolvedStyles) || '#999';
  const socialHtml = socials.map(s => {
    const icon = renderIconEl(s.sg_social_icon);
    if (!icon) return '';
    const link = s.sg_social_link?.url || '#';
    return `<li style="list-style:none;"><a href="${esc(link)}" target="_blank" rel="noopener" style="display:inline-flex;width:36px;height:36px;border-radius:50%;align-items:center;justify-content:center;background:rgba(0,0,0,0.06);color:inherit;text-decoration:none;">${icon}</a></li>`;
  }).join('');
  return `<div class="jeg-elementor-kit jkit-team-member" style="text-align:center;">
    ${image?.url ? `<div class="member-image" style="overflow:hidden;border-radius:12px;"><img src="${esc(image.url)}" alt="${esc(image.alt || name)}" loading="lazy" style="width:100%;display:block;object-fit:cover;"${imgFallbackAttr()} /></div>` : ''}
    <div class="member-content" style="padding:16px 0 0;">
      ${name ? `<h3 class="member-name" style="margin:0 0 4px;font-size:1.25rem;color:${nameColor};">${esc(name)}</h3>` : ''}
      ${position ? `<p class="member-position" style="margin:0 0 8px;font-size:0.9rem;color:${posColor};">${esc(position)}</p>` : ''}
      ${description ? `<p class="member-description" style="margin:0 0 12px;font-size:0.95rem;line-height:1.6;">${esc(description)}</p>` : ''}
      ${socialHtml ? `<ul class="member-socials" style="display:flex;gap:8px;justify-content:center;padding:0;margin:0;">${socialHtml}</ul>` : ''}
    </div>
  </div>`;
}

/**
 * Jeg Elementor Kit search (`jkit_search`): a rounded search input + button.
 */
function renderJkitSearch(settings: Record<string, unknown>): string {
  const placeholder = (settings.sg_search_placeholder as string) || 'Search...';
  const align = (settings.sg_search_alignment_responsive as string) || (settings.sg_search_alignment as string) || 'left';
  return `<div class="jeg-elementor-kit jkit-search" style="text-align:${esc(align)};">
    <form class="jkit-search-form" onsubmit="return false;" style="display:inline-flex;width:100%;max-width:360px;border:1px solid #e5e7eb;border-radius:999px;overflow:hidden;background:#fff;">
      <input type="search" placeholder="${esc(placeholder)}" style="flex:1;border:none;padding:12px 16px;outline:none;font-size:0.95rem;background:transparent;min-width:0;" />
      <button type="submit" aria-label="Search" style="border:none;background:#000;color:#fff;padding:0 18px;cursor:pointer;"><i class="fa fa-search" aria-hidden="true"></i></button>
    </form>
  </div>`;
}

/**
 * Elementor Pro nested accordion (`nested-accordion`). Each `items` entry is
 * the title; the content for item i is its corresponding child element.
 */
function renderNestedAccordion(node: ElementorNode, ctx: RenderContext): string {
  const settings = node.settings || {};
  const resolvedStyles = resolvedStylesFromKit(ctx.kit);
  const items = (settings.items as Array<{ item_title?: string; _id?: string }>) || [];
  const children = node.elements || [];
  if (items.length === 0) return `<div class="e-n-accordion"></div>`;
  const titleColor = resolveSetting(settings, 'normal_title_color', resolvedStyles) || 'inherit';
  const body = items.map((item, i) =>
    `<details class="e-n-accordion-item"${i === 0 ? ' open' : ''}>
      <summary class="e-n-accordion-item-title" style="list-style:none;padding:16px;border-bottom:1px solid rgba(0,0,0,0.1);cursor:pointer;font-weight:600;color:${titleColor};display:flex;justify-content:space-between;align-items:center;">
        <span>${esc(item.item_title || `Item ${i + 1}`)}</span>
      </summary>
      <div class="e-n-accordion-item-content" style="padding:16px;">${children[i] && ctx.renderChild ? ctx.renderChild(children[i]) : ''}</div>
    </details>`).join('');
  return `<div class="e-n-accordion" aria-label="Accordion">${body}</div>`;
}

/**
 * Elementor Pro nested tabs (`nested-tabs`). Each `tabs` entry is the title;
 * the content for tab i is its corresponding child element.
 */
function renderNestedTabs(node: ElementorNode, ctx: RenderContext): string {
  const settings = node.settings || {};
  const tabs = (settings.tabs as Array<{ tab_title?: string; _id?: string }>) || [];
  const children = node.elements || [];
  if (tabs.length === 0) return `<div class="e-n-tabs"></div>`;
  const titleColor = (settings.title_text_color as string) || '#FFFFFF';
  const titles = tabs.map((t, i) =>
    `<button class="e-n-tab-title${i === 0 ? ' e-n-tab-title-active' : ''}" data-tab="${i}" role="tab" style="background:${i === 0 ? 'var(--e-global-color-accent, #61CE70)' : 'rgba(255,255,255,0.12)'};color:${titleColor};border:1px solid rgba(255,255,255,0.3);padding:12px 20px;cursor:pointer;font-weight:600;">${esc(t.tab_title || `Tab ${i + 1}`)}</button>`).join('');
  const contents = tabs.map((t, i) =>
    `<div class="e-n-tab-content${i === 0 ? ' e-n-tab-content-active' : ''}" data-tab="${i}" style="padding:20px;${i !== 0 ? 'display:none;' : ''}">${children[i] && ctx.renderChild ? ctx.renderChild(children[i]) : ''}</div>`).join('');
  return `<div class="e-n-tabs">
    <div class="e-n-tabs-heading" role="tablist" style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:16px;">${titles}</div>
    <div class="e-n-tabs-content">${contents}</div>
  </div>`;
}

/**
 * Header navigation menu (`navigation-menu`). Templates only reference a
 * WordPress menu id, so render a representative inline nav with the requested
 * alignment instead of a broken placeholder.
 */
function renderNavigationMenu(settings: Record<string, unknown>, resolvedStyles: ResolvedStyles): string {
  const align = (settings.navmenu_align as string) || 'left';
  const color = resolveSetting(settings, 'color_menu_item', resolvedStyles) || 'inherit';
  const justify = align === 'justify';
  const items = navItems(settings, ['Home', 'About', 'Services', 'Contact']).map(({ label, href }) =>
    `<a href="${esc(href)}" style="text-decoration:none;color:${color};font-weight:500;">${esc(label)}</a>`).join('');
  return `<div class="jeg-elementor-kit jkit-nav-menu" style="text-align:${justify ? 'center' : esc(align)};">
    <nav class="navigation-menu" aria-label="Menu" style="display:inline-flex;flex-wrap:wrap;gap:24px;">${items}</nav>
  </div>`;
}

/**
 * MetForm form fields (`mf-*`) rendered standalone when they appear outside a
 * `metform` wrapper widget. Covers the input types MetForm ships: text, email,
 * textarea, telephone, select, radio, checkbox, date, time, number, url, file,
 * GDPR consent, captcha and more.
 */
function renderMetFormField(widgetType: string, settings: Record<string, unknown>, resolvedStyles: ResolvedStyles): string {
  const label = (settings.mf_input_label as string) || '';
  const placeholder = (settings.mf_input_placeholder as string) || '';
  const labelColor = resolveSetting(settings, 'mf_input_label_color', resolvedStyles) || 'inherit';
  const borderColor = resolveSetting(settings, 'mf_input_border_color', resolvedStyles) || '#d3d3d3';
  const borderWidth = dimStr(settings.mf_input_border_width);
  const bgColor = resolveSetting(settings, 'mf_input_background_color', resolvedStyles) || '#fff';
  const color = resolveSetting(settings, 'mf_input_color', resolvedStyles) || 'inherit';
  const radius = dimStr(settings.mf_input_border_radius) || '3px';
  const padding = dimStr(settings.mf_input_padding) || '12px';
  const inputStyle = `padding:${padding};border:${borderWidth || '1px'} solid ${borderColor};border-radius:${radius};background:${bgColor};color:${color};width:100%;box-sizing:border-box;`;
  const labelHtml = label ? `<label style="display:block;margin:0 0 6px;font-weight:500;color:${labelColor};">${esc(label)}</label>` : '';
  const wrapper = (inner: string) => `<div class="mf-input-wrapper" style="margin-bottom:12px;">${labelHtml}${inner}</div>`;
  const required = (settings.mf_input_required as string) === 'yes';
  const requiredAttr = required ? ' required' : '';

  switch (widgetType) {
    case 'mf-text':
    case 'mf-mobile':
    case 'mf-captcha':
    case 'mf-hidden':
      return wrapper(`<input type="text" name="${esc((settings.mf_input_name as string) || widgetType)}" placeholder="${esc(placeholder)}" style="${inputStyle}"${requiredAttr} />`);
    case 'mf-email':
      return wrapper(`<input type="email" name="${esc((settings.mf_input_name as string) || widgetType)}" placeholder="${esc(placeholder)}" style="${inputStyle}"${requiredAttr} />`);
    case 'mf-telephone':
      return wrapper(`<input type="tel" name="${esc((settings.mf_input_name as string) || widgetType)}" placeholder="${esc(placeholder)}" style="${inputStyle}"${requiredAttr} />`);
    case 'mf-url':
      return wrapper(`<input type="url" name="${esc((settings.mf_input_name as string) || widgetType)}" placeholder="${esc(placeholder)}" style="${inputStyle}"${requiredAttr} />`);
    case 'mf-number':
      return wrapper(`<input type="number" name="${esc((settings.mf_input_name as string) || widgetType)}" placeholder="${esc(placeholder)}" style="${inputStyle}"${requiredAttr} />`);
    case 'mf-date':
      return wrapper(`<input type="text" name="${esc((settings.mf_input_name as string) || widgetType)}" placeholder="${esc(placeholder) || 'mm/dd/yyyy'}" style="${inputStyle}"${requiredAttr} />`);
    case 'mf-time':
      return wrapper(`<input type="text" name="${esc((settings.mf_input_name as string) || widgetType)}" placeholder="${esc(placeholder) || 'HH:MM'}" style="${inputStyle}"${requiredAttr} />`);
    case 'mf-textarea':
      return wrapper(`<textarea name="${esc((settings.mf_input_name as string) || widgetType)}" placeholder="${esc(placeholder)}" style="${inputStyle}min-height:100px;resize:vertical;"${requiredAttr}></textarea>`);
    case 'mf-select':
    case 'mf-multi-select': {
      const options = (settings.mf_input_list as Array<{ mf_input_option_text?: string; mf_input_option_value?: string }>) || [];
      const opts = options.map(o => `<option value="${esc(o.mf_input_option_value || '')}">${esc(o.mf_input_option_text || '')}</option>`).join('');
      const multiple = widgetType === 'mf-multi-select' ? ' multiple' : '';
      return wrapper(`<select name="${esc((settings.mf_input_name as string) || widgetType)}" style="${inputStyle}"${multiple}${requiredAttr}>${placeholder ? `<option value="" disabled selected>${esc(placeholder)}</option>` : ''}${opts}</select>`);
    }
    case 'mf-radio':
    case 'mf-checkbox': {
      const options = (settings.mf_input_list as Array<{ mf_input_option_text?: string; mf_input_option_value?: string }>) || [];
      const type = widgetType === 'mf-radio' ? 'radio' : 'checkbox';
      const optionColor = resolveSetting(settings, 'mf_input_option_color', resolvedStyles) || color;
      const radios = options.map(o =>
        `<label style="display:flex;align-items:flex-start;gap:8px;margin:0 0 8px;color:${optionColor};font-size:0.95rem;cursor:pointer;">
          <input type="${type}" name="${esc((settings.mf_input_name as string) || widgetType)}" value="${esc(o.mf_input_option_value || '')}" style="margin-top:3px;"${requiredAttr} />
          <span>${esc(o.mf_input_option_text || '')}</span>
        </label>`).join('');
      return wrapper(`<div>${radios || esc(placeholder)}</div>`);
    }
    case 'mf-file-upload':
      return wrapper(`<input type="file" name="${esc((settings.mf_input_name as string) || widgetType)}" style="${inputStyle}"${requiredAttr} />`);
    case 'mf-gdpr-consent':
      return wrapper(`<label style="display:flex;align-items:flex-start;gap:8px;font-size:0.9rem;color:${labelColor};cursor:pointer;"><input type="checkbox" name="${esc((settings.mf_input_name as string) || widgetType)}" style="margin-top:3px;"${requiredAttr} /><span>${esc(placeholder || 'I consent to the processing of my data.')}</span></label>`);
    case 'mf-recaptcha':
      return `<div class="mf-recaptcha" style="display:flex;align-items:center;gap:10px;margin-bottom:12px;padding:12px;border:1px solid ${borderColor};border-radius:${radius};background:${bgColor};"><input type="checkbox" style="width:18px;height:18px;" /><span style="color:${color};font-size:0.9rem;">I\'m not a robot</span></div>`;
    case 'mf-range':
      return wrapper(`<input type="range" name="${esc((settings.mf_input_name as string) || widgetType)}" style="width:100%;"${requiredAttr} />`);
    case 'mf-switch':
      return wrapper(`<input type="checkbox" name="${esc((settings.mf_input_name as string) || widgetType)}" style="width:20px;height:20px;"${requiredAttr} />`);
    case 'mf-rating':
      return wrapper(`<div style="display:flex;gap:4px;">${Array.from({ length: 5 }, (_, i) => '<span style="color:#f0ad4e;font-size:1.4rem;">&#9733;</span>').join('')}</div>`);
    case 'mf-signature':
      return wrapper(`<div style="${inputStyle}min-height:120px;background:#fff;"></div>`);
    case 'mf-color-picker':
      return wrapper(`<input type="color" name="${esc((settings.mf_input_name as string) || widgetType)}" style="width:60px;height:40px;border:none;background:transparent;"${requiredAttr} />`);
    case 'mf-listing-fname':
      return wrapper(`<input type="text" name="${esc((settings.mf_input_name as string) || widgetType)}" placeholder="${esc(placeholder) || 'First Name'}" style="${inputStyle}"${requiredAttr} />`);
    case 'mf-listing-lname':
      return wrapper(`<input type="text" name="${esc((settings.mf_input_name as string) || widgetType)}" placeholder="${esc(placeholder) || 'Last Name'}" style="${inputStyle}"${requiredAttr} />`);
    case 'mf-listing-optin':
      return wrapper(`<label style="display:flex;align-items:flex-start;gap:8px;font-size:0.9rem;color:${labelColor};cursor:pointer;"><input type="checkbox" style="margin-top:3px;"${requiredAttr} /><span>${esc(placeholder || 'Subscribe to our newsletter')}</span></label>`);
    case 'mf-summary':
      return wrapper(`<div style="${inputStyle}min-height:60px;background:${bgColor};color:${color};font-size:0.85rem;">Order Summary</div>`);
    case 'mf-calculation':
      return wrapper(`<input type="text" placeholder="${esc(placeholder)}" style="${inputStyle}" disabled />`);
    case 'mf-button': {
      const text = (settings.mf_btn_text as string) || 'Submit';
      const btnBg = resolveSetting(settings, 'mf_btn_bg_color_color', resolvedStyles) || resolveSetting(settings, 'mf_btn_bg_color_group_color', resolvedStyles) || '#000';
      const btnColor = resolveSetting(settings, 'mf_btn_text_color', resolvedStyles) || '#fff';
      const btnAlign = (settings.mf_btn_align as string) || 'left';
      const btnRadius = dimStr(settings.mf_btn_border_radius) || '3px';
      const btnPadding = dimStr(settings.mf_btn_padding) || '12px 32px';
      return `<div class="mf-btn-wrapper" style="text-align:${esc(btnAlign)};margin-top:8px;"><button type="submit" style="background:${btnBg};color:${btnColor};border:none;padding:${btnPadding};border-radius:${btnRadius};cursor:pointer;font-weight:600;">${esc(text)}</button></div>`;
    }
    default:
      // Generic fallback for any other mf-* field.
      return wrapper(`<input type="text" name="${esc((settings.mf_input_name as string) || widgetType)}" placeholder="${esc(placeholder)}" style="${inputStyle}"${requiredAttr} />`);
  }
}

function renderAccordion(settings: Record<string, unknown>): string {
  const items = (settings.tabs as Array<{ tab_title?: string; tab_content?: string; _id?: string }>) || [];
  if (items.length === 0) return '';
  const accordionItems = items.map((item, i) => {
    const title = item.tab_title || `Tab ${i + 1}`;
    const content = item.tab_content || '';
    return `<div class="elementor-accordion-item">
      <div class="elementor-tab-title" data-tab="${i}">
        <a class="elementor-accordion-title" tabindex="0">${esc(title)}</a>
      </div>
      <div class="elementor-tab-content elementor-clearfix" data-tab="${i}" style="display:${i === 0 ? 'block' : 'none'}">
        ${content}
      </div>
    </div>`;
  }).join('');
  return `<div class="elementor-accordion" role="tablist">${accordionItems}</div>`;
}

function renderCountdownTimer(settings: Record<string, unknown>): string {
  const date = (settings.due_date as string) || '';
  const labels = (settings.label_text as Record<string, string>) || { days: 'Days', hours: 'Hours', minutes: 'Minutes', seconds: 'Seconds' };
  if (!date) return `<div class="elementor-countdown-wrapper" style="padding:20px;text-align:center;color:#999;">[Countdown Timer]</div>`;
  return `<div class="elementor-countdown-wrapper" data-date="${esc(date)}" style="display:flex;gap:20px;justify-content:center;flex-wrap:wrap;">
    <div class="elementor-countdown-item"><span class="elementor-countdown-number">00</span><span class="elementor-countdown-label">${esc(labels.days || 'Days')}</span></div>
    <div class="elementor-countdown-item"><span class="elementor-countdown-number">00</span><span class="elementor-countdown-label">${esc(labels.hours || 'Hours')}</span></div>
    <div class="elementor-countdown-item"><span class="elementor-countdown-number">00</span><span class="elementor-countdown-label">${esc(labels.minutes || 'Minutes')}</span></div>
    <div class="elementor-countdown-item"><span class="elementor-countdown-number">00</span><span class="elementor-countdown-label">${esc(labels.seconds || 'Seconds')}</span></div>
  </div>`;
}

function renderPosts(settings: Record<string, unknown>): string {
  const number = (settings.posts_count as number) ?? 3;
  const title = (settings.post_title as string) || '';
  const cols = (settings.columns as number) ?? 3;
  const dummyPosts = Array.from({ length: Math.min(number, 6) }, (_, i) => ({
    title: `${title || 'Post'} ${i + 1}`,
    excerpt: 'A short summary of this article will appear here.',
  }));
  const items = dummyPosts.map(post =>
    `<div class="elementor-post" style="border:1px solid #eee;border-radius:8px;overflow:hidden;">
      <div style="height:150px;background:#e2e8f0;"></div>
      <div style="padding:16px;">
        <h3 style="margin:0 0 8px;font-size:1.1rem;color:inherit;">${esc(post.title)}</h3>
        <p style="margin:0;color:inherit;font-size:0.9rem;opacity:0.75;">${esc(post.excerpt)}</p>
      </div>
    </div>`
  ).join('');
  return `<div class="elementor-posts-container elementor-posts" style="display:grid;grid-template-columns:repeat(${Math.min(cols, 3)}, 1fr);gap:20px;">${items}</div>`;
}

function renderCallToAction(settings: Record<string, unknown>, resolvedStyles: ResolvedStyles): string {
  const title = (settings.title as string) || '';
  const description = (settings.description as string) || '';
  const btnText = (settings.button_text as string) || 'Learn More';
  const btnLink = ((settings.link as { url?: string })?.url) || '#';
  const bgColor = resolveColor(settings.background_color, resolvedStyles, '#3B82F6');
  const titleTypo = buildTypoStyle(settings, resolvedStyles);
  const hoverAttr = settings.background_hover_color ? ` data-sf-hover-bg="${settings.background_hover_color}" data-sf-normal-bg="${bgColor}" onmouseover="if(this.dataset.sfHoverBg)this.style.background=this.dataset.sfHoverBg" onmouseout="if(this.dataset.sfNormalBg)this.style.background=this.dataset.sfNormalBg"` : '';
  return `<div class="elementor-cta" style="background-color:${bgColor};border-radius:8px;padding:40px;text-align:center;color:#fff;"${hoverAttr}>
    <h2 class="elementor-cta__title" style="margin:0 0 12px;${titleTypo}">${esc(title)}</h2>
    <p class="elementor-cta__description" style="margin:0 0 20px;">${esc(description)}</p>
    <a href="${esc(btnLink)}" class="elementor-button" style="background-color:#fff;color:#333;">${esc(btnText)}</a>
  </div>`;
}

function renderBlockquote(settings: Record<string, unknown>): string {
  const content = (settings.block_content as string) || (settings.content as string) || '';
  const author = (settings.author as string) || '';
  return `<blockquote class="elementor-blockquote">
    <p class="elementor-blockquote__content" style="font-style:italic;font-size:1.1rem;line-height:1.6;margin:0 0 12px;">${esc(content)}</p>
    ${author ? `<footer class="elementor-blockquote__author" style="font-weight:600;">â€” ${esc(author)}</footer>` : ''}
  </blockquote>`;
}

function renderGoogleMaps(settings: Record<string, unknown>): string {
  const address = encodeURIComponent(String(settings.address || ''));
  const zoom = ((settings.zoom as { size?: number })?.size) || 10;
  if (!address) return `<div class="elementor-custom-embed" style="padding:40px;text-align:center;color:#999;">[Google Maps - no address]</div>`;
  return `<div class="elementor-custom-embed">
    <iframe frameborder="0" scrolling="no" marginheight="0" marginwidth="0"
      src="https://maps.google.com/maps?q=${address}&t=m&z=${zoom}&output=embed&iwloc=near"
      title="${esc(settings.address as string)}" aria-label="${esc(settings.address as string)}"
      style="width:100%;height:300px;"></iframe>
  </div>`;
}

function renderForm(settings: Record<string, unknown>): string {
  const formName = (settings.form_name as string) || '';
  return `<div class="elementor-form-wrapper">
    ${formName ? `<h3 style="margin:0 0 16px;">${esc(formName)}</h3>` : ''}
    <form class="elementor-form" style="display:flex;flex-direction:column;gap:12px;">
      <input type="text" placeholder="Name" style="padding:12px;border:1px solid #d3d3d3;border-radius:3px;" />
      <input type="email" placeholder="Email" style="padding:12px;border:1px solid #d3d3d3;border-radius:3px;" />
      <textarea placeholder="Message" style="padding:12px;border:1px solid #d3d3d3;border-radius:3px;min-height:100px;"></textarea>
      <button type="submit" class="elementor-button">Submit</button>
    </form>
  </div>`;
}

function renderSlides(settings: Record<string, unknown>, resolvedStyles: ResolvedStyles): string {
  const slides = (settings.slides as Array<{ heading?: string; description?: string; button_text?: string; link?: { url?: string }; link_click?: string; _id?: string; background_image?: { url?: string }; background_color?: string; background_size?: string; background_ken_burns?: string; zoom_direction?: string; horizontal_position?: string; vertical_position?: string; background_overlay?: string; background_overlay_color?: string; text_align?: string }>) || [];
  if (slides.length === 0) return `<div class="elementor-swiper"><div class="elementor-slides-wrapper elementor-main-swiper" style="padding:80px;text-align:center;background:#1a1a1a;color:#fff;">[Slideshow]</div></div>`;

  // Widget-level slideshow settings â€” keys and defaults mirror the Elementor
  // Pro "Slides" widget (modules/slides/widgets/slides.php).
  const height = dimVal(settings.slides_height) || '400px';
  const textAlign = (settings.slides_text_align as string) || 'center';
  const hPos = (settings.slides_horizontal_position as string) || 'center';
  const vPos = (settings.slides_vertical_position as string) || 'middle';
  const contentMaxWidth = dimStr(settings.content_max_width) || '66%';
  const slidesPadding = dimStr(settings.slides_padding);
  const headingColor = (settings.heading_color as string) || '';
  const descColor = (settings.description_color as string) || '';
  const headingTypo = buildPrefixedTypoStyle(settings, 'heading_typography', resolvedStyles);
  const descTypo = buildPrefixedTypoStyle(settings, 'description_typography', resolvedStyles);
  const buttonSize = (settings.button_size as string) || 'sm';
  const titleTag = (settings.slides_title_tag as string) || 'div';
  const descTag = (settings.slides_description_tag as string) || 'div';
  const arrowsColor = (settings.arrows_color as string) || '';
  const dotsColor = (settings.dots_color as string) || '';
  const arrowsPos = (settings.arrows_position as string) || 'inside';
  const dotsPos = (settings.dots_position as string) || 'inside';
  const navigation = (settings.navigation as string) || 'both';
  const showArrows = navigation === 'arrows' || navigation === 'both';
  const showDots = navigation === 'dots' || navigation === 'both';
  const alignItems = vPos === 'top' ? 'flex-start' : vPos === 'bottom' ? 'flex-end' : 'center';
  const contentAlign = hPos === 'left' ? 'margin-right:auto;' : hPos === 'right' ? 'margin-left:auto;' : 'margin:0 auto;';

  const items = slides.map((slide, i) => {
    const bg = slide.background_image?.url || '';
    const bgSize = slide.background_size || 'cover';
    const hp = slide.horizontal_position || '';
    const vp = slide.vertical_position || '';
    const bgPos = hp && vp ? `${hp} ${vp}` : 'center center';
    const kenBurns = slide.background_ken_burns ? ` elementor-ken-burns elementor-ken-burns--${slide.zoom_direction || 'in'}` : '';
    // Overlay and background live on dedicated layers, exactly like Elementor:
    // .swiper-slide-bg (role="img") + .elementor-background-overlay.
    const bgLayerStyle = bg
      ? `background-image:url(${esc(bg)});background-size:${bgSize};background-position:${bgPos};`
      : `background-color:${slide.background_color || '#bbbbbb'};`;
    const overlay = slide.background_overlay === 'yes' && slide.background_overlay_color ? slide.background_overlay_color : '';
    const slideTextAlign = slide.text_align || textAlign;
    const slideVAlign = hp && vp
      ? (vp === 'top' ? 'flex-start' : vp === 'bottom' ? 'flex-end' : 'center')
      : alignItems;
    // When the whole slide links, .swiper-slide-inner becomes the anchor.
    const hasLink = !!(slide.link?.url);
    const linkOnSlide = hasLink && slide.link_click !== 'button';
    const innerTag = linkOnSlide ? 'a' : 'div';
    const innerAttrs = linkOnSlide ? ` href="${esc(slide.link!.url)}"` : '';
    const buttonTag = hasLink && slide.link_click === 'button' ? 'a' : 'div';
    const buttonAttrs = hasLink && slide.link_click === 'button' ? ` href="${esc(slide.link!.url)}"` : '';
    return `<div class="elementor-repeater-item-${esc(slide._id || i)} swiper-slide${i === 0 ? ' sf-active' : ''}" role="group" aria-roledescription="slide" data-slide="${i}" style="height:${height};">
      <div class="swiper-slide-bg${kenBurns}" role="img" style="${bgLayerStyle}"></div>
      ${overlay ? `<div class="elementor-background-overlay" style="background-color:${overlay};"></div>` : ''}
      <${innerTag} class="swiper-slide-inner"${innerAttrs} style="align-items:${slideVAlign};text-align:${slideTextAlign};${slidesPadding ? `padding:${slidesPadding};` : ''}">
        <div class="swiper-slide-contents" style="max-width:${contentMaxWidth};${contentAlign}">
          ${slide.heading ? `<${titleTag} class="elementor-slide-heading" style="color:${headingColor};${headingTypo}">${esc(slide.heading)}</${titleTag}>` : ''}
          ${slide.description ? `<${descTag} class="elementor-slide-description" style="color:${descColor};${descTypo}">${slide.description}</${descTag}>` : ''}
          ${slide.button_text ? `<${buttonTag} class="elementor-button elementor-slide-button elementor-size-${buttonSize}"${buttonAttrs} style="display:inline-block;">${esc(slide.button_text)}</${buttonTag}>` : ''}
        </div>
      </${innerTag}>
    </div>`;
  }).join('');
  const bullets = slides.map((_, i) =>
    `<span class="swiper-pagination-bullet${i === 0 ? ' swiper-pagination-bullet-active' : ''}" role="button" tabindex="0" aria-label="Go to slide ${i + 1}" data-slide="${i}"></span>`
  ).join('');
  const vars = [
    arrowsColor ? `--sf-arrow-color:${arrowsColor}` : '',
    dotsColor ? `--sf-dots-color:${dotsColor}` : '',
  ].filter(Boolean).join(';');
  const wrapperCls = [
    'elementor-slides-wrapper',
    'elementor-main-swiper',
    'sf-carousel',
    arrowsPos === 'outside' ? 'sf-arrows-outside' : '',
    dotsPos === 'outside' ? 'sf-dots-outside' : '',
  ].filter(Boolean).join(' ');
  const wrapperStyle = vars ? ` style="${vars}"` : '';
  return `<div class="elementor-swiper">
    <div class="${wrapperCls}" role="region" aria-roledescription="carousel" aria-label="${esc((settings.slides_name as string) || 'Slides')}" dir="ltr" data-animation="${esc((settings.content_animation as string) || '')}" data-total="${slides.length}"${settings.autoplay ? ' data-autoplay="1"' : ''}${wrapperStyle}>
      <div class="swiper-wrapper elementor-slides">${items}</div>
      ${slides.length > 1 && showDots ? `<div class="swiper-pagination">${bullets}</div>` : ''}
      ${slides.length > 1 && showArrows ? `<div class="elementor-swiper-button elementor-swiper-button-prev" role="button" tabindex="0" aria-label="Previous slide"><i class="eicon-chevron-left" aria-hidden="true"></i></div>
      <div class="elementor-swiper-button elementor-swiper-button-next" role="button" tabindex="0" aria-label="Next slide"><i class="eicon-chevron-right" aria-hidden="true"></i></div>` : ''}
    </div>
  </div>`;
}

function renderShortcode(settings: Record<string, unknown>): string {
  const form = parseShortcode(settings.shortcode);
  if (form) return `<div class="elementor-shortcode">${renderFormPreview(form)}</div>`;
  return `<div class="elementor-shortcode">${esc(settings.shortcode as string || '')}</div>`;
}

function renderHtmlWidget(settings: Record<string, unknown>): string {
  return String(settings.html || '');
}

function renderMenuAnchor(settings: Record<string, unknown>): string {
  const anchor = (settings.anchor as string) || '';
  return `<div id="${esc(anchor)}" class="elementor-menu-anchor"></div>`;
}

function renderSidebar(settings: Record<string, unknown>): string {
  return `<div class="elementor-sidebar">${esc(settings.sidebar as string || '')}</div>`;
}

function renderMetForm(settings: Record<string, unknown>): string {
  const formId = (settings.mf_form_id as string) || '';
  return `<div class="elementor-metform" style="max-width:500px;margin:0 auto;padding:24px;border:1px solid #e5e7eb;border-radius:8px;">
    <form class="elementor-form" style="display:flex;flex-direction:column;gap:12px;">
      <input type="text" placeholder="Your Name" style="padding:12px;border:1px solid #d3d3d3;border-radius:3px;" />
      <input type="email" placeholder="Your Email" style="padding:12px;border:1px solid #d3d3d3;border-radius:3px;" />
      <textarea placeholder="Your Message" style="padding:12px;border:1px solid #d3d3d3;border-radius:3px;min-height:100px;"></textarea>
      <button type="submit" class="elementor-button elementor-size-md">Send Message</button>
    </form>
    ${formId ? `<p style="margin:8px 0 0;font-size:0.8rem;color:#999;text-align:center;">Form ID: ${esc(formId)}</p>` : ''}
  </div>`;
}

function renderElementsKitTestimonial(settings: Record<string, unknown>, resolvedStyles: ResolvedStyles): string {
  const items = (settings.ekit_testimonial_data as Array<{
    client_name?: string; designation?: string; review?: string;
    client_photo?: { url?: string };
  }>) || [];
  if (items.length === 0) return '';
  const imageSize = ((settings.ekit_testimonial_client_image_size as { size?: number })?.size) ?? 60;
  const radius = dimStr(settings.ekit_testimonial_layout_border_radius) || '24px';
  const padding = dimStr(settings.ekit_testimonial_layout_padding) || '40px';
  const layoutBg = resolveSetting(settings, 'ekit_testimonial_layout_background_color', resolvedStyles) || 'transparent';
  const borderColor = resolveSetting(settings, 'ekit_testimonial_layout_border_color', resolvedStyles) || '';
  const nameColor = resolveSetting(settings, 'ekit_testimonial_client_name_normal_color', resolvedStyles) || 'inherit';
  const descColor = resolveSetting(settings, 'ekit_testimonial_description_color', resolvedStyles) || 'inherit';
  const designColor = resolveSetting(settings, 'ekit_testimonial_designation_normal_color', resolvedStyles) || '#999';
  const cards = items.map(item => {
    const photo = item.client_photo?.url || '';
    const name = item.client_name || '';
    const designation = item.designation || '';
    const review = item.review || '';
    return `<div class="ekit-testimonial-card" style="background-color:${layoutBg};border-radius:${radius};padding:${padding};${borderColor ? `border:1px solid ${borderColor};` : ''}box-shadow:0 2px 12px rgba(0,0,0,0.06);">
      ${photo ? `<div class="ekit-testimonial-photo"><img src="${esc(photo)}" alt="${esc(name)}" loading="lazy" style="width:${imageSize}px;height:${imageSize}px;border-radius:50%;object-fit:cover;margin:0 auto 16px;"${imgFallbackAttr()} /></div>` : ''}
      <blockquote class="ekit-testimonial-review" style="color:${descColor};font-style:italic;margin:0 0 16px;font-size:1.05rem;">${esc(review)}</blockquote>
      ${name ? `<div class="ekit-testimonial-name" style="font-weight:700;color:${nameColor};">${esc(name)}</div>` : ''}
      ${designation ? `<div class="ekit-testimonial-designation" style="font-size:0.9rem;color:${designColor};">${esc(designation)}</div>` : ''}
    </div>`;
  }).join('');
  const cols = (settings.ekit_testimonial_slidetoshow as number) || 3;
  return `<div class="ekit-testimonial-grid" style="display:grid;grid-template-columns:repeat(${Math.min(cols, items.length)},1fr);gap:24px;align-items:stretch;">
    ${cards}
  </div>`;
}

function renderTestimonial(settings: Record<string, unknown>, resolvedStyles: ResolvedStyles): string {
  const content = (settings.testimonial_content as string) || '';
  const name = (settings.testimonial_name as string) || '';
  const job = (settings.testimonial_job as string) || '';
  const image = settings.testimonial_image as { url?: string; alt?: string } | undefined;
  const imageUrl = image?.url || '';
  const nameColor = resolveSetting(settings, 'testimonial_name_color', resolvedStyles) || 'inherit';
  const contentColor = resolveSetting(settings, 'testimonial_content_color', resolvedStyles) || 'inherit';
  const alignment = (settings.testimonial_alignment as string) || 'center';
  let html = `<div class="elementor-testimonial" style="text-align:${alignment}">`;
  if (imageUrl) {
    html += `<div class="elementor-testimonial__image"><img src="${esc(imageUrl)}" alt="${esc(image?.alt || name)}" loading="lazy" style="width:60px;height:60px;border-radius:50%;object-fit:cover;margin:0 auto 12px;"${imgFallbackAttr()} /></div>`;
  }
  html += `<blockquote class="elementor-testimonial__content" style="color:${contentColor};font-style:italic;margin:0 0 12px;font-size:1.05rem;">${esc(content)}</blockquote>`;
  if (name) html += `<cite class="elementor-testimonial__name" style="font-style:normal;font-weight:600;color:${nameColor}">${esc(name)}</cite>`;
  if (job) html += `<span class="elementor-testimonial__job" style="display:block;font-size:0.9rem;color:#999;margin-top:4px;">${esc(job)}</span>`;
  html += '</div>';
  return html;
}

function renderStarRating(settings: Record<string, unknown>, resolvedStyles: ResolvedStyles): string {
  const scale = (settings.rating_scale as number) || 5;
  const rating = (settings.rating as number) || 0;
  const title = (settings.title as string) || '';
  const align = (settings.align as string) || 'left';
  const starColor = resolveColor(settings.stars_color, resolvedStyles, '#f0ad4e');
  const unmarkedColor = resolveColor(settings.stars_unmarked_color, resolvedStyles, '#e2e8f0');
  const titleColor = resolveSetting(settings, 'title_color', resolvedStyles) || 'inherit';
  let stars = '';
  for (let i = 0; i < scale; i++) {
    const filled = i < Math.round(rating);
    stars += `<span class="elementor-star" style="color:${filled ? starColor : unmarkedColor};font-size:1.5rem;">&#9733;</span>`;
  }
  return `<div class="elementor-star-rating" style="text-align:${align}">
    ${title ? `<p class="elementor-star-rating__title" style="color:${titleColor};margin:0 0 8px;font-weight:600;">${esc(title)}</p>` : ''}
    <div class="elementor-star-rating__wrapper">${stars}</div>
  </div>`;
}

function renderRating(settings: Record<string, unknown>, resolvedStyles: ResolvedStyles): string {
  const scale = (settings.rating_scale as number) || 5;
  const rating = (settings.rating as number) || 0;
  const iconColor = resolveColor(settings.icon_color, resolvedStyles, '#f0ad4e');
  const icon = (settings.icon as { value?: string })?.value || 'fa-star';
  let icons = '';
  for (let i = 0; i < scale; i++) {
    const filled = i < Math.round(rating);
    icons += `<i class="fa ${esc(icon)}" style="color:${filled ? iconColor : '#e2e8f0'};font-size:1.5rem;margin:0 2px;" aria-hidden="true"></i>`;
  }
  return `<div class="elementor-rating">${icons}</div>`;
}

function renderTabs(settings: Record<string, unknown>, resolvedStyles: ResolvedStyles): string {
  const items = (settings.tabs as Array<{ tab_title?: string; tab_content?: string; _id?: string }>) || [];
  if (items.length === 0) return '';
  const type = (settings.type as string) || 'horizontal';
  const titleColor = resolveSetting(settings, 'title_color', resolvedStyles) || 'inherit';
  const titles = items.map((item, i) =>
    `<div class="elementor-tab-title elementor-tab-desktop-title${i === 0 ? ' elementor-active' : ''}" data-tab="${i}" style="color:${titleColor}">
      <a style="color:inherit;text-decoration:none;">${esc(item.tab_title || `Tab ${i + 1}`)}</a>
    </div>`
  ).join('');
  const contents = items.map((item, i) =>
    `<div class="elementor-tab-content elementor-clearfix${i === 0 ? ' elementor-active' : ''}" data-tab="${i}"${i !== 0 ? ' style="display:none;"' : ''}>
      ${item.tab_content || ''}
    </div>`
  ).join('');
  return `<div class="elementor-tabs elementor-tabs-${type}">
    <div class="elementor-tabs-wrapper">${titles}</div>
    <div class="elementor-tabs-content-wrapper">${contents}</div>
  </div>`;
}

function renderToggle(settings: Record<string, unknown>): string {
  const items = (settings.tabs as Array<{ tab_title?: string; tab_content?: string; _id?: string }>) || [];
  if (items.length === 0) return '';
  const titleTag = (settings.title_html_tag as string) || 'div';
  const toggleItems = items.map((item, i) => {
    const title = item.tab_title || `Item ${i + 1}`;
    const content = item.tab_content || '';
    return `<div class="elementor-toggle-item">
      <${titleTag} class="elementor-tab-title" data-tab="${i}">
        <a class="elementor-toggle-title" tabindex="0" style="text-decoration:none;color:inherit;">${esc(title)}</a>
      </${titleTag}>
      <div class="elementor-tab-content elementor-clearfix" data-tab="${i}" style="display:${i === 0 ? 'block' : 'none'}">
        ${content}
      </div>
    </div>`;
  }).join('');
  return `<div class="elementor-toggle" role="tablist">${toggleItems}</div>`;
}

function renderAlert(settings: Record<string, unknown>, resolvedStyles: ResolvedStyles): string {
  const type = (settings.alert_type as string) || 'info';
  const title = (settings.alert_title as string) || '';
  const description = (settings.alert_description as string) || '';
  const showDismiss = (settings.show_dismiss as string) !== 'no';
  const titleColor = resolveSetting(settings, 'title_color', resolvedStyles) || 'inherit';
  const descColor = resolveSetting(settings, 'description_color', resolvedStyles) || 'inherit';
  const typeColors: Record<string, string> = { info: '#31708f', success: '#3c763d', warning: '#8a6d3b', danger: '#a94442' };
  const typeBgs: Record<string, string> = { info: '#d9edf7', success: '#dff0d8', warning: '#fcf8e3', danger: '#f2dede' };
  const borderColor = typeColors[type] || '#31708f';
  const bgColor = typeBgs[type] || '#d9edf7';
  return `<div class="elementor-alert elementor-alert-${esc(type)}" style="background-color:${bgColor};border-left:4px solid ${borderColor};border-radius:4px;padding:16px;position:relative;">
    ${title ? `<h5 class="elementor-alert-title" style="color:${titleColor};margin:0 0 8px;font-size:1.1rem;">${esc(title)}</h5>` : ''}
    ${description ? `<div class="elementor-alert-description" style="color:${descColor};font-size:0.95rem;">${esc(description)}</div>` : ''}
    ${showDismiss ? `<button class="elementor-alert-dismiss" style="position:absolute;top:8px;right:12px;background:none;border:none;font-size:1.25rem;cursor:pointer;color:${borderColor};">&times;</button>` : ''}
  </div>`;
}

// ============================================================================
// Elementor Pro theme-builder & theme-elements widgets
// ============================================================================

/** Pro `nav-menu`: inline nav with the requested alignment + menu color. */
function renderProNavMenu(settings: Record<string, unknown>, resolvedStyles: ResolvedStyles): string {
  const align = (settings.align_items as string) || (settings.alignment as string) || 'left';
  const color = resolveSetting(settings, 'color_menu_item', resolvedStyles) || 'inherit';
  const hoverColor = resolveSetting(settings, 'pointer_color_menu_item_hover', resolvedStyles) || color;
  const typo = buildPrefixedTypoStyle(settings, 'menu_typography', resolvedStyles);
  const justify = align === 'justify';
  const items = navItems(settings, ['Home', 'About', 'Services', 'Contact']).map(({ label, href }) =>
    `<a href="${esc(href)}" style="text-decoration:none;color:${color};font-weight:500;${typo}padding:0 14px;" onmouseover="this.style.color='${hoverColor}'" onmouseout="this.style.color='${color}'">${esc(label)}</a>`).join('');
  return `<div class="elementor-nav-menu" style="text-align:${justify ? 'center' : esc(align)};">
    <nav class="elementor-nav-menu--main" aria-label="Menu" style="display:inline-flex;flex-wrap:wrap;">${items}</nav>
  </div>`;
}

/**
 * Elementor Pro `template` widget. Renders the referenced library template
 * inline, mirroring `modules/library/widgets/template.php`:
 *   - empty `template_id` -> no output
 *   - template resolved via `ctx.resolveTemplate` (the caller owns the
 *     post-ID -> document mapping; the corpus export carries no such map)
 *   - resolved template rendered through the normal element tree renderer and
 *     wrapped in `<div class="elementor-template">`
 *
 * Resolution is delegated to the caller (`RenderContext.resolveTemplate`) so
 * the engine stays decoupled from any post-ID source. When no resolver is
 * available the widget renders its unsupported placeholder so corpus
 * classification keeps flagging template docs honestly. A template ID already
 * on the render stack (A -> B -> A) is skipped, matching Elementor's "avoid
 * recursion" guard while also breaking longer cycles.
 */
function renderTemplateWidget(node: ElementorNode, ctx: RenderContext): string {
  const templateId = String(node.settings?.template_id ?? '');
  if (!templateId) return '';

  if (!ctx.resolveTemplate || !ctx.renderChild) {
    return `<div class="elementor-widget-container sf-unsupported" data-widget="template">[template not yet supported in preview]</div>`;
  }

  const stack = ctx.templateStack || [];
  if (stack.includes(templateId)) return '';

  const elements = ctx.resolveTemplate(templateId);
  if (!elements || elements.length === 0) return '';

  // The embedded template's responsive settings are not part of the top-level
  // `elements` array that `buildStaticCss` walks, so collect them into the
  // shared stylesheet here (Elementor enqueues the template document's own
  // CSS file the same way).
  const responsiveCss = collectResponsiveCss(elements as ResponsiveNode[]);
  if (responsiveCss) ctx.ss.addRaw(responsiveCss);

  stack.push(templateId);
  const inner = elements.map(e => ctx.renderChild!(e)).join('\n');
  stack.pop();

  return `<div class="elementor-template">\n${inner}\n</div>`;
}

/** Pro theme-builder titles (`theme-post-title` etc.): a heading widget. */
function renderThemeTitle(settings: Record<string, unknown>, resolvedStyles: ResolvedStyles): string {
  const text = (settings.title as string) || '';
  const tag = (settings.header_size as string) || 'h1';
  const align = (settings.align as string) || '';
  const titleColor = resolveSetting(settings, 'title_color', resolvedStyles);
  const typoStyle = buildTypoStyle(settings, resolvedStyles);
  const colorStyle = titleColor ? `color:${titleColor};` : '';
  const alignStyle = align ? `text-align:${align};` : '';
  return `<${tag} class="elementor-heading-title elementor-page-title" style="${alignStyle}${colorStyle}${typoStyle}">${esc(text)}</${tag}>`;
}

/** Pro `theme-post-content`: post body placeholder. */
function renderThemePostContent(settings: Record<string, unknown>, resolvedStyles: ResolvedStyles): string {
  const align = (settings.align as string) || 'left';
  const color = resolveSetting(settings, 'text_color', resolvedStyles);
  const typo = buildPrefixedTypoStyle(settings, 'typography', resolvedStyles);
  const style = `text-align:${align};${color ? `color:${color};` : ''}${typo}`;
  return `<div class="elementor-widget-container theme-post-content" style="${style}">
    <p>The content of this page appears here once it is published.</p>
    <p>Duis aute irure dolor in reprehenderit in voluptate velit esse cillum dolore eu fugiat nulla pariatur. Excepteur sint occaecat cupidatat non proident, sunt in culpa qui officia deserunt mollit anim id est laborum.</p>
  </div>`;
}

/** Pro `theme-post-featured-image` / `theme-site-logo`: placeholder image. */
function renderThemeImage(settings: Record<string, unknown>): string {
  const align = (settings.align as string) || 'left';
  const width = (settings.width as { size?: number; unit?: string } | undefined)?.size;
  const w = width ? `width:${width}px;` : 'width:100%;';
  return `<div class="elementor-widget-container" style="text-align:${esc(align)};">
    <div class="elementor-image" style="${w}max-width:${width ? width + 'px' : '100%'};">
      <div style="aspect-ratio:16/9;background:linear-gradient(135deg,#cbd5e1,#e2e8f0);border-radius:8px;display:flex;align-items:center;justify-content:center;color:#64748b;font-size:0.95rem;">Featured Image</div>
    </div>
  </div>`;
}

/** Pro `search-form`: matches search-form.php render(). */
function renderSearchForm(settings: Record<string, unknown>, resolvedStyles: ResolvedStyles): string {
  const skin = (settings.skin as string) || 'classic';
  const placeholder = (settings.placeholder as string) || 'Search...';
  const buttonType = (settings.button_type as string) || 'icon';
  const buttonText = (settings.button_text as string) || 'Search';
  const size = ((settings.size as { size?: number })?.size) ?? 50;
  const inputBg = resolveSetting(settings, 'input_background_color', resolvedStyles) || '#ffffff';
  const inputBorder = resolveSetting(settings, 'input_border_color', resolvedStyles) || '#d3d3d3';
  const btnBg = resolveSetting(settings, 'button_background_color', resolvedStyles) || '#3B82F6';
  const btnColor = resolveSetting(settings, 'button_text_color', resolvedStyles) || '#ffffff';
  const radius = dimStr(settings.border_radius) || '3px';
  const borderWidth = dimStr(settings.button_border_width) || '0px';
  const containerStyle = `min-height:${size}px;background-color:${inputBg};border:${borderWidth} solid ${inputBorder};border-radius:${radius};display:flex;align-items:center;overflow:hidden;`;
  const button = skin === 'classic'
    ? `<button class="elementor-search-form__submit" type="submit" aria-label="Search" style="background-color:${btnBg};color:${btnColor};border:none;min-width:${size}px;height:${size}px;cursor:pointer;font-size:0.9rem;">
        ${buttonType === 'icon' ? '<i class="fas fa-search" aria-hidden="true"></i>' : esc(buttonText)}
      </button>`
    : '';
  const icon = skin === 'minimal'
    ? `<div class="elementor-search-form__icon"><i class="fas fa-search" aria-hidden="true"></i></div>`
    : '';
  return `<search role="search">
    <form class="elementor-search-form elementor-search-form--skin-${esc(skin)}" action="#" method="get">
      <div class="elementor-search-form__container" style="${containerStyle}">
        <label class="elementor-screen-only" style="display:none;">Search</label>
        ${icon}
        <input class="elementor-search-form__input" type="search" name="s" placeholder="${esc(placeholder)}" style="flex:1;border:none;outline:none;background:transparent;padding:0 12px;min-width:0;color:inherit;">
        ${button}
      </div>
    </form>
  </search>`;
}

/** Pro `post-info`: icon-list of post metadata. */
function renderPostInfo(settings: Record<string, unknown>, resolvedStyles: ResolvedStyles): string {
  const items = (settings.icon_list as Array<Record<string, unknown>>) || [];
  const view = (settings.view as string) || '';
  const iconColor = resolveSetting(settings, 'icon_color', resolvedStyles) || 'inherit';
  const textColor = resolveSetting(settings, 'text_color', resolvedStyles) || 'inherit';
  const inline = view === 'inline' ? ' elementor-inline-items' : '';
  const itemHtml = items.map((it) => {
    const type = (it.type as string) || 'custom';
    const label = (it.label as string) || '';
    const icon = it.selected_icon as { value?: string; library?: string } | undefined;
    const iconVal = icon?.value || (it.icon as string) || '';
    const prefix = (it.text_prefix as string) || '';
    // Representative values per type so the row looks real.
    const value = type === 'author' ? 'Author'
      : type === 'date' ? 'January 5, 2025'
      : type === 'time' ? '8:00 am'
      : type === 'comments' ? '3 Comments'
      : type === 'custom' ? (label || 'Post Info')
      : (it.text as string) || (label || type);
    return `<li class="elementor-icon-list-item elementor-repeater-item-${esc(String(it._id || ''))}${inline ? ' elementor-inline-item' : ''}">
      ${iconVal ? `<span class="elementor-icon-list-icon" style="color:${iconColor};"><i class="${esc(iconVal)}" aria-hidden="true"></i></span>` : ''}
      <span class="elementor-icon-list-text elementor-post-info__item elementor-post-info__item--type-${esc(type)}" style="color:${textColor};">${prefix ? `<span class="elementor-post-info__item-prefix">${esc(prefix)}</span> ` : ''}${esc(value)}</span>
    </li>`;
  }).join('');
  return `<ul class="elementor-icon-list-items elementor-post-info${inline}">${itemHtml}</ul>`;
}

/** Pro `post-comments`: representative comment thread placeholder. */
function renderPostComments(settings: Record<string, unknown>): string {
  return `<div class="elementor-post-comments" style="padding:24px;border-top:1px solid #e5e7eb;">
    <h3 class="comments-title" style="font-size:1.25rem;margin:0 0 16px;">Comments (2)</h3>
    <div style="display:flex;gap:12px;margin-bottom:16px;">
      <div style="width:44px;height:44px;border-radius:50%;background:#e2e8f0;flex-shrink:0;"></div>
      <div style="flex:1;">
        <div style="font-weight:600;">Jane Cooper</div>
        <p style="margin:4px 0 0;color:#64748b;font-size:0.9rem;">Great article, really helpful insights. Looking forward to more content like this.</p>
      </div>
    </div>
    <div style="display:flex;gap:12px;">
      <div style="width:44px;height:44px;border-radius:50%;background:#e2e8f0;flex-shrink:0;"></div>
      <div style="flex:1;">
        <div style="font-weight:600;">Robert Fox</div>
        <p style="margin:4px 0 0;color:#64748b;font-size:0.9rem;">Thanks for sharing this breakdown — the examples made it very clear.</p>
      </div>
    </div>
  </div>`;
}

/** Pro `post-navigation`: previous / next links. */
function renderPostNavigation(settings: Record<string, unknown>, resolvedStyles: ResolvedStyles): string {
  const prevLabel = (settings.prev_label as string) || '';
  const nextLabel = (settings.next_label as string) || '';
  const labelColor = resolveSetting(settings, 'label_color', resolvedStyles) || 'inherit';
  const titleColor = resolveSetting(settings, 'title_color', resolvedStyles) || 'inherit';
  const inSameTerm = (settings.in_same_term as string) === 'yes';
  const prevHtml = prevLabel ? `<div class="post-navigation__prev" style="display:flex;align-items:center;gap:8px;">
    <span class="post-navigation__arrow-wrapper post-navigation__arrow-prev" style="color:${labelColor};"><i class="eicon-chevron-left" aria-hidden="true"></i></span>
    <div class="post-navigation__prev--label" style="color:${labelColor};font-size:0.85rem;">${esc(prevLabel)}</div>
  </div>` : '';
  const nextHtml = nextLabel ? `<div class="post-navigation__next" style="display:flex;align-items:center;gap:8px;justify-content:flex-end;">
    <div class="post-navigation__next--label" style="color:${labelColor};font-size:0.85rem;">${esc(nextLabel)}</div>
    <span class="post-navigation__arrow-wrapper post-navigation__arrow-next" style="color:${labelColor};"><i class="eicon-chevron-right" aria-hidden="true"></i></span>
  </div>` : '';
  const prevTitle = `<a href="#" class="post-navigation__prev--title" style="color:${titleColor};text-decoration:none;font-weight:600;">Previous Post</a>`;
  const nextTitle = `<a href="#" class="post-navigation__next--title" style="color:${titleColor};text-decoration:none;font-weight:600;text-align:right;">Next Post</a>`;
  return `<nav class="post-navigation" style="display:flex;justify-content:space-between;gap:16px;padding:16px 0;${inSameTerm ? 'border-top:1px solid #e5e7eb;' : ''}">
    <div class="post-navigation__prev--wrapper" style="display:flex;flex-direction:column;gap:4px;">${prevHtml}${prevTitle}</div>
    <div class="post-navigation__next--wrapper" style="display:flex;flex-direction:column;gap:4px;align-items:flex-end;">${nextHtml}${nextTitle}</div>
  </nav>`;
}

/** Pro `author-box`: avatar + name + bio + button. */
function renderAuthorBox(settings: Record<string, unknown>, resolvedStyles: ResolvedStyles): string {
  const name = (settings.author_name as string) || 'Author Name';
  const bio = (settings.author_bio as string) || '';
  const avatar = (settings.author_avatar as { url?: string } | undefined)?.url || '';
  const linkText = (settings.link_text as string) || 'View All Posts';
  const showLink = (settings.show_link as string) === 'yes';
  const layout = (settings.layout as string) || 'left';
  const align = (settings.alignment as string) || 'left';
  const imageSize = ((settings.image_size as { size?: number })?.size) ?? 100;
  const imageGap = ((settings.image_gap as { size?: number })?.size) ?? 25;
  const nameColor = resolveSetting(settings, 'name_color', resolvedStyles) || 'inherit';
  const bioColor = resolveSetting(settings, 'bio_color', resolvedStyles) || 'inherit';
  const btnColor = resolveSetting(settings, 'button_text_color', resolvedStyles) || 'inherit';
  const btnBg = resolveSetting(settings, 'button_background_color', resolvedStyles) || 'transparent';
  const nameTypo = buildPrefixedTypoStyle(settings, 'name_typography', resolvedStyles);
  const bioTypo = buildPrefixedTypoStyle(settings, 'bio_typography', resolvedStyles);
  const btnTypo = buildPrefixedTypoStyle(settings, 'button_typography', resolvedStyles);
  const imgHtml = `<div class="elementor-author-box__avatar" style="flex-shrink:0;">${avatar
    ? `<img src="${esc(avatar)}" alt="${esc(name)}" loading="lazy" style="width:${imageSize}px;height:${imageSize}px;border-radius:50%;object-fit:cover;${imgFallbackAttr()}" />`
    : `<div style="width:${imageSize}px;height:${imageSize}px;border-radius:50%;background:#e2e8f0;"></div>`}</div>`;
  const textAlign = layout === 'left' ? 'left' : 'center';
  const contentHtml = `<div class="elementor-author-box__text" style="text-align:${textAlign};">
    <h4 class="elementor-author-box__name" style="margin:0 0 8px;color:${nameColor};${nameTypo}">${esc(name)}</h4>
    ${bio ? `<div class="elementor-author-box__bio" style="margin:0 0 12px;color:${bioColor};${bioTypo}">${esc(bio)}</div>` : ''}
    ${showLink ? `<a class="elementor-author-box__button elementor-button elementor-size-xs" href="#" style="display:inline-block;background-color:${btnBg};color:${btnColor};border:1px solid ${btnColor};padding:8px 16px;border-radius:3px;text-decoration:none;${btnTypo}">${esc(linkText)}</a>` : ''}
  </div>`;
  const flex = layout === 'left' ? `display:flex;align-items:flex-start;gap:${imageGap}px;text-align:${align};` : `text-align:${align};`;
  return `<div class="elementor-author-box" style="${flex}${layout !== 'left' ? 'display:flex;flex-direction:column;align-items:center;' : ''}">
    ${imgHtml}
    ${contentHtml}
  </div>`;
}

/** Pro `archive-posts`: reuse the posts-grid renderer. */
function renderArchivePosts(settings: Record<string, unknown>): string {
  const mapped = {
    posts_count: settings.archive_classic_posts_per_page ?? (settings.posts_per_page ?? 3),
    columns: settings.archive_classic_columns ?? 2,
    post_title: '',
  };
  return renderPosts(mapped as Record<string, unknown>);
}

/** Pro `share-buttons`: grid of network share buttons. */
function renderShareButtons(settings: Record<string, unknown>, resolvedStyles: ResolvedStyles): string {
  const buttons = (settings.share_buttons as Array<{ button?: string; _id?: string }>) || [];
  const view = (settings.view as string) || 'icon-text';
  const skin = (settings.skin as string) || 'minimal';
  const columnGap = ((settings.column_gap as { size?: number })?.size) ?? 20;
  const primaryColor = resolveSetting(settings, 'primary_color', resolvedStyles) || '#3B82F6';
  const secondaryColor = resolveSetting(settings, 'secondary_color', resolvedStyles) || '#ffffff';
  const showLabel = (settings.show_label as string) !== 'no';
  const networks: Record<string, { label: string; icon: string }> = {
    facebook: { label: 'Facebook', icon: 'fab fa-facebook-f' },
    twitter: { label: 'Twitter', icon: 'fab fa-twitter' },
    linkedin: { label: 'LinkedIn', icon: 'fab fa-linkedin-in' },
    pinterest: { label: 'Pinterest', icon: 'fab fa-pinterest' },
    reddit: { label: 'Reddit', icon: 'fab fa-reddit' },
    whatsapp: { label: 'WhatsApp', icon: 'fab fa-whatsapp' },
    telegram: { label: 'Telegram', icon: 'fab fa-telegram' },
    email: { label: 'Email', icon: 'fas fa-envelope' },
    print: { label: 'Print', icon: 'fas fa-print' },
    skype: { label: 'Skype', icon: 'fab fa-skype' },
    tumblr: { label: 'Tumblr', icon: 'fab fa-tumblr' },
    digg: { label: 'Digg', icon: 'fab fa-digg' },
    vk: { label: 'VK', icon: 'fab fa-vk' },
    xing: { label: 'Xing', icon: 'fab fa-xing' },
  };
  const btnHtml = buttons.map((b, i) => {
    const name = (b.button as string) || (i === 0 ? 'facebook' : 'twitter');
    const meta = networks[name] || networks.twitter!;
    const iconPart = `<span class="elementor-share-btn__icon"><i class="${meta.icon}" aria-hidden="true"></i></span>`;
    const textPart = showLabel && (view === 'text' || view === 'icon-text')
      ? `<span class="elementor-share-btn__text"><span class="elementor-share-btn__title">${esc(meta.label)}</span></span>`
      : '';
    return `<div class="elementor-grid-item elementor-repeater-item-${esc(String(b._id || i))}">
      <div class="elementor-share-btn elementor-share-btn_${esc(name)} elementor-share-btn--${esc(view)} elementor-share-btn-skin--${esc(skin)}" style="background-color:${primaryColor};color:${secondaryColor};display:flex;align-items:center;justify-content:center;gap:10px;padding:10px 16px;border-radius:3px;cursor:pointer;height:100%;">
        ${iconPart}${textPart}
      </div>
    </div>`;
  }).join('');
  return `<div class="elementor-grid" style="display:grid;grid-template-columns:repeat(${Math.min(buttons.length, 4)},1fr);gap:${columnGap}px;">${btnHtml}</div>`;
}

/** Pro `gallery`: responsive image grid from `gallery` repeater. */
function renderProGallery(settings: Record<string, unknown>, resolvedStyles: ResolvedStyles): string {
  const images = (settings.gallery as Array<{ id?: number; url?: string }>) || [];
  if (images.length === 0) return `<div class="elementor-gallery" style="padding:20px;text-align:center;color:#999;">[Gallery]</div>`;
  const columns = (settings.columns as number) || 3;
  const gap = ((settings.gap as { size?: number })?.size) ?? 16;
  const radius = dimStr(settings.image_border_radius) || '';
  const items = images.map(img =>
    `<figure class="elementor-gallery-item" style="margin:0;">
      <img src="${esc(img.url || '')}" alt="" loading="lazy" style="width:100%;aspect-ratio:1/1;object-fit:cover;display:block;${radius ? `border-radius:${radius};` : ''}"${imgFallbackAttr()} />
    </figure>`
  ).join('');
  return `<div class="elementor-gallery" style="display:grid;grid-template-columns:repeat(${Math.min(columns, 6)},1fr);gap:${gap}px;">${items}</div>`;
}

/** Core `image-gallery`: grid from `wp_gallery`. */
function renderImageGallery(settings: Record<string, unknown>, resolvedStyles: ResolvedStyles): string {
  const images = (settings.wp_gallery as Array<{ id?: number; url?: string }>) || [];
  if (images.length === 0) return '';
  const columns = parseInt((settings.gallery_columns as string) || '3', 10) || 3;
  const spacing = settings.image_spacing === 'custom'
    ? ((settings.image_spacing_custom as { size?: number })?.size ?? 0)
    : 10;
  const radius = dimStr(settings.image_border_radius) || '';
  const items = images.map(img =>
    `<figure class="gallery-item" style="margin:0;">
      <img src="${esc(img.url || '')}" alt="" loading="lazy" style="width:100%;aspect-ratio:1/1;object-fit:cover;display:block;${radius ? `border-radius:${radius};` : ''}"${imgFallbackAttr()} />
    </figure>`
  ).join('');
  return `<div class="elementor-image-gallery" style="display:grid;grid-template-columns:repeat(${Math.min(columns, 6)},1fr);gap:${spacing}px;">${items}</div>`;
}

/** Pro `animated-headline`: headline with highlight / rotating words. */
function renderAnimatedHeadline(settings: Record<string, unknown>, resolvedStyles: ResolvedStyles): string {
  const tag = (settings.tag as string) || 'h3';
  const marker = (settings.marker as string) || 'underline';
  const beforeText = (settings.before_text as string) || '';
  const highlightedText = (settings.highlighted_text as string) || '';
  const rotatingText = (settings.rotating_text as string) || '';
  const animationType = (settings.animation_type as string) || 'clip';
  const titleColor = resolveSetting(settings, 'title_color', resolvedStyles) || 'inherit';
  const wordsColor = resolveSetting(settings, 'words_color', resolvedStyles) || titleColor;
  const markerColor = resolveSetting(settings, 'marker_color', resolvedStyles) || 'inherit';
  const typo = buildPrefixedTypoStyle(settings, 'text_typography', resolvedStyles);
  const headlineClass = `elementor-headline elementor-headline-animation-type-${esc(animationType)} elementor-headline--style-${esc(marker)}`;
  const words = rotatingText.split('\n').filter(w => w.trim());
  let dynamic: string;
  if (highlightedText) {
    dynamic = `<span class="elementor-headline-dynamic-wrapper">
      <span class="elementor-headline-dynamic-text elementor-headline-text-active" style="color:${wordsColor};">${esc(highlightedText)}</span>
    </span>`;
  } else if (words.length > 0) {
    const inner = words.map((w, i) =>
      `<span class="elementor-headline-dynamic-text${i === 0 ? ' elementor-headline-text-active' : ''}" style="color:${wordsColor};">${esc(w)}</span>`).join('');
    dynamic = `<span class="elementor-headline-dynamic-wrapper" data-words="${esc(words.join('|'))}">${inner}</span>`;
  } else {
    dynamic = '';
  }
  return `<${tag} class="${headlineClass}" style="color:${titleColor};${typo}">
    ${beforeText ? `<span class="elementor-headline-plain-text elementor-headline-text-wrapper">${esc(beforeText)}&nbsp;</span>` : ''}
    ${dynamic}
  </${tag}>`;
}

/** Pro `text-path`: circular SVG text path. */
function renderTextPath(settings: Record<string, unknown>, resolvedStyles: ResolvedStyles): string {
  const text = (settings.text as string) || '';
  const size = ((settings.size as { size?: number })?.size) ?? 120;
  const align = (settings.align as string) || 'center';
  const color = resolveSetting(settings, 'text_color_normal', resolvedStyles) || 'inherit';
  const typo = buildPrefixedTypoStyle(settings, 'text_typography', resolvedStyles);
  const radius = size / 2 - 10;
  const circumference = 2 * Math.PI * radius;
  return `<div class="elementor-text-path" style="text-align:${esc(align)};">
    <svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" role="img" aria-label="${esc(text)}" style="overflow:visible;">
      <defs><path id="sf-text-path" d="M ${size / 2},${size / 2} m -${radius},0 a ${radius},${radius} 0 1,1 ${radius * 2},0 a ${radius},${radius} 0 1,1 -${radius * 2},0" /></defs>
      <text style="${typo}letter-spacing:4px;fill:${color};">
        <textPath href="#sf-text-path" startOffset="50%" text-anchor="middle">${esc(text)}</textPath>
      </text>
    </svg>
  </div>`;
}

/** Pro `flip-box`: front/back flip layers. */
function renderFlipBox(settings: Record<string, unknown>, resolvedStyles: ResolvedStyles): string {
  const titleA = (settings.title_text_a as string) || '';
  const descA = (settings.description_text_a as string) || '';
  const titleB = (settings.title_text_b as string) || '';
  const descB = (settings.description_text_b as string) || '';
  const buttonText = (settings.button_text as string) || '';
  const link = ((settings.link as { url?: string })?.url) || '';
  const titleTag = (settings.title_tag as string) || 'h3';
  const flipEffect = (settings.flip_effect as string) || 'flip';
  const height = ((settings.height as { size?: number })?.size) ?? 300;
  const bgA = resolveSetting(settings, 'background_a_color', resolvedStyles) || '#3B82F6';
  const bgB = resolveSetting(settings, 'background_b_color', resolvedStyles) || '#1e293b';
  const icon = renderIconEl(settings.selected_icon);
  const alignmentA = (settings.alignment_a as string) || 'center';
  const alignmentB = (settings.alignment_b as string) || 'center';
  const verticalA = (settings.vertical_position_a as string) || 'middle';
  const verticalB = (settings.vertical_position_b as string) || 'middle';
  const justifyContent = (v: string) => v === 'top' ? 'flex-start' : v === 'bottom' ? 'flex-end' : 'center';
  const iconSize = ((settings.icon_size as { size?: number })?.size) ?? 35;
  const titleColorA = resolveSetting(settings, 'title_a_color', resolvedStyles) || '#fff';
  const titleColorB = resolveSetting(settings, 'title_b_color', resolvedStyles) || '#fff';
  const descColorA = resolveSetting(settings, 'description_text_a_color', resolvedStyles) || 'rgba(255,255,255,0.85)';
  const descColorB = resolveSetting(settings, 'description_text_b_color', resolvedStyles) || 'rgba(255,255,255,0.85)';
  const btnColor = resolveSetting(settings, 'button_text_color', resolvedStyles) || '#fff';
  const btnBg = resolveSetting(settings, 'button_background_color', resolvedStyles) || 'rgba(0,0,0,0.2)';
  const layer = (align: string, vPos: string) => `display:flex;flex-direction:column;align-items:${align === 'left' ? 'flex-start' : align === 'right' ? 'flex-end' : 'center'};justify-content:${justifyContent(vPos)};text-align:${align};`;
  return `<div class="elementor-flip-box" style="height:${height}px;perspective:1000px;">
    <div class="elementor-flip-box__inner elementor-flip-box--effect-${esc(flipEffect)}" style="position:relative;width:100%;height:100%;transform-style:preserve-3d;transition:transform 0.7s;">
      <div class="elementor-flip-box__layer elementor-flip-box__front" style="position:absolute;inset:0;background-color:${bgA};padding:30px;${layer(alignmentA, verticalA)};border-radius:8px;">
        <div class="elementor-flip-box__layer__overlay">
          <div class="elementor-flip-box__layer__inner">
            ${icon ? `<i class="${esc((settings.selected_icon as { library?: string })?.library || 'fa')} ${esc((settings.selected_icon as { value?: string })?.value || '')}" style="font-size:${iconSize}px;color:${titleColorA};" aria-hidden="true"></i>` : ''}
            ${titleA ? `<${titleTag} class="elementor-flip-box__layer__title" style="color:${titleColorA};margin:10px 0 0;">${esc(titleA)}</${titleTag}>` : ''}
            ${descA ? `<div class="elementor-flip-box__layer__description" style="color:${descColorA};margin-top:10px;">${esc(descA)}</div>` : ''}
          </div>
        </div>
      </div>
      <div class="elementor-flip-box__layer elementor-flip-box__back" style="position:absolute;inset:0;background-color:${bgB};padding:30px;${layer(alignmentB, verticalB)};border-radius:8px;transform:rotateY(180deg);">
        <div class="elementor-flip-box__layer__overlay">
          <div class="elementor-flip-box__layer__inner">
            ${titleB ? `<${titleTag} class="elementor-flip-box__layer__title" style="color:${titleColorB};margin:0 0 10px;">${esc(titleB)}</${titleTag}>` : ''}
            ${descB ? `<div class="elementor-flip-box__layer__description" style="color:${descColorB};margin-bottom:16px;">${esc(descB)}</div>` : ''}
            ${buttonText && link ? `<a class="elementor-flip-box__button elementor-button elementor-size-sm" href="${esc(link)}" style="display:inline-block;background-color:${btnBg};color:${btnColor};padding:10px 20px;border-radius:3px;text-decoration:none;">${esc(buttonText)}</a>` : ''}
          </div>
        </div>
      </div>
    </div>
  </div>`;
}

/** Pro `countdown`: digit boxes with labels. */
function renderProCountdown(settings: Record<string, unknown>, resolvedStyles: ResolvedStyles): string {
  const labels = {
    days: (settings.label_days as string) || 'Days',
    hours: (settings.label_hours as string) || 'Hours',
    minutes: (settings.label_minutes as string) || 'Minutes',
    seconds: (settings.label_seconds as string) || 'Seconds',
  };
  const boxBg = resolveSetting(settings, 'box_background_color', resolvedStyles) || 'transparent';
  const digitsColor = resolveSetting(settings, 'digits_color', resolvedStyles) || 'inherit';
  const labelColor = resolveSetting(settings, 'label_color', resolvedStyles) || 'inherit';
  const boxSpacing = ((settings.box_spacing as { size?: number })?.size) ?? 10;
  const boxPadding = dimStr(settings.box_padding) || '';
  const digitsTypo = buildPrefixedTypoStyle(settings, 'digits_typography', resolvedStyles);
  const labelTypo = buildPrefixedTypoStyle(settings, 'label_typography', resolvedStyles);
  const boxStyle = `background-color:${boxBg};${boxPadding ? `padding:${boxPadding};` : ''}border-radius:5px;text-align:center;min-width:80px;`;
  const item = (num: string, label: string) => `<div class="elementor-countdown-item" style="${boxStyle}">
    <span class="elementor-countdown-digits" style="color:${digitsColor};font-size:2rem;font-weight:700;line-height:1.2;display:block;${digitsTypo}">${num}</span>
    <span class="elementor-countdown-label" style="color:${labelColor};display:block;font-size:0.9rem;${labelTypo}">${esc(label)}</span>
  </div>`;
  return `<div class="elementor-countdown-wrapper" style="display:flex;gap:${boxSpacing}px;justify-content:center;flex-wrap:wrap;">
    ${item('00', labels.days)}
    ${item('00', labels.hours)}
    ${item('00', labels.minutes)}
    ${item('00', labels.seconds)}
  </div>`;
}

// ============================================================================
// ElementsKit widgets
// ============================================================================

/** ElementsKit team (`elementskit-team`): card with photo, name, socials. */
function renderElementsKitTeam(settings: Record<string, unknown>, resolvedStyles: ResolvedStyles): string {
  const image = (settings.ekit_team_image as { url?: string; alt?: string } | undefined)?.url || '';
  const name = (settings.ekit_team_name as string) || 'Team Member';
  const position = (settings.ekit_team_position as string) || '';
  const description = (settings.ekit_team_description as string) || (settings.ekit_team_short_description as string) || '';
  const phone = (settings.ekit_team_phone as string) || '';
  const email = (settings.ekit_team_email as string) || '';
  const socials = (settings.ekit_team_social_icons as Array<{ ekit_team_label?: string; ekit_team_icons?: { value?: string; library?: string }; ekit_team_link?: { url?: string } }>) || [];
  const nameColor = resolveSetting(settings, 'ekit_team_name_color', resolvedStyles) || 'inherit';
  const posColor = resolveSetting(settings, 'ekit_team_position_color', resolvedStyles) || '#999';
  const socialHtml = socials.map(s => {
    const icon = renderIconEl(s.ekit_team_icons);
    if (!icon) return '';
    const link = s.ekit_team_link?.url || '#';
    return `<a href="${esc(link)}" target="_blank" rel="noopener" style="display:inline-flex;width:34px;height:34px;border-radius:50%;align-items:center;justify-content:center;background:rgba(0,0,0,0.08);color:inherit;text-decoration:none;margin:0 4px;">${icon}</a>`;
  }).join('');
  return `<div class="ekit-wid-con">
    <div class="elementskit-team" style="text-align:center;">
      <div class="elementskit-team__image" style="overflow:hidden;border-radius:12px;">
        ${image ? `<img src="${esc(image)}" alt="${esc(name)}" loading="lazy" style="width:100%;display:block;object-fit:cover;"${imgFallbackAttr()} />` : '<div style="aspect-ratio:3/4;background:#e2e8f0;"></div>'}
      </div>
      <div class="elementskit-team__content" style="padding:16px 0;">
        <h3 class="elementskit-team__name" style="margin:0 0 4px;color:${nameColor};font-size:1.2rem;">${esc(name)}</h3>
        ${position ? `<p class="elementskit-team__position" style="margin:0 0 8px;color:${posColor};font-size:0.9rem;">${esc(position)}</p>` : ''}
        ${description ? `<p class="elementskit-team__description" style="margin:0 0 12px;color:inherit;font-size:0.9rem;line-height:1.6;">${esc(description)}</p>` : ''}
        ${phone || email ? `<p class="elementskit-team__contact" style="margin:0 0 8px;font-size:0.85rem;color:inherit;">${phone ? `${esc(phone)}${email ? ' | ' : ''}` : ''}${email ? esc(email) : ''}</p>` : ''}
        ${socialHtml ? `<div class="elementskit-team__socials" style="margin-top:8px;">${socialHtml}</div>` : ''}
      </div>
    </div>
  </div>`;
}

/** ElementsKit social media (`elementskit-social-media`): icon/label links. */
function renderElementsKitSocialMedia(settings: Record<string, unknown>, resolvedStyles: ResolvedStyles): string {
  const items = (settings.ekit_socialmedia_add_icons as Array<{ ekit_socialmedia_label?: string; ekit_socialmedia_icons?: { value?: string; library?: string }; ekit_socialmedia_link?: { url?: string }; _id?: string }>) || [];
  const style = (settings.ekit_socialmedia_style as string) || 'icon';
  const align = (settings.ekit_socialmedai_list_align as string) || 'left';
  const list = items.map(it => {
    const icon = renderIconEl(it.ekit_socialmedia_icons) || `<i class="icon icon-globe" aria-hidden="true"></i>`;
    const link = it.ekit_socialmedia_link?.url || '#';
    const label = it.ekit_socialmedia_label || '';
    const text = style === 'text'
      ? `<span style="font-weight:500;">${esc(label)}</span>`
      : style === 'icon-text'
        ? `<span style="font-weight:500;display:flex;align-items:center;gap:8px;">${icon}${esc(label)}</span>`
        : icon;
    return `<li style="list-style:none;">
      <a href="${esc(link)}" target="_blank" rel="noopener" style="display:inline-flex;align-items:center;gap:8px;padding:10px 16px;border:1px solid #e5e7eb;border-radius:6px;color:inherit;text-decoration:none;font-size:0.9rem;">${text}</a>
    </li>`;
  }).join('');
  return `<div class="ekit-wid-con">
    <ul class="ekit-social-media-list" style="display:flex;flex-wrap:wrap;gap:8px;justify-content:${esc(align)};padding:0;margin:0;">${list}</ul>
  </div>`;
}

/** ElementsKit social share (`elementskit-social-share`): share buttons. */
function renderElementsKitSocialShare(settings: Record<string, unknown>, resolvedStyles: ResolvedStyles): string {
  const items = (settings.ekit_socialshare_add_icons as Array<{ ekit_socialshare_label?: string; ekit_socialshare_icons?: { value?: string; library?: string }; _id?: string }>) || [];
  const align = (settings.ekit_socialshare_list_align as string) || 'left';
  const list = items.map((it, i) => {
    const icon = renderIconEl(it.ekit_socialshare_icons) || `<i class="icon icon-share-2" aria-hidden="true"></i>`;
    const label = it.ekit_socialshare_label || `Share ${i + 1}`;
    return `<li style="list-style:none;">
      <a href="#" onclick="return false;" style="display:inline-flex;align-items:center;gap:8px;padding:10px 16px;border:1px solid #e5e7eb;border-radius:6px;color:inherit;text-decoration:none;font-size:0.9rem;">${icon}<span style="font-weight:500;">${esc(label)}</span></a>
    </li>`;
  }).join('');
  return `<div class="ekit-wid-con">
    <ul class="ekit-social-share-list" style="display:flex;flex-wrap:wrap;gap:8px;justify-content:${esc(align)};padding:0;margin:0;">${list}</ul>
  </div>`;
}

/** ElementsKit client logo (`elementskit-client-logo`): logo grid. */
function renderElementsKitClientLogo(settings: Record<string, unknown>): string {
  const logos = (settings.ekit_client_logo_repiter as Array<{ ekit_client_logo_list_title?: string; ekit_client_logo_image_normal?: { url?: string }; _id?: string }>) || [];
  if (logos.length === 0) return `<div class="ekit-wid-con"><div class="elementskit-clients-slider" style="padding:20px;text-align:center;color:#999;">[Client Logos]</div></div>`;
  const columns = ((settings.ekit_client_logo_slidetosho as { size?: number })?.size) || 4;
  const minHeight = ((settings.ekit_client_logo_container_min_height as { size?: number })?.size) || 80;
  const items = logos.map(l => {
    const url = l.ekit_client_logo_image_normal?.url || '';
    return `<div class="elementskit-clients-item" style="min-height:${minHeight}px;display:flex;align-items:center;justify-content:center;padding:16px;">
      ${url ? `<img src="${esc(url)}" alt="${esc(l.ekit_client_logo_list_title || 'logo')}" loading="lazy" style="max-width:100%;max-height:${minHeight - 20}px;object-fit:contain;${imgFallbackAttr()}" />` : `<span style="color:#94a3b8;">${esc(l.ekit_client_logo_list_title || 'Logo')}</span>`}
    </div>`;
  }).join('');
  return `<div class="ekit-wid-con">
    <div class="elementskit-clients-slider" style="display:grid;grid-template-columns:repeat(${Math.min(columns, 6)},1fr);gap:12px;align-items:center;">${items}</div>
  </div>`;
}

/** ElementsKit pricing (`elementskit-pricing`): pricing card. */
function renderElementsKitPricing(settings: Record<string, unknown>, resolvedStyles: ResolvedStyles): string {
  const title = (settings.ekit_pricing_table_title as string) || '';
  const subtitle = (settings.ekit_pricing_table_subtitle as string) || '';
  const currency = (settings.ekit_pricing_currency_icon as string) || '$';
  const price = (settings.ekit_pricing_table_price as string) || '0';
  const duration = (settings.ekit_pricing_table_duration as string) || '';
  const content = (settings.ekit_pricing_table_content as string) || '';
  const btnText = (settings.ekit_pricing_btn_text as string) || 'Get Started';
  const items = (settings.ekit_pricing_table_content_repeater as Array<{ ekit_pricing_list?: string; ekit_pricing_check_icons?: { value?: string }; _id?: string }>) || [];
  const titleColor = resolveSetting(settings, 'ekit_pricing_title_color', resolvedStyles) || 'inherit';
  const priceColor = resolveSetting(settings, 'ekit_pricing_price_color', resolvedStyles) || 'inherit';
  const btnBg = resolveSetting(settings, 'ekit_pricing_btn_bg_color_group_color', resolvedStyles)
    || resolveSetting(settings, 'ekit_pricing_btn_bg_color_group_color_b', resolvedStyles)
    || '#3B82F6';
  const btnColor = resolveSetting(settings, 'ekit_pricing_btn_color', resolvedStyles) || '#fff';
  const listHtml = items.map(it => {
    const checkIcon = (it.ekit_pricing_check_icons as { value?: string } | undefined)?.value || 'fas fa-check';
    return `<li style="list-style:none;display:flex;align-items:center;gap:10px;padding:8px 0;">
      <i class="${esc(checkIcon)}" style="color:#22c55e;font-size:0.85rem;" aria-hidden="true"></i>
      <span style="font-size:0.95rem;">${esc(it.ekit_pricing_list || '')}</span>
    </li>`;
  }).join('');
  return `<div class="ekit-wid-con">
    <div class="elementskit-pricing-card" style="text-align:center;padding:32px;border:1px solid #e5e7eb;border-radius:12px;background:#fff;">
      ${title ? `<h3 class="elementskit-pricing-card__title" style="margin:0 0 4px;color:${titleColor};font-size:1.35rem;">${esc(title)}</h3>` : ''}
      ${subtitle ? `<p class="elementskit-pricing-card__subtitle" style="margin:0 0 16px;color:#64748b;font-size:0.9rem;">${esc(subtitle)}</p>` : ''}
      <div class="elementskit-pricing-card__price" style="margin:0 0 4px;color:${priceColor};">
        <span style="font-size:1.5rem;vertical-align:top;">${esc(currency)}</span><span style="font-size:3rem;font-weight:700;">${esc(price)}</span>
        ${duration ? `<span style="font-size:0.9rem;color:#64748b;">${esc(duration)}</span>` : ''}
      </div>
      ${content ? `<p class="elementskit-pricing-card__content" style="margin:8px 0 12px;color:#475569;font-size:0.9rem;">${esc(content)}</p>` : ''}
      ${listHtml ? `<ul class="elementskit-pricing-card__features" style="padding:0;margin:16px 0;text-align:left;border-top:1px solid #f1f5f9;border-bottom:1px solid #f1f5f9;">${listHtml}</ul>` : ''}
      ${btnText ? `<a href="#" class="elementskit-btn" style="display:inline-block;background:${btnBg};color:${btnColor};padding:12px 28px;border-radius:4px;text-decoration:none;font-weight:600;">${esc(btnText)}</a>` : ''}
    </div>
  </div>`;
}

/** ElementsKit WPForms (`elementskit-wp-forms`): styled form placeholder. */
function renderElementsKitWPForms(settings: Record<string, unknown>): string {
  const formId = (settings.ekit_wpform_form_id as string) || '';
  const fieldBg = (settings.ekit_wpForms_field_bg_color as string) || '#ffffff';
  const fieldBorder = (settings.ekit_wpForms_field_border_border as string) || 'solid';
  const fieldRadius = dimStr(settings.ekit_wpForms_field_radius) || '3px';
  const labelColor = (settings.ekit_wpForms_text_color_label as string) || 'inherit';
  const btnBg = (settings.ekit_wpForms_button_bg_color_normal as string) || '#3B82F6';
  const btnColor = (settings.ekit_wpForms_button_text_color_normal as string) || '#fff';
  const fieldStyle = `width:100%;padding:12px;border:1px solid ${fieldBorder === 'none' ? 'transparent' : '#d3d3d3'};background-color:${fieldBg};border-radius:${fieldRadius};box-sizing:border-box;`;
  return `<div class="ekit-wid-con">
    <div class="elementskit-wpforms-container" style="max-width:480px;">
      <div style="margin-bottom:16px;">
        <label style="display:block;margin-bottom:6px;color:${labelColor};font-weight:500;">Name</label>
        <input type="text" placeholder="Your Name" style="${fieldStyle}" />
      </div>
      <div style="margin-bottom:16px;">
        <label style="display:block;margin-bottom:6px;color:${labelColor};font-weight:500;">Email</label>
        <input type="email" placeholder="Your Email" style="${fieldStyle}" />
      </div>
      <div style="margin-bottom:16px;">
        <label style="display:block;margin-bottom:6px;color:${labelColor};font-weight:500;">Message</label>
        <textarea placeholder="Your Message" style="${fieldStyle}min-height:100px;resize:vertical;"></textarea>
      </div>
      <button type="submit" style="background:${btnBg};color:${btnColor};border:none;padding:14px 32px;border-radius:${fieldRadius};cursor:pointer;font-weight:600;">Submit</button>
      ${formId ? `<p style="margin:8px 0 0;font-size:0.8rem;color:#999;text-align:center;">Form ID: ${esc(formId)}</p>` : ''}
    </div>
  </div>`;
}

/** ElementsKit post list (`elementskit-post-list`): icon list of posts. */
function renderElementsKitPostList(settings: Record<string, unknown>, resolvedStyles: ResolvedStyles): string {
  const items = (settings.icon_list as Array<{ text?: string; icon?: { value?: string }; _id?: string }>) || [];
  const icons = settings.icons as { value?: string; library?: string } | undefined;
  const list = items.map(it => {
    const icon = it.icon?.value || icons?.value || '';
    return `<li style="list-style:none;display:flex;align-items:center;gap:12px;padding:10px 0;border-bottom:1px solid #f1f5f9;">
      ${icon ? `<i class="${esc(icon)}" style="color:#3B82F6;font-size:1rem;" aria-hidden="true"></i>` : ''}
      <a href="#" style="text-decoration:none;color:inherit;font-size:0.95rem;">${esc(it.text || 'Post Title')}</a>
    </li>`;
  }).join('');
  return `<div class="ekit-wid-con">
    <ul class="elementskit-post-list" style="padding:0;margin:0;">${list}</ul>
  </div>`;
}

// ============================================================================
// Jeg Elementor Kit widgets
// ============================================================================

/** JKit icon box (`jkit_icon_box`): icon header + title + description + button. */
function renderJkitIconBox(settings: Record<string, unknown>, resolvedStyles: ResolvedStyles): string {
  const icon = renderIconEl(settings.sg_icon_header);
  const iconType = (settings.sg_icon_type as string) || 'icon';
  const iconImage = (settings.sg_icon_image as { url?: string } | undefined)?.url || '';
  const iconPosition = (settings.sg_setting_icon_position_responsive as string) || 'top';
  const align = (settings.sg_setting_content_alignment_responsive as string) || 'center';
  const titleText = (settings.sg_icon_text as string) || '';
  const titleTag = (settings.sg_setting_html_tag as string) || 'h3';
  const description = (settings.sg_icon_description as string) || '';
  const btnLabel = (settings.sg_readmore_button_label as string) || '';
  const btnLink = ((settings.sg_readmore_button_link as { url?: string })?.url) || '';
  const badge = (settings.sg_badge_text as string) || '';
  const titleColor = resolveSetting(settings, 'st_content_title_color_responsive', resolvedStyles)
    || resolveSetting(settings, 'st_content_title_color', resolvedStyles) || 'inherit';
  const descColor = resolveSetting(settings, 'st_content_description_color_responsive', resolvedStyles)
    || resolveSetting(settings, 'st_content_description_color', resolvedStyles) || 'inherit';
  const iconColor = resolveSetting(settings, 'st_icon_color_responsive', resolvedStyles) || 'inherit';
  const iconSize = ((settings.st_icon_size_responsive as { size?: number })?.size) || ((settings.st_icon_size as { size?: number })?.size) || 40;
  const iconPadding = dimStr(settings.st_icon_padding_responsive);
  const iconBg = resolveSetting(settings, 'st_icon_bg_color_responsive', resolvedStyles) || '';
  const containerBg = resolveSetting(settings, 'st_container_background_background_color', resolvedStyles) || '';
  const containerBgB = resolveSetting(settings, 'st_container_background_background_color_b', resolvedStyles) || '';
  const containerRadius = dimStr(settings.st_container_border_radius_responsive) || '';
  const containerPadding = dimStr(settings.st_container_padding_responsive) || '';
  let iconHtml = '';
  if (iconType === 'image' && iconImage) {
    iconHtml = `<img src="${esc(iconImage)}" alt="" loading="lazy" style="width:${iconSize}px;height:${iconSize}px;object-fit:cover;${imgFallbackAttr()}" />`;
  } else if (icon) {
    iconHtml = `<i class="${esc((settings.sg_icon_header as { library?: string })?.library || 'fa')} ${esc((settings.sg_icon_header as { value?: string })?.value || '')}" style="font-size:${iconSize}px;color:${iconColor};${iconPadding ? `padding:${iconPadding};` : ''}${iconBg ? `background:${iconBg};` : ''}border-radius:50%;display:inline-flex;align-items:center;justify-content:center;" aria-hidden="true"></i>`;
  }
  const rowLayout = iconPosition === 'left' || iconPosition === 'right';
  const flex = rowLayout ? `display:flex;flex-direction:${iconPosition === 'right' ? 'row-reverse' : 'row'};gap:16px;align-items:flex-start;` : `text-align:${align};`;
  const gradient = containerBg && containerBgB
    ? `background:linear-gradient(${((settings.st_container_background_background_gradient_angle as { size?: number })?.size) ?? 135}deg, ${containerBgB}, ${containerBg});`
    : containerBg ? `background-color:${containerBg};` : '';
  return `<div class="jeg-elementor-kit jkit-icon-box" style="${gradient}${containerRadius ? `border-radius:${containerRadius};` : ''}${containerPadding ? `padding:${containerPadding};` : ''}position:relative;">
    ${badge ? `<span style="position:absolute;top:0;right:0;background:#f59e0b;color:#fff;font-size:0.7rem;font-weight:700;padding:4px 10px;border-radius:0 0 0 8px;letter-spacing:0.05em;">${esc(badge)}</span>` : ''}
    <div style="${flex}">
      ${iconHtml ? `<div class="icon-wrapper" style="flex-shrink:0;">${iconHtml}</div>` : ''}
      <div class="content-wrapper">
        ${titleText ? `<${titleTag} class="icon-box-title" style="color:${titleColor};margin:0 0 8px;font-size:1.25rem;">${esc(titleText)}</${titleTag}>` : ''}
        ${description ? `<p class="icon-box-description" style="color:${descColor};margin:0 0 12px;font-size:0.95rem;line-height:1.6;">${esc(description)}</p>` : ''}
        ${btnLabel && btnLink ? `<a href="${esc(btnLink)}" style="display:inline-block;margin-top:8px;font-weight:600;text-decoration:underline;text-underline-offset:4px;">${esc(btnLabel)}</a>` : ''}
      </div>
    </div>
  </div>`;
}

/** JKit button (`jkit_button`). */
function renderJkitButton(settings: Record<string, unknown>, resolvedStyles: ResolvedStyles): string {
  const label = (settings.sg_content_label as string) || 'Button';
  const link = ((settings.sg_content_link as { url?: string })?.url) || '#';
  const align = (settings.sg_setting_alignment_responsive as string) || (settings.sg_setting_alignment as string) || 'left';
  const bg = resolveSetting(settings, 'st_button_normal_background_background_color', resolvedStyles)
    || resolveSetting(settings, 'st_button_normal_background_background_color_b', resolvedStyles)
    || '#3B82F6';
  const hoverBg = resolveSetting(settings, 'st_button_hover_background_background_color', resolvedStyles) || bg;
  const color = resolveSetting(settings, 'st_button_normal_color_responsive', resolvedStyles)
    || resolveSetting(settings, 'st_button_normal_color', resolvedStyles) || '#fff';
  const hoverColor = resolveSetting(settings, 'st_button_hover_color_responsive', resolvedStyles) || color;
  const padding = dimStr(settings.st_button_padding_responsive) || '12px 24px';
  const radius = dimStr(settings.st_border_normal_border_radius_responsive) || '';
  const width = ((settings.st_button_width_responsive as { size?: number; unit?: string })?.size);
  const widthUnit = ((settings.st_button_width_responsive as { size?: number; unit?: string })?.unit) || 'px';
  const btnStyle = `background-color:${bg};color:${color};padding:${padding};${radius ? `border-radius:${radius};` : ''}${width ? `width:${width}${widthUnit};` : ''}border:none;cursor:pointer;font-weight:600;display:inline-block;text-align:center;text-decoration:none;`;
  return `<div class="jeg-elementor-kit jkit-button" style="text-align:${esc(align)};">
    <a href="${esc(link)}" style="${btnStyle}" onmouseover="this.style.backgroundColor='${hoverBg}';this.style.color='${hoverColor}';" onmouseout="this.style.backgroundColor='${bg}';this.style.color='${color}';">${esc(label)}</a>
  </div>`;
}

/** JKit fun fact (`jkit_fun_fact`): icon + animated number + title. */
function renderJkitFunFact(settings: Record<string, unknown>, resolvedStyles: ResolvedStyles): string {
  const iconType = (settings.sg_icon_type as string) || 'icon';
  const icon = renderIconEl(settings.sg_icon_choose);
  const iconImage = (settings.sg_icon_image as { url?: string } | undefined)?.url || '';
  const number = (settings.sg_content_number as string) || '0';
  const prefix = (settings.sg_content_number_prefix as string) || '';
  const suffix = (settings.sg_content_number_suffix as string) || '';
  const title = (settings.sg_content_title as string) || '';
  const titleTag = (settings.sg_setting_html_tag as string) || 'span';
  const superOn = (settings.sg_setting_enable_super as string) === 'yes';
  const superText = (settings.sg_content_super as string) || '';
  const align = (settings.sg_setting_alignment_responsive as string) || 'center';
  const numberColor = resolveSetting(settings, 'st_content_number_color_responsive', resolvedStyles) || 'inherit';
  const titleColor = resolveSetting(settings, 'st_content_title_color_responsive', resolvedStyles) || 'inherit';
  const iconColor = resolveSetting(settings, 'st_icon_color_responsive', resolvedStyles) || 'inherit';
  const iconSize = ((settings.st_icon_size_responsive as { size?: number })?.size) || 40;
  const numberTypo = buildPrefixedTypoStyle(settings, 'st_content_number_typography_content_typography', resolvedStyles);
  const titleTypo = buildPrefixedTypoStyle(settings, 'st_content_title_typography_content_typography', resolvedStyles);
  let iconHtml = '';
  if (iconType === 'image' && iconImage) {
    iconHtml = `<img src="${esc(iconImage)}" alt="" loading="lazy" style="width:${iconSize}px;height:${iconSize}px;object-fit:cover;${imgFallbackAttr()}" />`;
  } else if (icon) {
    iconHtml = `<i class="${esc((settings.sg_icon_choose as { library?: string })?.library || 'fa')} ${esc((settings.sg_icon_choose as { value?: string })?.value || '')}" style="font-size:${iconSize}px;color:${iconColor};" aria-hidden="true"></i>`;
  }
  return `<div class="jeg-elementor-kit jkit-funfact" style="text-align:${esc(align)};">
    ${iconHtml ? `<div class="funfact-icon" style="margin-bottom:12px;">${iconHtml}</div>` : ''}
    <div class="funfact-number" style="color:${numberColor};${numberTypo}">
      ${prefix ? `<span>${esc(prefix)}</span>` : ''}
      <span class="number" data-value="${esc(number)}" style="font-size:2.5rem;font-weight:700;line-height:1.1;">${esc(number)}</span>
      ${superOn && superText ? `<sup style="top:-0.6em;font-size:1rem;">${esc(superText)}</sup>` : ''}
      ${suffix ? `<span>${esc(suffix)}</span>` : ''}
    </div>
    ${title ? `<${titleTag} class="funfact-title" style="color:${titleColor};${titleTypo}margin-top:6px;display:block;">${esc(title)}</${titleTag}>` : ''}
  </div>`;
}

/** JKit post block (`jkit_post_block`): recent-posts grid. */
function renderJkitPostBlock(settings: Record<string, unknown>, resolvedStyles: ResolvedStyles): string {
  const columns = ((settings.sg_content_column_responsive as { size?: number })?.size) || 3;
  const number = ((settings.number_post as { size?: number })?.size) || ((settings.number_post as number) ?? 3);
  const excerptMore = (settings.sg_content_excerpt_more as string) || '...';
  const readMore = (settings.sg_content_readmore_text as string) || 'Read More';
  const categoryColor = resolveSetting(settings, 'st_category_color_responsive', resolvedStyles) || 'inherit';
  const titleColor = resolveSetting(settings, 'st_title_normal_color_responsive', resolvedStyles) || 'inherit';
  const excerptColor = resolveSetting(settings, 'st_excerpt_color_responsive', resolvedStyles) || 'inherit';
  const metaColor = resolveSetting(settings, 'st_meta_color_responsive', resolvedStyles) || '#999';
  const readmoreBg = resolveSetting(settings, 'st_readmore_normal_background_background_color', resolvedStyles) || '#3B82F6';
  const titleTypo = buildPrefixedTypoStyle(settings, 'st_title_normal_typography_content_typography', resolvedStyles);
  const titles = ['Design Trends for the New Year', 'How Automation Boosts Productivity', 'A Beginner\'s Guide to Web Design', 'Case Study: Scaling a Startup', 'The Future of AI in Business', 'Remote Work Essentials'];
  const posts = Array.from({ length: Math.min(number, 6) }, (_, i) => {
    const title = titles[i % titles.length];
    return `<article style="border:1px solid #e5e7eb;border-radius:8px;overflow:hidden;background:#fff;">
      <div style="aspect-ratio:16/10;background:linear-gradient(135deg,#cbd5e1,#94a3b8);"></div>
      <div style="padding:16px;">
        <span style="color:${categoryColor};font-size:0.75rem;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;">Category</span>
        <h3 style="margin:8px 0;color:${titleColor};font-size:1.05rem;${titleTypo}">${esc(title)}</h3>
        <p style="margin:0 0 12px;color:${excerptColor};font-size:0.9rem;line-height:1.5;">A short summary of this article will appear here.${esc(excerptMore)}</p>
        <div style="display:flex;justify-content:space-between;align-items:center;color:${metaColor};font-size:0.8rem;">
          <span>Author &middot; Date</span>
          <a href="#" style="display:inline-block;background:${readmoreBg};color:#fff;padding:6px 14px;border-radius:4px;text-decoration:none;font-size:0.8rem;">${esc(readMore)}</a>
        </div>
      </div>
    </article>`;
  }).join('');
  return `<div class="jeg-elementor-kit jkit-post-block">
    <div style="display:grid;grid-template-columns:repeat(${Math.min(columns, 3)},1fr);gap:20px;">${posts}</div>
  </div>`;
}

/** JKit nav menu (`jkit_nav_menu`): inline menu matching Jeg markup. */
function renderJkitNavMenu(settings: Record<string, unknown>, resolvedStyles: ResolvedStyles): string {
  const align = (settings.sg_menu_alignment_responsive as string) || 'center';
  const color = resolveSetting(settings, 'st_menu_item_text_normal_color_responsive', resolvedStyles) || 'inherit';
  const hoverColor = resolveSetting(settings, 'st_menu_item_text_hover_color_responsive', resolvedStyles) || color;
  const activeColor = resolveSetting(settings, 'st_menu_item_text_active_color_responsive', resolvedStyles) || hoverColor;
  const spacing = dimStr(settings.st_menu_item_spacing_responsive);
  const wrapperHeight = ((settings.st_menu_wrapper_height_responsive as { size?: number })?.size);
  const typo = buildPrefixedTypoStyle(settings, 'st_menu_item_typography_content_typography', resolvedStyles);
  const items = navItems(settings, ['Home', 'About', 'Services', 'Blog', 'Contact']).map(({ label: l, href, active }, i, all) =>
    `<a href="${esc(href)}" style="text-decoration:none;color:${(all.some((x) => x.active) ? active : i === 0) ? activeColor : color};font-weight:500;${typo}${spacing ? `padding:${spacing};` : 'padding:0 14px;'}" onmouseover="this.style.color='${hoverColor}'" onmouseout="this.style.color='${(all.some((x) => x.active) ? active : i === 0) ? activeColor : color}'">${esc(l)}</a>`).join('');
  return `<div class="jeg-elementor-kit jkit-nav-menu" style="text-align:${esc(align)};${wrapperHeight ? `height:${wrapperHeight}px;display:flex;align-items:center;` : ''}">
    <nav class="jkit-menu" aria-label="Menu" style="display:inline-flex;flex-wrap:wrap;">${items}</nav>
  </div>`;
}

// ============================================================================
// Per-widget CSS (control -> selector configs)
// ============================================================================

/** Widget-specific control -> selector CSS configs, keyed by widget type. */
const WIDGET_CSS_CONTROLS: Record<string, CssControl[]> = {
  heading: [
    { setting: 'title_color', selector: '{{WRAPPER}} .elementor-heading-title', property: 'color: {{VALUE}};', valueType: 'value', globalType: 'color' },
    { setting: 'align', selector: '{{WRAPPER}} .elementor-heading-title', property: 'text-align: {{VALUE}};', valueType: 'value', responsive: true },
  ],
  'text-editor': [
    { setting: 'align', selector: '{{WRAPPER}} .elementor-text-editor', property: 'text-align: {{VALUE}};', valueType: 'value', responsive: true },
  ],
  image: [
    { setting: 'align', selector: '{{WRAPPER}} .elementor-widget-container', property: 'text-align: {{VALUE}};', valueType: 'value', responsive: true },
    { setting: 'width', selector: '{{WRAPPER}} .elementor-image img', property: 'width: {{SIZE}}{{UNIT}};', valueType: 'size', responsive: true },
    { setting: 'image_border_radius', selector: '{{WRAPPER}} .elementor-image img', property: 'border-radius: {{VALUE}};', valueType: 'dimensions' },
  ],
  button: [
    { setting: 'align', selector: '{{WRAPPER}} .elementor-button-wrapper', property: 'text-align: {{VALUE}};', valueType: 'value', responsive: true },
    { setting: 'text_color', selector: '{{WRAPPER}} .elementor-button', property: 'color: {{VALUE}};', valueType: 'value', globalType: 'color' },
    { setting: 'background_color', selector: '{{WRAPPER}} .elementor-button', property: 'background-color: {{VALUE}};', valueType: 'value', globalType: 'color' },
    { setting: 'border_radius', selector: '{{WRAPPER}} .elementor-button', property: 'border-radius: {{VALUE}};', valueType: 'dimensions' },
    { setting: 'padding', selector: '{{WRAPPER}} .elementor-button', property: 'padding: {{VALUE}};', valueType: 'dimensions', responsive: true },
  ],
  icon: [
    { setting: 'primary_color', selector: '{{WRAPPER}} .elementor-icon', property: 'color: {{VALUE}};', valueType: 'value', globalType: 'color' },
    { setting: 'size', selector: '{{WRAPPER}} .elementor-icon', property: 'font-size: {{SIZE}}{{UNIT}};', valueType: 'size', responsive: true },
  ],
  'icon-box': [
    { setting: 'primary_color', selector: '{{WRAPPER}} .elementor-icon', property: 'color: {{VALUE}};', valueType: 'value', globalType: 'color' },
    { setting: 'title_color', selector: '{{WRAPPER}} .elementor-icon-box-title', property: 'color: {{VALUE}};', valueType: 'value', globalType: 'color' },
    { setting: 'description_color', selector: '{{WRAPPER}} .elementor-icon-box-description', property: 'color: {{VALUE}};', valueType: 'value', globalType: 'color' },
  ],
  'image-box': [
    { setting: 'title_color', selector: '{{WRAPPER}} .elementor-image-box-title', property: 'color: {{VALUE}};', valueType: 'value', globalType: 'color' },
    { setting: 'description_color', selector: '{{WRAPPER}} .elementor-image-box-description', property: 'color: {{VALUE}};', valueType: 'value', globalType: 'color' },
  ],
  'icon-list': [
    { setting: 'icon_color', selector: '{{WRAPPER}} .elementor-icon-list-icon i', property: 'color: {{VALUE}};', valueType: 'value', globalType: 'color' },
    { setting: 'text_color', selector: '{{WRAPPER}} .elementor-icon-list-text', property: 'color: {{VALUE}};', valueType: 'value', globalType: 'color' },
  ],
  divider: [
    { setting: 'color', selector: '{{WRAPPER}} .elementor-divider-separator', property: 'border-top-color: {{VALUE}};', valueType: 'value', globalType: 'color' },
    { setting: 'width', selector: '{{WRAPPER}} .elementor-divider-separator', property: 'width: {{SIZE}}%;', valueType: 'raw' },
  ],
  counter: [
    { setting: 'number_color', selector: '{{WRAPPER}} .elementor-counter-number', property: 'color: {{VALUE}};', valueType: 'value', globalType: 'color' },
    { setting: 'title_color', selector: '{{WRAPPER}} .elementor-counter-title', property: 'color: {{VALUE}};', valueType: 'value', globalType: 'color' },
  ],
  progress: [
    { setting: 'bar_color', selector: '{{WRAPPER}} .elementor-progress-fill', property: 'background-color: {{VALUE}};', valueType: 'value', globalType: 'color' },
    { setting: 'title_color', selector: '{{WRAPPER}} .elementor-progress-title', property: 'color: {{VALUE}};', valueType: 'value', globalType: 'color' },
  ],
  'star-rating': [
    { setting: 'stars_color', selector: '{{WRAPPER}} .elementor-star', property: 'color: {{VALUE}};', valueType: 'value', globalType: 'color' },
    { setting: 'title_color', selector: '{{WRAPPER}} .elementor-star-rating__title', property: 'color: {{VALUE}};', valueType: 'value', globalType: 'color' },
  ],
  testimonial: [
    { setting: 'testimonial_name_color', selector: '{{WRAPPER}} .elementor-testimonial__name', property: 'color: {{VALUE}};', valueType: 'value', globalType: 'color' },
    { setting: 'testimonial_content_color', selector: '{{WRAPPER}} .elementor-testimonial__content', property: 'color: {{VALUE}};', valueType: 'value', globalType: 'color' },
  ],
  'call-to-action': [
    { setting: 'background_color', selector: '{{WRAPPER}} .elementor-cta', property: 'background-color: {{VALUE}};', valueType: 'value', globalType: 'color' },
  ],
  alert: [
    { setting: 'title_color', selector: '{{WRAPPER}} .elementor-alert-title', property: 'color: {{VALUE}};', valueType: 'value', globalType: 'color' },
    { setting: 'description_color', selector: '{{WRAPPER}} .elementor-alert-description', property: 'color: {{VALUE}};', valueType: 'value', globalType: 'color' },
  ],
};

/**
 * Emit widget-specific CSS rules from settings into the Stylesheet, keyed by
 * the element's unique selector (`.elementor-element-{id}`). Settings that only
 * affect layout/color already handled by the widget renderer inline stay
 * inline; this covers the control->selector path Elementor generates.
 */
export function applyWidgetCss(
  widgetType: string,
  settings: Record<string, unknown>,
  wrapper: string,
  ss: Stylesheet,
  ctx: RenderContext
): void {
  const controls = WIDGET_CSS_CONTROLS[widgetType];
  if (controls) {
    applyCssControls(controls, settings, wrapper, ss, ctx.devices);
  }
}
