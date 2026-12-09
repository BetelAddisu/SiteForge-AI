/**
 * Element node rendering: section / column / container / widget wrappers.
 *
 * Structural renderers are faithful ports of the legacy renderer: each element
 * emits its own inline `style` (no space after the colon, matching Elementor's
 * PHP string output) via `buildContainerStyle`, an optional background-overlay
 * div via `renderBackgroundOverlay`, and the wrapper class system. The wrapper
 * classes are the DOM contract:
 *
 *   section   elementor-element elementor-element-{id} elementor-section
 *             elementor-{top|inner}-section elementor-section-boxed|full_width
 *   column    elementor-element elementor-element-{id} elementor-column
 *             elementor-col-{size} elementor-{top|inner}-column
 *   container elementor-element elementor-element-{id} e-con e-{parent|child}
 *   widget    elementor-element elementor-element-{id} elementor-widget
 *             elementor-widget-{name}
 */

import { motionFor } from './motion';
import { Stylesheet } from './stylesheet';
import { KitContext, type ResolvedStyles } from './kit';
import { applyCssControls, type CssControl, type Device } from './controls';
import { esc, attr, isYes, num, unitize, type SettingValue } from './values';
import {
  renderWidgetContent,
  applyWidgetCss,
  resolvedStylesFromKit,
  resolveGlobalColor,
  resolveGlobalTypography,
} from './widgets';
import { renderShapeDividerSvg } from './shapes';

export interface ElementorNode {
  id: string;
  elType: 'section' | 'column' | 'container' | 'widget';
  widgetType?: string;
  isInner?: boolean;
  settings?: Record<string, unknown>;
  elements?: ElementorNode[];
}

export interface RenderContext {
  ss: Stylesheet;
  kit: KitContext;
  devices: Device[];
  /** Depth of the current element; used for isInner heuristics. */
  depth: number;
  /** Renders a child node (used by nested widgets, e.g. nested-accordion/tabs). */
  renderChild?: (node: ElementorNode) => string;
  /**
   * Resolve an Elementor Pro `template` widget's `template_id` (a WordPress
   * post ID) to the referenced document's element tree. Mirrors Elementor's
   * `frontend->get_builder_content_for_display()`. Returns null when the
   * referenced template is missing/unavailable. When absent, template widgets
   * render their unsupported placeholder.
   */
  resolveTemplate?: (templateId: string) => ElementorNode[] | null;
  /** The site's pages, for navigation menu widgets (multi-page sites). */
  menu?: { label: string; href: string; active?: boolean }[];
  /**
   * IDs of templates currently being rendered (recursion guard). Shared by
   * reference across the whole render so an A -> B -> A cycle is detected and
   * broken instead of recursing forever.
   */
  templateStack?: string[];
}

// ============================================================================
// Color + dimension helpers (ported verbatim from the legacy renderer)
// ============================================================================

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
 * Resolve a setting that may be overridden by a global reference in __globals__.
 * Elementor stores global refs in settings.__globals__ as a map of
 * { settingKey: 'globals/colors?id=primary' | 'globals/typography?id=primary' }.
 * When present, the plain setting value is usually empty — so we must check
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

function dimVal(v: unknown, fallback = ''): string {
  if (v == null || v === '') return fallback;
  if (typeof v === 'number') return `${v}px`;
  if (typeof v === 'object') {
    const o = v as Record<string, unknown>;
    if (o.size != null && o.size !== '') return unitize(o.size, o.unit as string | undefined);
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
      const u = (o.unit as string) || 'px';
      const t = unitize(o.top, u);
      const r = unitize(o.right ?? o.top, u);
      const b = unitize(o.bottom ?? o.top, u);
      const l = unitize(o.left ?? o.right ?? o.top, u);
      return `${t} ${r} ${b} ${l}`;
    }
    if (o.size != null && o.size !== '') return unitize(o.size, o.unit as string | undefined);
  }
  const s = String(v).trim();
  return s === '' ? fallback : s;
}

/**
 * Build the inline style for an element's own box: background (color or
 * gradient shorthand), auto-contrast text color, padding, margin, border,
 * border-radius, box-shadow and opacity. Advanced widget styling lives under
 * "_"-prefixed keys (_padding, _background_*, _border_*, ...), which this
 * falls back to so cards/boxes keep their look in the preview.
 */
function buildContainerStyle(settings: Record<string, unknown>, resolvedStyles?: ResolvedStyles): string {
  const parts: string[] = [];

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
  } else if (bg === 'video') {
    // A video background shows its fallback/poster image as the element's own
    // background (Elementor renders the image behind the video). Without it the
    // element is transparent until the video loads — or forever in a static preview.
    const fallback = settings.background_video_fallback as { url?: string } | undefined;
    if (fallback?.url) {
      const position = (settings.background_position as string) || 'center center';
      const repeat = (settings.background_repeat as string) || 'no-repeat';
      const size = (settings.background_size as string) || 'cover';
      parts.push(`background-image:url(${esc(fallback.url)});background-position:${position};background-repeat:${repeat};background-size:${size}`);
    }
  }

  // Readable text color on this element: only emit when there is an actual
  // background, so descendants that don't set their own color inherit it.
  const effBg = getEffectiveBackgroundColor(settings, resolvedStyles);
  // An explicitly chosen "Text Color" (Section/Container typography tab) is
  // authoritative — templates use it to force light text over dark images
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

/**
 * Render the background overlay div(s) for an element: a solid color overlay,
 * a background-image overlay (kept above the element's own color but never
 * covering a background image — when both exist the image layers above), a
 * video background container, and any classic/gradient background_overlay_*.
 */
/** A value placed inside style="…": no quotes, angle brackets, semicolons or braces (they could end the attribute or the rule). */
const cssv = (v: unknown) => String(v ?? '').replace(/["'<>;{}\\]/g, '');

function renderBackgroundOverlay(settings: Record<string, unknown>, resolvedStyles?: ResolvedStyles): string {
  const bg = settings.background_background;
  let overlay = '';
  // The element's OWN background layer only exists when a background type is
  // selected; the dedicated background_overlay_* layer renders independently
  // (Elementor emits the overlay div even when no background_background is set).
  if (bg && bg !== 'none' && bg !== '') {
    const bgColor = resolvedStyles
      ? resolveSetting(settings, 'background_color', resolvedStyles)
      : (settings.background_color as string) || '';
    const bgImage = settings.background_image as { url?: string; id?: number } | undefined;
    const hasBgImage = bg === 'classic' && !!bgImage?.url;
    // A solid color overlay must NOT be painted when a background image is also
    // set, or it fully covers the image. When both exist the image layers above
    // the color (which stays as the element's own fallback via buildContainerStyle).
    if (bgColor && bg !== 'video' && !hasBgImage) {
      overlay += `<div class="elementor-background-overlay" style="background-color:${cssv(bgColor)};"></div>`;
    }
    if (hasBgImage) {
      const position = (settings.background_position as string) || 'center center';
      const repeat = (settings.background_repeat as string) || 'no-repeat';
      const size = (settings.background_size as string) || 'cover';
      overlay = `<div class="elementor-background-overlay" style="background-image:url(${esc(bgImage.url)});background-position:${cssv(position)};background-repeat:${cssv(repeat)};background-size:${cssv(size)};"></div>${overlay}`;
    }
    // Video background with optional poster-image fallback
    if (bg === 'video') {
      const videoLink = (settings.background_video_link as string) || '';
      const videoStart = (settings.background_video_start as { size?: number })?.size ?? 0;
      const overlayImage = settings.background_video_fallback as { url?: string } | undefined;
      if (videoLink) {
        let videoUrl = videoLink;
        const ytMatch = videoLink.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/)([^&\s]+)/);
        if (ytMatch) {
          videoUrl = `https://www.youtube.com/embed/${ytMatch[1]}?autoplay=1&mute=1&loop=1&playlist=${ytMatch[1]}&controls=0&start=${videoStart}`;
        }
        const poster = overlayImage?.url ? ` poster="${esc(overlayImage.url)}"` : '';
        overlay = `<div class="elementor-background-video-container">${ytMatch
          ? `<iframe src="${esc(videoUrl)}" class="elementor-background-video" frameborder="0" allow="autoplay;encrypted-media" allowfullscreen></iframe>`
          : `<video class="elementor-background-video" src="${esc(videoUrl)}" autoplay muted loop playsinline${poster}></video>`}</div>${overlay}`;
      }
    }
  }
  overlay += renderOverlayLayer(settings, resolvedStyles);
  return overlay;
}

/**
 * Render ONLY the dedicated background-overlay layer (Elementor's
 * "background_overlay_*" controls), which sits above the element's own
 * background. Used inside a column's widget-wrap where Elementor emits an
 * empty `.elementor-background-overlay` div; here it carries the inline styles
 * so the overlay renders in a static preview.
 */
function renderOverlayLayer(settings: Record<string, unknown>, resolvedStyles?: ResolvedStyles): string {
  let overlay = '';
  const overlayType = settings.background_overlay_background as string;
  if (overlayType === 'classic') {
    const overlayColor = resolvedStyles
      ? resolveSetting(settings, 'background_overlay_color', resolvedStyles)
      : (settings.background_overlay_color as string) || '';
    const overlayImage = settings.background_overlay_image as { url?: string; id?: number } | undefined;
    const opacity = (settings.background_overlay_opacity as { size?: number })?.size ?? 0.5;
    if (overlayImage?.url) {
      const position = (settings.background_overlay_position as string) || 'center center';
      const repeat = (settings.background_overlay_repeat as string) || 'no-repeat';
      const size = (settings.background_overlay_size as string) || 'cover';
      overlay += `<div class="elementor-background-overlay" style="background-image:url(${esc(overlayImage.url)});background-position:${cssv(position)};background-repeat:${cssv(repeat)};background-size:${cssv(size)};opacity:${cssv(opacity)};"></div>`;
    } else if (overlayColor) {
      overlay += `<div class="elementor-background-overlay" style="background-color:${cssv(overlayColor)};opacity:${cssv(opacity)};"></div>`;
    }
  } else if (overlayType === 'gradient') {
    const overlayColor = resolvedStyles
      ? resolveSetting(settings, 'background_overlay_color', resolvedStyles)
      : (settings.background_overlay_color as string) || '';
    const overlayColor2 = resolvedStyles
      ? resolveSetting(settings, 'background_overlay_color_b', resolvedStyles)
      : (settings.background_overlay_color_b as string) || '';
    if (overlayColor && overlayColor2) {
      const gradType = (settings.background_overlay_gradient_type as string) || 'linear';
      const angle = ((settings.background_overlay_gradient_angle as { size?: number })?.size) ?? 180;
      const pos = (settings.background_overlay_gradient_position as string) || 'center center';
      const grad = gradType === 'radial'
        ? `radial-gradient(at ${pos}, ${overlayColor}, ${overlayColor2})`
        : `linear-gradient(${angle}deg, ${overlayColor}, ${overlayColor2})`;
      const opacity = (settings.background_overlay_opacity as { size?: number })?.size ?? 0.5;
      overlay += `<div class="elementor-background-overlay" style="background-image:${cssv(grad)};opacity:${cssv(opacity)};"></div>`;
    }
  }
  return overlay;
}

// ============================================================================
// Wrapper class/attribute builders
// ============================================================================

function baseClasses(node: ElementorNode): string[] {
  const classes = ['elementor-element', `elementor-element-${node.id}`];
  const settings = node.settings || {};
  if (Array.isArray(settings.hide_on)) {
    for (const d of settings.hide_on) {
      if (d === 'desktop') classes.push('elementor-hidden-desktop');
      if (d === 'tablet') classes.push('elementor-hidden-tablet');
      if (d === 'mobile') classes.push('elementor-hidden-mobile');
      if (d === 'widescreen') classes.push('elementor-hidden-widescreen');
    }
  }
  if (settings._css_classes) classes.push(...String(settings._css_classes).split(/\s+/).filter(Boolean));
  if (settings.css_classes) classes.push(...String(settings.css_classes).split(/\s+/).filter(Boolean));
  // Advanced tab "Position" control -> Elementor's prefix_class mechanism adds
  // `elementor-absolute` / `elementor-fixed` to the wrapper (common-base.php).
  if (settings._position === 'absolute') classes.push('elementor-absolute');
  if (settings._position === 'fixed') classes.push('elementor-fixed');
  return classes;
}

function baseAttributes(node: ElementorNode, extraClasses: string[]): Record<string, string> {
  const settings = node.settings || {};
  const motion = motionFor(node);
  const attrs: Record<string, string> = {
    class: [...baseClasses(node), ...extraClasses, ...motion.classes].join(' '),
    ...motion.attrs,
  };
  if (settings._element_id) attrs.id = str(settings._element_id);
  return attrs;
}

function renderAttributes(attrs: Record<string, string>): string {
  return Object.entries(attrs)
    .map(([k, v]) => (v ? ` ${k}="${attr(v)}"` : ''))
    .join('');
}

function str(value: unknown): string {
  if (value == null) return '';
  return typeof value === 'string' ? value : String(value);
}

// ============================================================================
// Section
// ============================================================================

export function renderSection(node: ElementorNode, ctx: RenderContext, inColumn = false): string {
  const settings = node.settings || {};
  const resolvedStyles = resolvedStylesFromKit(ctx.kit);
  // A section is INNER only when it lives inside a column's widget-wrap.
  // Top-level sections contain columns too, so content can't tell them apart.
  // Honor the data model's isInner flag when present (it is authoritative).
  const isInner = typeof node.isInner === 'boolean' ? node.isInner : inColumn;
  const layout = (settings.layout as string) || 'boxed';
  const height = (settings.height as string) || 'default';
  const gap = (settings.gap as string) || 'default';
  const stretch = isYes(settings.stretch_section);

  const classes = [
    'elementor-section',
    isInner ? 'elementor-inner-section' : 'elementor-top-section',
    layout === 'full_width' ? 'elementor-section-full_width' : 'elementor-section-boxed',
    `elementor-section-height-${height}`,
  ];
  if (settings.content_position) classes.push(`elementor-section-items-${settings.content_position}`);
  if (settings.align) classes.push(`elementor-section-content-${settings.align}`);
  if (stretch) classes.push('elementor-section-stretched');

  applyCssControls(POSITIONING_CSS_CONTROLS, settings, `.elementor-element-${node.id}`, ctx.ss, ctx.devices);

  let sectionStyle = buildContainerStyle(settings, resolvedStyles);
  // Honor the section height modes Elementor actually emits. Without this the
  // min-height/full-height sections collapse or render at the wrong height.
  if (height === 'fit_to_screen') {
    sectionStyle = `${sectionStyle};min-height:100vh`.replace(/^;/, '');
  } else if (height === 'min_height') {
    const minHeight = dimVal(settings.min_height) || dimVal(settings.min_height_size);
    if (minHeight) sectionStyle = `${sectionStyle};min-height:${minHeight}`.replace(/^;/, '');
  } else if (height === 'custom') {
    const customHeight = dimVal(settings.custom_height);
    if (customHeight) sectionStyle = `${sectionStyle};height:${customHeight}`.replace(/^;/, '');
  }

  const attrs = baseAttributes(node, classes);
  attrs['data-id'] = node.id;
  attrs['data-element_type'] = 'section';
  attrs['data-e-type'] = 'section';
  if (sectionStyle) attrs.style = sectionStyle;

  const bgOverlay = renderBackgroundOverlay(settings, resolvedStyles);
  const children = (node.elements || []).map(c => renderNode(c, { ...ctx, depth: ctx.depth + 1 }, false)).join('\n');
  const shapeTop = renderShapeDividers(settings, 'top');
  const shapeBottom = renderShapeDividers(settings, 'bottom');

  const htmlTag = (settings.html_tag as string) || 'section';
  return `<${htmlTag}${renderAttributes(attrs)}>
${bgOverlay}
${shapeTop}
<div class="elementor-container elementor-column-gap-${gap}">
  ${children}
</div>
${shapeBottom}
</${htmlTag}>`;
}

function renderShapeDividers(settings: Record<string, unknown>, position: 'top' | 'bottom'): string {
  const shape = settings[`shape_divider_${position}`] as string | undefined;
  if (!shape || shape === 'none' || shape === '') return '';
  const negative = settings[`shape_divider_${position}_negative`] === 'yes';
  return `<div class="elementor-shape elementor-shape-${position}" data-negative="${negative ? 'true' : 'false'}">${renderShapeDividerSvg(shape)}</div>`;
}

// ============================================================================
// Column
// ============================================================================

function columnSize(settings: Record<string, unknown>): number {
  const inlineSize = settings._inline_size ?? settings._inline_size_desktop;
  if (inlineSize != null && inlineSize !== '') {
    const n = typeof inlineSize === 'number' ? inlineSize : parseFloat(String(inlineSize));
    if (Number.isFinite(n) && n > 0) return n;
  }
  const columnSize = settings._column_size;
  if (columnSize != null) {
    const n = num(columnSize);
    if (n > 0) return n;
  }
  return 100;
}

function colClass(size: number): string {
  // Elementor's grid classes; arbitrary percentages snap to the nearest
  // supported size (Elementor does the same with `get_columns_class()`).
  const sizes = [10, 11, 12, 14, 16, 20, 25, 30, 33, 40, 50, 60, 66, 70, 75, 80, 83, 90, 100];
  const clamped = Math.min(100, Math.max(size, 0));
  let best = 100;
  for (const n of sizes) {
    if (Math.abs(n - clamped) < Math.abs(best - clamped)) best = n;
  }
  return `elementor-col-${best}`;
}

export function renderColumn(node: ElementorNode, ctx: RenderContext, inColumn = false): string {
  const settings = node.settings || {};
  const resolvedStyles = resolvedStylesFromKit(ctx.kit);
  const isInner = typeof node.isInner === 'boolean' ? node.isInner : node.elements?.some(e => e.elType === 'column') || false;

  const size = columnSize(settings);
  const classes = ['elementor-column', colClass(size), isInner ? 'elementor-inner-column' : 'elementor-top-column'];

  applyCssControls(POSITIONING_CSS_CONTROLS, settings, `.elementor-element-${node.id}`, ctx.ss, ctx.devices);

  const colStyle = buildContainerStyle(settings, resolvedStyles);

  const attrs = baseAttributes(node, classes);
  attrs['data-id'] = node.id;
  attrs['data-element_type'] = 'column';
  attrs['data-e-type'] = 'column';
  if (colStyle) attrs.style = colStyle;

  const children = (node.elements || []).map(c => renderNode(c, { ...ctx, depth: ctx.depth + 1 }, true)).join('\n');
  const hasChildren = (node.elements || []).length > 0;
  // Elementor paints the column's background + dedicated background_overlay_*
  // inside the widget-wrap, with the overlay div above the column's own
  // background but below the widget content.
  const bgOverlay = renderBackgroundOverlay(settings, resolvedStyles);
  return `<div${renderAttributes(attrs)}>
  <div class="elementor-widget-wrap${hasChildren ? ' elementor-element-populated' : ''}">
  ${bgOverlay}
  ${children}
  </div>
</div>`;
}

// ============================================================================
// Container
// ============================================================================

/** Convert Elementor's `flex_gap` object (`{column,row,isLinked,unit,size}`) to
 * the `--gap`/`--row-gap`/`--column-gap` CSS variables Elementor emits. */
function flexGapCssVars(gap: unknown): string {
  if (!gap || typeof gap !== 'object') return '';
  const g = gap as { column?: unknown; row?: unknown; size?: unknown; unit?: unknown };
  const unit = typeof g.unit === 'string' && g.unit ? g.unit : 'px';
  const rowRaw = g.row ?? g.size;
  const colRaw = g.column ?? g.size;
  const fmt = (v: unknown): string => (v === undefined || v === null || v === '') ? '' : `${v}${unit}`;
  const r = fmt(rowRaw);
  const c = fmt(colRaw);
  if (!r && !c) return '';
  return `--gap:${r || '0'} ${c || '0'};--row-gap:${r || '0'};--column-gap:${c || '0'};`;
}

/** `{size, unit}` → CSS length, or null when empty. */
export function sizeToCss(v: unknown): string | null {
  if (v === undefined || v === null || v === '') return null;
  if (typeof v === 'object') {
    const o = v as { size?: unknown; unit?: unknown };
    if (o.size === undefined || o.size === null || o.size === '') return null;
    const n = parseFloat(String(o.size));
    if (Number.isNaN(n)) return null;
    return `${n}${(o.unit as string) || 'px'}`;
  }
  const n = parseFloat(String(v));
  return Number.isNaN(n) ? null : `${n}px`;
}

export function renderContainer(node: ElementorNode, ctx: RenderContext, inColumn = false): string {
  const settings = node.settings || {};
  const resolvedStyles = resolvedStylesFromKit(ctx.kit);
  const isChild = node.isInner === true || ctx.depth > 0 || inColumn;

  const isBoxed = (settings.content_width as string) !== 'full';
  // Elementor's container direction defaults to column (items stack) when unset.
  const flexDir = (settings.flex_direction as string) || 'column';
  const classes = ['e-con', isChild ? 'e-child' : 'e-parent', isBoxed ? 'e-con-boxed' : 'e-con-full'];
  if (flexDir) classes.push(`e-con-${flexDir}`);
  if (settings.content_position) classes.push(`e-con-${settings.content_position}`);

  // Elementor stores container flex layout under `flex_*`-prefixed keys and
  // emits them as CSS variables on the `.e-con` element, consumed by the base
  // `.e-con` rules (see `controls/groups/flex-container.php` + frontend.css).
  const flexVars: string[] = [];
  if (flexDir) {
    flexVars.push(`--flex-direction:${flexDir}`);
    flexVars.push(`--flex-wrap-mobile:${flexDir === 'row-reverse' ? 'wrap-reverse' : 'wrap'}`);
  }
  const justify = (settings.flex_justify_content as string) || (settings.justify_content as string) || '';
  if (justify) flexVars.push(`--justify-content:${justify}`);
  const align = (settings.flex_align_items as string) || (settings.align_items as string) || '';
  if (align) flexVars.push(`--align-items:${align}`);
  else if (settings.content_position) {
    const posMap: Record<string, string> = { top: 'flex-start', middle: 'center', bottom: 'flex-end', center: 'center' };
    flexVars.push(`--align-items:${posMap[String(settings.content_position)] || String(settings.content_position)}`);
  }
  const flexWrap = (settings.flex_wrap as string) || '';
  if (flexWrap) flexVars.push(`--flex-wrap:${flexWrap}`);
  const flexAlignContent = (settings.flex_align_content as string) || '';
  if (flexAlignContent) flexVars.push(`--align-content:${flexAlignContent}`);
  const gapVars = flexGapCssVars(settings.flex_gap);
  if (gapVars) flexVars.push(gapVars);
  // Container width (e.g. 45% / 55% side-by-side columns) and boxed content width.
  const widthCss = sizeToCss(settings.width);
  if (widthCss) flexVars.push(`--width:${widthCss}`);
  const boxedCss = sizeToCss(settings.boxed_width);
  if (boxedCss) flexVars.push(`--content-width:${boxedCss}`);

  applyCssControls(POSITIONING_CSS_CONTROLS, settings, `.elementor-element-${node.id}`, ctx.ss, ctx.devices);

  const conStyleParts: string[] = [];
  const baseStyle = buildContainerStyle(settings, resolvedStyles);
  if (baseStyle) conStyleParts.push(baseStyle);
  if (flexVars.length) conStyleParts.push(flexVars.join(';'));
  const conStyle = conStyleParts.join(';');

  const attrs = baseAttributes(node, classes);
  attrs['data-id'] = node.id;
  attrs['data-element_type'] = 'container';
  attrs['data-e-type'] = 'container';
  if (conStyle) attrs.style = conStyle;

  const bgOverlay = renderBackgroundOverlay(settings, resolvedStyles);
  const children = (node.elements || []).map(c => renderNode(c, { ...ctx, depth: ctx.depth + 1 }, false)).join('\n');
  const shapeTop = renderShapeDividers(settings, 'top');
  const shapeBottom = renderShapeDividers(settings, 'bottom');
  const inner = isBoxed ? `<div class="e-con-inner">\n  ${children}\n  </div>` : children;
  const htmlTag = (settings.html_tag as string) || 'div';
  return `<${htmlTag}${renderAttributes(attrs)}>
  ${bgOverlay}${shapeTop}
  ${inner}
  ${shapeBottom}
</${htmlTag}>`;
}

// ============================================================================
// Widget
// ============================================================================

export function renderWidget(node: ElementorNode, ctx: RenderContext): string {
  const settings = node.settings || {};
  const ss = ctx.ss;
  const resolvedStyles = resolvedStylesFromKit(ctx.kit);
  const widgetType = node.widgetType || 'text-editor';

  const wrapper = `.elementor-element-${node.id}`;
  const content = renderWidgetContent(node, ctx);

  // Advanced widget settings (Elementor "Advanced" tab): _margin/_padding/_background/_border/positioning/...
  applyCssControls(advancedCssControls(), settings, wrapper, ss, ctx.devices);
  // Widget-specific CSS (from the widget's control -> selectors config)
  applyWidgetCss(widgetType, settings, wrapper, ss, ctx);

  const classes = ['elementor-widget', `elementor-widget-${widgetType}`];
  const align = settings.align as string | undefined;
  if (align && align !== 'default') classes.push(`elementor-align-${align}`);

  const attrs = baseAttributes(node, classes);
  attrs['data-id'] = node.id;
  attrs['data-element_type'] = 'widget';
  attrs['data-e-type'] = 'widget';
  const skin = settings._skin ? String(settings._skin) : 'default';
  attrs['data-widget_type'] = `${widgetType}.${skin}`;
  const dataSettings = widgetDataSettings(node, ctx);
  if (dataSettings) attrs['data-settings'] = dataSettings;
  const widgetStyle = buildContainerStyle(settings, resolvedStyles);
  if (widgetStyle) attrs.style = widgetStyle;

  return `<div${renderAttributes(attrs)}>
  <div class="elementor-widget-container">
  ${content}
  </div>
</div>`;
}

/** True when the element's Advanced "Position" control is absolute or fixed. */
function isAbsoluteOrFixed(settings: Record<string, unknown>): boolean {
  const p = settings._position;
  return p === 'absolute' || p === 'fixed';
}

/** Horizontal/vertical offset orientation; defaults to 'start' like Elementor. */
function offsetOrientation(settings: Record<string, unknown>, axis: 'h' | 'v'): 'start' | 'end' {
  const key = axis === 'h' ? '_offset_orientation_h' : '_offset_orientation_v';
  return settings[key] === 'end' ? 'end' : 'start';
}

/**
 * Advanced-tab positioning controls (Elementor `common-base.php`
 * register_position_controls): absolute/fixed offsets, z-index, and flex
 * align-self. Applied to every element type. The `_offset_orientation_h/v`
 * controls select between `_offset_x` -> left / `_offset_x_end` -> right and
 * `_offset_y` -> top / `_offset_y_end` -> bottom, exactly like Elementor's
 * `body:not(.rtl) {{WRAPPER}}` / `{{WRAPPER}}` selector pairs.
 */
const POSITIONING_CSS_CONTROLS: CssControl[] = [
  {
    setting: '_offset_x', selector: '{{WRAPPER}}', property: 'left: {{SIZE}}{{UNIT}};',
    valueType: 'size', responsive: true,
    condition: (s) => isAbsoluteOrFixed(s) && offsetOrientation(s, 'h') === 'start',
  },
  {
    setting: '_offset_x_end', selector: '{{WRAPPER}}', property: 'right: {{SIZE}}{{UNIT}};',
    valueType: 'size', responsive: true,
    condition: (s) => isAbsoluteOrFixed(s) && offsetOrientation(s, 'h') === 'end',
  },
  {
    setting: '_offset_y', selector: '{{WRAPPER}}', property: 'top: {{SIZE}}{{UNIT}};',
    valueType: 'size', responsive: true,
    condition: (s) => isAbsoluteOrFixed(s) && offsetOrientation(s, 'v') === 'start',
  },
  {
    setting: '_offset_y_end', selector: '{{WRAPPER}}', property: 'bottom: {{SIZE}}{{UNIT}};',
    valueType: 'size', responsive: true,
    condition: (s) => isAbsoluteOrFixed(s) && offsetOrientation(s, 'v') === 'end',
  },
  {
    setting: '_z_index', selector: '{{WRAPPER}}', property: 'z-index: {{VALUE}};',
    valueType: 'raw', responsive: true,
  },
  {
    // Elementor gates vertical align on a non-empty Width control + no Position.
    setting: '_element_vertical_align', selector: '{{WRAPPER}}', property: 'align-self: {{VALUE}};',
    valueType: 'value', responsive: true,
    condition: (s) => !isAbsoluteOrFixed(s) && !!s._element_width,
  },
  {
    // Flex-container child align-self (container `_flex_*` advanced controls).
    setting: '_flex_align_self', selector: '{{WRAPPER}}', property: 'align-self: {{VALUE}};',
    valueType: 'value', responsive: true,
  },
];

function advancedCssControls(): CssControl[] {
  const w = `{{WRAPPER}}`;
  return [
    { setting: '_margin', selector: w, property: 'margin: {{VALUE}};', valueType: 'dimensions', responsive: true },
    { setting: '_padding', selector: w, property: 'padding: {{VALUE}};', valueType: 'dimensions', responsive: true },
    { setting: '_border_border', selector: w, property: 'border-style: {{VALUE}};', valueType: 'value' },
    { setting: '_border_width', selector: w, property: 'border-width: {{TOP}}{{UNIT}} {{RIGHT}}{{UNIT}} {{BOTTOM}}{{UNIT}} {{LEFT}}{{UNIT}};', valueType: 'dimensions' },
    { setting: '_border_color', selector: w, property: 'border-color: {{VALUE}};', valueType: 'value', globalType: 'color' },
    { setting: '_border_radius', selector: w, property: 'border-radius: {{TOP}}{{UNIT}} {{RIGHT}}{{UNIT}} {{BOTTOM}}{{UNIT}} {{LEFT}}{{UNIT}};', valueType: 'dimensions' },
    { setting: '_background_background', selector: w, property: '', valueType: 'value' },
    { setting: '_background_color', selector: w, property: 'background-color: {{VALUE}};', valueType: 'value', globalType: 'color', condition: (s) => s._background_background !== 'gradient' },
    ...POSITIONING_CSS_CONTROLS,
  ];
}

function widgetDataSettings(node: ElementorNode, ctx: RenderContext): string {
  const settings = node.settings || {};
  const out: Record<string, unknown> = {};
  switch (node.widgetType) {
    case 'slides':
      out.autoplay = settings.autoplay === 'yes';
      break;
    case 'counter':
      break;
  }
  return Object.keys(out).length ? JSON.stringify(out) : '';
}

// ============================================================================
// Dispatch
// ============================================================================

export function renderNode(node: ElementorNode, ctx: RenderContext, inColumn = false): string {
  ctx.renderChild = (n) => renderNode(n, ctx, false);
  switch (node.elType) {
    case 'section':
      return renderSection(node, ctx, inColumn);
    case 'column':
      return renderColumn(node, ctx, inColumn);
    case 'container':
      return renderContainer(node, ctx, inColumn);
    case 'widget':
      return renderWidget(node, ctx);
    default:
      return '';
  }
}
