/**
 * Full document assembly.
 *
 * Renders the complete preview HTML document: head (fonts, Font Awesome,
 * Lottie), the global kit custom properties + theme styles, the element tree
 * via `renderNode`, the static Elementor base stylesheet, responsive
 * overrides, keyframe animations, and the interactive bootstrap script.
 *
 * The engine's Stylesheet collects all per-element rules (wrapper-scoped
 * selectors from control->selector configs) and is emitted into the same
 * `<style>` block, so per-widget settings become stylesheet rules exactly like
 * Elementor's `print_element_css()`.
 */

import { MOTION_SCRIPT, motionCss, usedAnimations } from './motion';
import { Stylesheet, deviceMedia } from './stylesheet';
import { renderNode, type ElementorNode, type RenderContext } from './elements';
import {
  buildKitContext,
  buildKitCssVars,
  buildKitThemeCss,
  resolveKitStyles,
  type ElementorKitStyles,
  type ResolvedStyles,
} from './kit';
import { collectResponsiveCss, type ResponsiveNode } from '../responsive';
import { esc, upgradeAssetUrls } from './values';
import { resolvedStylesFromKit } from './widgets';
import { ethiopicFaces, ethiopicFontScript, fontFamiliesInCss, fontFamiliesInElementor, googleFontsHref, hasEthiopic, uploadedFaces, type FontFace } from '../../fonts/web-fonts';

export interface BrandTokens {
  colors?: { primary?: string; secondary?: string; accent?: string };
  typography?: { headingFont?: string; bodyFont?: string };
}

export interface RenderDocumentOptions {
  title?: string;
  brandTokens?: BrandTokens;
  globalKitPageSettings?: Record<string, unknown>;
  /** Kit extractor provided by the caller (render.ts owns the walking logic). */
  extractKit: (elements: ElementorNode[], pageSettings?: Record<string, unknown>) => ElementorKitStyles;
  /**
   * Resolve Elementor Pro `template` widget references (see `RenderContext`).
   * When absent, `template` widgets render their unsupported placeholder.
   */
  resolveTemplate?: (templateId: string) => ElementorNode[] | null;
  /** The site's pages for navigation menus. */
  menu?: { label: string; href: string; active?: boolean }[];
  /**
   * Uploaded brand fonts (@font-face; never sent to Google Fonts) and where the Amharic font is.
   * ethiopicSrc is only used when the page contains Ethiopic letters (a function: read lazily).
   */
  fonts?: { faces?: FontFace[]; ethiopicSrc?: string | (() => string | null) };
}

/**
 * Neutralise "<" inside the generated stylesheet so no value (kit settings,
 * copied-site fonts, widget settings) can close the <style> element and inject
 * markup. "\3c " is the CSS escape for "<", harmless in real CSS.
 */
export function guardCss(css: string): string {
  return css.replace(/</g, '\\3c ');
}

export function renderDocument(elements: ElementorNode[], options: RenderDocumentOptions): string {
  const brandTokens = options?.brandTokens;
  const kitStyles = options.extractKit(elements, options?.globalKitPageSettings);
  const resolved = resolveKitStyles(kitStyles);
  const pageSettings = options?.globalKitPageSettings;

  const primary = resolved.colors.primary || brandTokens?.colors?.primary || '#3B82F6';
  const secondary = resolved.colors.secondary || brandTokens?.colors?.secondary || '#1e40af';
  const headingFont = resolved.defaultFonts.heading || brandTokens?.typography?.headingFont || 'system-ui, sans-serif';
  const bodyFont = resolved.defaultFonts.body || brandTokens?.typography?.bodyFont || 'system-ui, sans-serif';

  // Build a Google Fonts link from the kit's and the widgets' font families (uploaded fonts left out).
  const kitFonts = new Set<string>();
  Object.values(resolved.typography).forEach(t => { if (t.fontFamily) kitFonts.add(t.fontFamily); });
  kitFonts.add(headingFont); kitFonts.add(bodyFont);
  fontFamiliesInElementor(elements, kitFonts);
  kitFonts.add('Roboto');
  const uploaded = (options.fonts?.faces ?? []).map((f) => f.family);
  const fontsHref = googleFontsHref(kitFonts, uploaded);
  const googleFontsLink = fontsHref ? `<link href="${esc(fontsHref)}" rel="stylesheet" />` : '';

  // ---- Engine stylesheet (per-element rules, wrapper-scoped selectors) ----
  const ss = new Stylesheet();

  // Theme styles scoped to body (global kit: body text, headings, buttons, forms, links)
  buildKitThemeCss(pageSettings || {}, resolved.colors, ss, 'body');

  // ---- Element tree ----
  const ctx: RenderContext = {
    ss,
    kit: buildKitContext(resolved, pageSettings),
    devices: ['desktop', 'tablet', 'mobile'],
    depth: 0,
    resolveTemplate: options?.resolveTemplate,
    menu: options?.menu,
    templateStack: [],
  };

  const body = elements.length > 0
    ? `<div class="elementor elementor-page">
  <div class="elementor-section-wrap">
    ${elements.map(n => renderNode(n, ctx)).join('\n')}
  </div>
</div>`
    : `<div class="elementor elementor-page"><div class="elementor-section-wrap"><div style="padding:80px 24px;text-align:center;color:#666;font-size:1rem;">No content to preview yet.</div></div></div>`;

  // ---- Generated CSS (engine) + static Elementor base CSS ----
  const generatedCss = ss.toString();

  // The static base stylesheet (kept in the engine for parity with the
  // original assembly; per-element rules are appended before it so later
  // rules win on conflict, matching Elementor's cascade order).
  const staticCss = buildStaticCss(primary, secondary, headingFont, bodyFont, elements);

  const cssVars = buildKitCssVars(resolved, kitStyles.defaultGenericFonts || 'Sans-serif');

  // Uploaded brand fonts, and Amharic letters for every font on the page (only when it has Amharic).
  let fontFaceCss = uploadedFaces(options.fonts?.faces ?? []);
  let fontScript = '';
  const ethSrc = options.fonts?.ethiopicSrc;
  if (ethSrc && hasEthiopic(body)) {
    const src = typeof ethSrc === 'function' ? ethSrc() : ethSrc;
    const families = [...kitFonts, ...fontFamiliesInCss(generatedCss), ...fontFamiliesInCss(staticCss), 'Roboto'];
    // A data URL would be repeated once per family (MBs), so the frame builds the faces from one copy.
    if (src?.startsWith('data:')) fontScript = ethiopicFontScript(families, src);
    else if (src) fontFaceCss += '\n' + ethiopicFaces(families, src);
  }

  return upgradeAssetUrls(`<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${esc(options?.title || 'Website Preview')}</title>
${googleFontsLink}
${fontFaceCss ? `<style id="sf-font-faces">${guardCss(fontFaceCss)}</style>` : ''}
${fontScript}
<link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.2/css/all.min.css" />
<script src="https://cdnjs.cloudflare.com/ajax/libs/lottie-web/5.12.2/lottie.min.js" defer></script>
<style>${guardCss(`
  *, *::before, *::after { box-sizing: border-box; }
  body { margin: 0; padding: 0; font-family: ${bodyFont}, 'Roboto', sans-serif; line-height: 1.5; color: ${resolved.colors.text || '#333333'}; background: ${resolved.pageBackground || '#fff'}; }
  a { box-shadow: none; text-decoration: none; }
  img { height: auto; max-width: 100%; border: none; border-radius: 0; box-shadow: none; }
  hr { margin: 0; background-color: transparent; }
  embed, iframe, object, video { max-width: 100%; width: 100%; margin: 0; line-height: 1; border: none; }

  :root {
    ${cssVars}
  }

  ${staticCss}

  ${generatedCss}

  ${motionCss(usedAnimations(elements))}
`)}</style>
</head>
<body>
${body}
<script>${MOTION_SCRIPT}</script>
<script>
(function() {
  // Counter count-up animation
  var counters = document.querySelectorAll('.elementor-counter-number[data-target]');
  counters.forEach(function(el) {
    var target = parseInt(el.getAttribute('data-target')) || 0;
    if (target === 0) return;
    var step = Math.max(1, Math.floor(target / 60));
    var current = 0;
    el.classList.add('elementor-counter-number-animate');
    function tick() {
      current += step;
      if (current >= target) { current = target; el.textContent = current; return; }
      el.textContent = current;
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  });

  // ElementsKit funfact number count-up
  var funfactNums = document.querySelectorAll('.number-percentage[data-value]');
  funfactNums.forEach(function(el) {
    var target = parseFloat(el.getAttribute('data-value')) || 0;
    if (target === 0) return;
    var duration = parseInt(el.getAttribute('data-animation-duration')) || 3500;
    var start = null;
    function step(ts) {
      if (!start) start = ts;
      var progress = Math.min((ts - start) / duration, 1);
      var val = Math.floor(progress * target);
      el.textContent = val;
      if (progress < 1) requestAnimationFrame(step);
      else el.textContent = target;
    }
    requestAnimationFrame(step);
  });

  // Accordion toggle
  var accordionTitles = document.querySelectorAll('.elementor-tab-title');
  accordionTitles.forEach(function(title) {
    title.addEventListener('click', function() {
      var content = this.nextElementSibling;
      var isOpen = content.style.display !== 'none';
      var parent = this.closest('.elementor-accordion');
      if (parent) {
        parent.querySelectorAll('.elementor-tab-content').forEach(function(c) { c.style.display = 'none'; });
        parent.querySelectorAll('.elementor-tab-title').forEach(function(t) { t.classList.remove('elementor-active'); });
      }
      if (!isOpen) {
        content.style.display = 'block';
        this.classList.add('elementor-active');
      }
    });
  });

  // --- Slide carousel (slides widget) ---
  function initSlideCarousel(wrapper) {
    var slides = wrapper.querySelectorAll('.swiper-wrapper.elementor-slides > .swiper-slide');
    var dots = wrapper.querySelectorAll('.swiper-pagination-bullet');
    var prev = wrapper.querySelector('.elementor-swiper-button-prev');
    var next = wrapper.querySelector('.elementor-swiper-button-next');
    var current = 0, total = slides.length;
    if (total === 0) return;
    function show(idx) {
      idx = (idx + total) % total;
      slides.forEach(function(s) { s.classList.remove('sf-active'); });
      dots.forEach(function(d) { d.classList.remove('swiper-pagination-bullet-active'); });
      slides[idx].classList.add('sf-active');
      dots[idx].classList.add('swiper-pagination-bullet-active');
      current = idx;
    }
    if (slides[0]) { slides[0].classList.add('sf-active'); }
    if (next) next.addEventListener('click', function() { show(current + 1); });
    if (prev) prev.addEventListener('click', function() { show(current - 1); });
    dots.forEach(function(dot) {
      dot.addEventListener('click', function() { show(parseInt(this.getAttribute('data-slide'))); });
    });
    // Only auto-advance when the widget's autoplay control is enabled.
    if (wrapper.getAttribute('data-autoplay')) setInterval(function() { show(current + 1); }, 5000);
  }
  document.querySelectorAll('.elementor-slides-wrapper.sf-carousel').forEach(initSlideCarousel);

  // Image carousel (scrollable swiper with dots + arrows)
  var imgCarousels = document.querySelectorAll('.elementor-image-carousel-wrapper .swiper-wrapper');
  imgCarousels.forEach(function(track) {
    var wrapper = track.closest('.elementor-main-swiper');
    if (!wrapper) return;
    var slides = track.querySelectorAll('.swiper-slide');
    if (slides.length < 2) return;
    var bullets = wrapper.querySelectorAll('.swiper-pagination-bullet');
    var prev = wrapper.querySelector('.elementor-swiper-button-prev');
    var next = wrapper.querySelector('.elementor-swiper-button-next');
    function updateActiveDot() {
      var trackRect = track.getBoundingClientRect();
      var activeIdx = 0;
      slides.forEach(function(s, idx) {
        var rect = s.getBoundingClientRect();
        if (rect.left >= trackRect.left && rect.left < trackRect.left + trackRect.width / 2) {
          activeIdx = idx;
        }
      });
      bullets.forEach(function(d, i) { d.classList.toggle('swiper-pagination-bullet-active', i === activeIdx); });
    }
    bullets.forEach(function(dot) {
      dot.addEventListener('click', function() {
        var idx = parseInt(this.getAttribute('data-slide'));
        var slideEl = slides[idx];
        if (slideEl) slideEl.scrollIntoView({ behavior: 'smooth', inline: 'start', block: 'nearest' });
        bullets.forEach(function(d) { d.classList.remove('swiper-pagination-bullet-active'); });
        this.classList.add('swiper-pagination-bullet-active');
      });
    });
    track.addEventListener('scroll', updateActiveDot);
    function step(dir) {
      var amount = track.clientWidth;
      var maxScroll = track.scrollWidth - track.clientWidth;
      var nextScroll = dir === 'next'
        ? Math.min(track.scrollLeft + amount, maxScroll)
        : Math.max(track.scrollLeft - amount, 0);
      track.scrollTo({ left: nextScroll, behavior: 'smooth' });
    }
    if (next) next.addEventListener('click', function() { step('next'); });
    if (prev) prev.addEventListener('click', function() { step('prev'); });
    // Autoplay (Elementor's default): advance, wrap to the start, pause on hover / while editing.
    var root = track.closest('[data-autoplay]');
    var delay = root ? parseInt(root.getAttribute('data-autoplay')) || 5000 : 0;
    if (delay) {
      var hover = false;
      track.addEventListener('mouseenter', function() { hover = true; });
      track.addEventListener('mouseleave', function() { hover = false; });
      setInterval(function() {
        if (hover || document.documentElement.classList.contains('sf-editing')) return;
        if (track.scrollLeft >= track.scrollWidth - track.clientWidth - 2) track.scrollTo({ left: 0, behavior: 'smooth' });
        else step('next');
      }, Math.max(delay, 1500));
    }
  });

  // Tabs switching
  var tabTitles = document.querySelectorAll('.elementor-tab-desktop-title');
  tabTitles.forEach(function(title) {
    title.addEventListener('click', function() {
      var tab = parseInt(this.getAttribute('data-tab'));
      var parent = this.closest('.elementor-tabs');
      if (!parent) return;
      parent.querySelectorAll('.elementor-tab-desktop-title').forEach(function(t) { t.classList.remove('elementor-active'); });
      parent.querySelectorAll('.elementor-tab-content').forEach(function(c) { c.style.display = 'none'; c.classList.remove('elementor-active'); });
      this.classList.add('elementor-active');
      var content = parent.querySelector('.elementor-tab-content[data-tab="' + tab + '"]');
      if (content) { content.style.display = 'block'; content.classList.add('elementor-active'); }
    });
  });

  // Alert dismiss
  var dismissButtons = document.querySelectorAll('.elementor-alert-dismiss');
  dismissButtons.forEach(function(btn) {
    btn.addEventListener('click', function() {
      var alertEl = this.closest('.elementor-alert');
      if (alertEl) alertEl.style.display = 'none';
    });
  });

  // Lottie animations (elementskit-lottie) — wait for the deferred library
  var lottieEls = document.querySelectorAll('.ekit_lottie[data-path]');
  function initLottie() {
    if (!window.lottie) { setTimeout(initLottie, 200); return; }
    lottieEls.forEach(function(el) {
      try {
        var opts = {
          container: el,
          renderer: 'svg',
          loop: el.getAttribute('data-loop') !== 'false',
          autoplay: el.getAttribute('data-autoplay') !== 'false',
          path: el.getAttribute('data-path'),
          speed: parseFloat(el.getAttribute('data-speed')) || 1,
        };
        var anim = window.lottie.loadAnimation(opts);
        if (el.getAttribute('data-reverse') === 'true') {
          anim.setDirection(-1);
          if (anim.autoplay !== false) anim.play();
        }
        var action = el.getAttribute('data-action');
        if (action === 'play') {
          anim.pause();
          el.addEventListener('mouseenter', function() { anim.play(); });
          el.addEventListener('mouseleave', function() { anim.pause(); });
        } else if (action === 'reverse') {
          el.addEventListener('mouseenter', function() { anim.setDirection(-1); anim.play(); });
          el.addEventListener('mouseleave', function() { anim.stop(); anim.setDirection(1); });
        }
      } catch (e) {
        el.textContent = 'Lottie';
      }
    });
  }
  if (lottieEls.length) initLottie();
})();
</script>
</body>
</html>`);
}

/**
 * The Elementor base stylesheet: structural classes (sections, columns,
 * widgets, containers, carousels, form widgets, addon widget shells) plus the
 * keyframe animations and responsive column overrides. Ported verbatim from
 * the legacy renderer so the DOM/CSS contract is unchanged.
 */
function buildStaticCss(
  primary: string,
  secondary: string,
  headingFont: string,
  bodyFont: string,
  elements: ElementorNode[]
): string {
  return `
  .elementor-section { position: relative; }
  .elementor-top-section { padding: 60px 24px; }
  .elementor-inner-section { padding: 0; }
  .elementor-section .elementor-container { display: flex; margin-right: auto; margin-left: auto; position: relative; max-width: 1140px; flex-wrap: wrap; }
  .elementor-section.elementor-section-boxed > .elementor-container { max-width: 1140px; }
  .elementor-section.elementor-section-full_width > .elementor-container { max-width: 100%; }
  .elementor-section.elementor-section-items-top > .elementor-container { align-items: flex-start; }
  .elementor-section.elementor-section-items-middle > .elementor-container { align-items: center; }
  .elementor-section.elementor-section-items-bottom > .elementor-container { align-items: flex-end; }
  .elementor-section-height-full, .elementor-section-height-fit_to_screen { min-height: 100vh; }
  .elementor-section-height-min_height { min-height: 400px; }

  .elementor-column { position: relative; min-height: 1px; display: flex; flex-direction: column; }
  .elementor-column-gap-default > .elementor-column > .elementor-element-populated { padding: 10px; }
  .elementor-column-gap-narrow > .elementor-column > .elementor-element-populated { padding: 5px; }
  .elementor-column-gap-extended > .elementor-column > .elementor-element-populated { padding: 15px; }
  .elementor-column-gap-wide > .elementor-column > .elementor-element-populated { padding: 20px; }
  .elementor-column-gap-wider > .elementor-column > .elementor-element-populated { padding: 30px; }
  .elementor-col-10 { width: 10%; } .elementor-col-11 { width: 11.111%; } .elementor-col-12 { width: 12.5%; }
  .elementor-col-14 { width: 14.285%; } .elementor-col-16 { width: 16.666%; } .elementor-col-20 { width: 20%; }
  .elementor-col-25 { width: 25%; } .elementor-col-30 { width: 30%; } .elementor-col-33 { width: 33.333%; }
  .elementor-col-40 { width: 40%; } .elementor-col-50 { width: 50%; } .elementor-col-60 { width: 60%; }
  .elementor-col-66 { width: 66.666%; } .elementor-col-70 { width: 70%; } .elementor-col-75 { width: 75%; }
  .elementor-col-80 { width: 80%; } .elementor-col-83 { width: 83.333%; } .elementor-col-90 { width: 90%; }
  .elementor-col-100 { width: 100%; }

  .elementor-widget { position: relative; width: 100%; min-width: 0; }
  .elementor-widget:not(:last-child) { margin-bottom: 20px; }

  /* Advanced-tab absolute/fixed positioning (Elementor common-base.php -> frontend.css) */
  .elementor-widget-wrap > .elementor-element.elementor-absolute,
  .e-con > .elementor-element.elementor-absolute,
  .e-con-inner > .elementor-element.elementor-absolute { position: absolute; }
  .elementor-widget-wrap > .elementor-element.elementor-fixed,
  .e-con > .elementor-element.elementor-fixed,
  .e-con-inner > .elementor-element.elementor-fixed { position: fixed; }
  .elementor-element.elementor-absolute, .elementor-element.elementor-fixed { z-index: 1; }
  .elementor-widget:not(:last-child).elementor-absolute { margin-bottom: 0; }
  .elementor-widget-wrap { position: relative; width: 100%; flex-wrap: wrap; align-content: flex-start; display: flex; flex-direction: column; }
  .elementor-widget-wrap > .elementor-element { width: 100%; }
  .elementor-widget-container { transition: background 0.3s, border 0.3s, border-radius 0.3s, box-shadow 0.3s; }

  .elementor-heading-title { padding: 0; margin: 0; line-height: 1.2; font-family: ${headingFont}, 'Roboto', sans-serif; }
  /* Hello theme heading defaults (what an unstyled Elementor heading gets on a real site). Low specificity: kit/widget styles win. */
  :where(h1) { font-size: 2.5rem; } :where(h2) { font-size: 2rem; } :where(h3) { font-size: 1.75rem; }
  :where(h4) { font-size: 1.5rem; } :where(h5) { font-size: 1.25rem; } :where(h6) { font-size: 1rem; }
  .elementor-text-editor { font-family: ${bodyFont}, 'Roboto', sans-serif; line-height: 1.6; }
  .elementor-text-editor p:first-child { margin-top: 0; }
  .elementor-text-editor p:last-child { margin-bottom: 0; }

  .elementor-button { display: inline-block; line-height: 1; background-color: var(--e-global-color-primary, ${primary}); color: #fff; text-align: center; transition: all 0.3s; border-radius: 3px; padding: 12px 24px; font-size: 15px; font-family: ${bodyFont}, 'Roboto', sans-serif; text-decoration: none; cursor: pointer; border: none; }
  .elementor-button:hover { background-color: var(--e-global-color-secondary, ${secondary}); color: #fff; }
  .elementor-button-wrapper { margin: 10px 0; }
  .elementor-button-content-wrapper { display: flex; justify-content: center; align-items: center; gap: 8px; }
  .elementor-size-xs { font-size: 13px; padding: 10px 20px; border-radius: 2px; }
  .elementor-size-sm { font-size: 15px; padding: 12px 24px; border-radius: 3px; }
  .elementor-size-md { font-size: 16px; padding: 15px 30px; border-radius: 4px; }
  .elementor-size-lg { font-size: 18px; padding: 20px 40px; border-radius: 5px; }
  .elementor-size-xl { font-size: 20px; padding: 25px 50px; border-radius: 6px; }
  .elementor-align-left { text-align: left; }
  .elementor-align-center { text-align: center; }
  .elementor-align-right { text-align: right; }

  .elementor-spacer { height: 100%; }
  .elementor-spacer-inner { width: 100%; }
  .elementor-widget-image { text-align: center; }
  .elementor-widget-image.elementor-align-left { text-align: left; }
  .elementor-widget-image.elementor-align-right { text-align: right; }
  .elementor-image img { max-width: 100%; height: auto; vertical-align: middle; }

  .elementor-counter { display: flex; justify-content: center; align-items: stretch; flex-direction: column-reverse; }
  .elementor-counter-number-wrapper { flex: 1; display: flex; font-size: 69px; font-weight: 600; line-height: 1; text-align: center; }
  .elementor-counter-number { flex-grow: 1; }
  .elementor-counter-title { flex: 1; display: flex; justify-content: center; align-items: center; margin: 0; padding: 0; font-size: 19px; font-weight: 400; line-height: 2.5; }

  .elementor-image-box-wrapper { display: flex; flex-direction: column; text-align: center; width: 100%; }
  .elementor-image-box-img { display: inline-block; margin: 0 auto; }
  .elementor-image-box-img img { display: block; width: 100%; height: auto; }
  .elementor-image-box-content { width: 100%; flex-grow: 1; }
  .elementor-image-box-title { margin: 0 0 8px; font-size: 1.25rem; font-weight: 600; }
  .elementor-image-box-description { margin: 0; font-size: 1rem; line-height: 1.6; }
  .elementor-image-box-wrapper.elementor-image-box-left { flex-direction: row; align-items: center; gap: 20px; text-align: left; }
  .elementor-image-box-wrapper.elementor-image-box-left .elementor-image-box-img { margin: 0; flex-shrink: 0; }
  .elementor-image-box-wrapper.elementor-image-box-right { flex-direction: row-reverse; align-items: center; gap: 20px; text-align: left; }
  .elementor-image-box-wrapper.elementor-image-box-right .elementor-image-box-img { margin: 0; flex-shrink: 0; }

  .elementor-icon-box-wrapper { display: flex; flex-direction: column; text-align: center; }
  .elementor-icon-box-icon { display: inline-block; flex: 0 0 auto; line-height: 0; margin-bottom: 15px; }
  .elementor-icon-box-icon .elementor-icon { font-size: 50px; color: var(--e-global-color-primary, ${primary}); }
  .elementor-icon-box-content { width: 100%; flex-grow: 1; }
  .elementor-icon-box-title { margin: 0 0 8px; font-size: 1.25rem; font-weight: 600; }
  .elementor-icon-box-description { margin: 0; font-size: 1rem; line-height: 1.6; }
  .elementor-icon-box-wrapper.elementor-icon-box-left { flex-direction: row; text-align: left; gap: 16px; }
  .elementor-icon-box-wrapper.elementor-icon-box-left .elementor-icon-box-icon { margin-bottom: 0; }

  .elementor-icon-wrapper .elementor-icon { display: inline-block; line-height: 1; transition: all 0.2s; color: var(--e-global-color-primary, ${primary}); font-size: 50px; text-align: center; }
  .elementor-view-stacked .elementor-icon { padding: 0.5em; background-color: var(--e-global-color-primary, ${primary}); color: #fff; }
  .elementor-view-framed .elementor-icon { padding: 0.5em; color: var(--e-global-color-primary, ${primary}); border: 3px solid var(--e-global-color-primary, ${primary}); background-color: transparent; }
  .elementor-shape-circle .elementor-icon { border-radius: 50%; }

  .elementor-icon-list-items { list-style: none; padding: 0; margin: 0; }
  .elementor-icon-list-item { display: flex; align-items: center; gap: 12px; padding: 12px 0; border-bottom: 1px solid #f0f0f0; }
  .elementor-icon-list-item:last-child { border-bottom: none; }
  .elementor-icon-list-icon { color: var(--e-global-color-primary, ${primary}); font-size: 1.25rem; }

  .elementor-divider { display: flex; padding: 10px 0; }

  .elementor-wrapper { position: relative; width: 100%; }
  .elementor-video-container { position: relative; }
  .elementor-video { position: relative; padding-bottom: 56.25%; height: 0; overflow: hidden; }
  .elementor-video iframe { position: absolute; top: 0; left: 0; width: 100%; height: 100%; }

  .elementor-image-carousel-wrapper { overflow: hidden; max-width: 100%; position: relative; }
  .elementor-image-carousel-wrapper .swiper-wrapper { display: flex; overflow-x: auto; gap: 16px; scroll-snap-type: x mandatory; scrollbar-width: none; align-items: center; }
  .elementor-image-carousel-wrapper .swiper-wrapper::-webkit-scrollbar { display: none; }
  .elementor-image-carousel-wrapper .swiper-slide { flex-shrink: 0; scroll-snap-align: start; }
  .swiper-slide img.swiper-slide-image { width: 100%; height: auto; display: block; }

  .elementor-progress-bar-wrapper { margin: 10px 0; }
  .elementor-progress-title { display: block; margin-bottom: 6px; font-weight: 600; }
  .elementor-progress-fill { transition: width 1s ease; border-radius: 2px; }
  .elementor-progress-percentage { display: block; text-align: right; font-size: 0.9rem; color: inherit; opacity: 0.75; margin-top: 4px; }

  .elementor-accordion { border: 1px solid #e5e7eb; border-radius: 8px; overflow: hidden; }
  .elementor-accordion-item { border-bottom: 1px solid #e5e7eb; }
  .elementor-accordion-item:last-child { border-bottom: none; }
  .elementor-tab-title { padding: 16px; background: #f9fafb; cursor: pointer; font-weight: 600; }
  .elementor-tab-title a { color: inherit; }
  .elementor-tab-content { padding: 16px; }

  .elementor-countdown-wrapper { display: flex; gap: 20px; justify-content: center; flex-wrap: wrap; }
  .elementor-countdown-item { text-align: center; min-width: 80px; }
  .elementor-countdown-number { display: block; font-size: 48px; font-weight: 700; line-height: 1; color: var(--e-global-color-primary, ${primary}); }
  .elementor-countdown-label { display: block; font-size: 14px; color: inherit; opacity: 0.75; margin-top: 8px; }

  .elementor-posts-container { display: grid; gap: 20px; }
  .elementor-posts-container .elementor-post { border: 1px solid #eee; border-radius: 8px; overflow: hidden; }
  .elementor-post h3 { margin: 0 0 8px; font-size: 1.1rem; }
  .elementor-post p { margin: 0; color: inherit; font-size: 0.9rem; }

  .elementor-cta { border-radius: 8px; padding: 40px; text-align: center; color: #fff; }
  .elementor-cta__title { margin: 0 0 12px; }
  .elementor-cta__description { margin: 0 0 20px; }

  .elementor-blockquote { margin: 0; padding: 20px; border-left: 4px solid var(--e-global-color-primary, ${primary}); }
  .elementor-blockquote__content { font-style: italic; font-size: 1.1rem; line-height: 1.6; margin: 0 0 12px; }
  .elementor-blockquote__author { font-weight: 600; }

  .elementor-custom-embed iframe { width: 100%; min-height: 300px; }

  .elementor-form-wrapper { max-width: 500px; margin: 0 auto; }
  .elementor-form { display: flex; flex-direction: column; gap: 12px; }
  .elementor-form input, .elementor-form textarea { padding: 12px; border: 1px solid #d3d3d3; border-radius: 3px; font-size: 15px; font-family: inherit; }
  .elementor-form textarea { min-height: 100px; resize: vertical; }

  .elementor-swiper { position: relative; }
  .elementor-main-swiper { position: relative; }
  .elementor-slides-wrapper { position: relative; overflow: hidden; }
  .elementor-slides-wrapper .swiper-wrapper.elementor-slides { display: flex; }
  .elementor-slides-wrapper .swiper-slide { display: none; flex-shrink: 0; width: 100%; position: relative; overflow: hidden; }
  .elementor-slides-wrapper .swiper-slide.sf-active { display: block; }
  .swiper-slide-bg { position: absolute; top: 0; left: 0; width: 100%; height: 100%; background-size: cover; background-position: center; z-index: 0; }
  .elementor-slides-wrapper .elementor-background-overlay { z-index: 1; }
  .elementor-slides-wrapper .swiper-slide-inner { position: relative; z-index: 2; display: flex; flex-direction: column; justify-content: center; height: 100%; color: #fff; }
  .elementor-slides-wrapper .swiper-slide-contents { margin: 0 auto; }
  .elementor-slide-heading { margin: 0 0 16px; font-size: 2.5rem; line-height: 1.2; }
  .elementor-slide-description { margin: 0 0 24px; font-size: 1.2rem; max-width: 100%; }
  .elementor-slide-button { font-family: inherit; }
  .elementor-ken-burns { animation: sfKenBurns 8s ease-out both; }
  .elementor-ken-burns--out { animation-name: sfKenBurnsOut; }
  .elementor-swiper-button { position: absolute; top: 50%; transform: translateY(-50%); z-index: 10; background: rgba(0,0,0,0.3); color: var(--sf-arrow-color, #fff); border: none; font-size: 2rem; padding: 12px 16px; cursor: pointer; border-radius: 4px; transition: background 0.2s; line-height: 1; }
  .elementor-swiper-button:hover { background: rgba(0,0,0,0.6); }
  .elementor-swiper-button svg { fill: currentColor; }
  .elementor-swiper-button-prev { left: 16px; }
  .elementor-swiper-button-next { right: 16px; }
  .elementor-slides-wrapper.sf-arrows-outside { overflow: visible; }
  .elementor-slides-wrapper.sf-arrows-outside .elementor-swiper-button-prev { left: -22px; }
  .elementor-slides-wrapper.sf-arrows-outside .elementor-swiper-button-next { right: -22px; }
  .swiper-pagination { position: absolute; bottom: 20px; left: 50%; transform: translateX(-50%); display: flex; gap: 10px; z-index: 10; }
  .elementor-slides-wrapper.sf-dots-outside .swiper-pagination { bottom: -28px; }
  .swiper-pagination-bullet { width: 12px; height: 12px; border-radius: 50%; background: var(--sf-dots-color, rgba(255,255,255,0.5)); cursor: pointer; transition: background 0.2s; }
  .swiper-pagination-bullet-active { background: var(--sf-dots-color, #fff); }
  .swiper-pagination-bullet:hover { background: var(--sf-dots-color, rgba(255,255,255,0.8)); }

  .elementor-background-overlay { position: absolute; top: 0; left: 0; width: 100%; height: 100%; z-index: 1; pointer-events: none; }
  .elementor-section > .elementor-container { position: relative; z-index: 2; }
  /* Column overlays live inside the widget-wrap: keep them above the column's
     own background but below the widget content (DOM order does the rest). */
  .elementor-widget-wrap > .elementor-background-overlay { z-index: 0; }
  .elementor-background-video-container { position: absolute; top: 0; left: 0; width: 100%; height: 100%; z-index: 0; overflow: hidden; }
  .elementor-background-video-container iframe, .elementor-background-video-container video { position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%); width: 100%; height: 100%; object-fit: cover; pointer-events: none; }
  .elementor-shape { overflow: hidden; position: absolute; left: 0; width: 100%; line-height: 0; direction: ltr; z-index: 3; }
  .elementor-shape-top { top: -1px; }
  .elementor-shape-bottom { bottom: -1px; }
  .elementor-shape[data-negative="false"].elementor-shape-bottom, .elementor-shape[data-negative="true"].elementor-shape-top { transform: rotate(180deg); }
  .elementor-shape svg { display: block; width: calc(100% + 1.3px); position: relative; left: 50%; transform: translateX(-50%); }

  .elementor-metform { max-width: 500px; margin: 0 auto; padding: 24px; border: 1px solid #e5e7eb; border-radius: 8px; }
  .elementor-metform .elementor-form { display: flex; flex-direction: column; gap: 12px; }
  .elementor-metform input, .elementor-metform textarea { padding: 12px; border: 1px solid #d3d3d3; border-radius: 3px; }

  /* Widgets the renderer can't draw yet are hidden on the page; the editor shows them as a small label so they can still be selected or removed. */
  .sf-unsupported { display: none; }
  html.sf-editing .sf-unsupported { display: block; padding: 6px 10px; margin: 4px 0; border: 1px dashed #cbd5e1; color: #94a3b8; font-size: 12px; font-family: monospace; background: #f8fafc; border-radius: 3px; }
  .ekit_lottie { width: 100%; min-height: 80px; }

  /* --- ElementsKit widgets --- */
  .elementskit-btn { display: inline-flex; align-items: center; gap: 10px; padding: 15px 35px; border-radius: 5px; font-family: ${bodyFont}, 'Roboto', sans-serif; font-size: 15px; font-weight: 600; line-height: 1.2; text-decoration: none; transition: all 0.3s; }
  .elementskit-btn:hover { color: #fff; }
  .ekit-btn-wraper { margin: 10px 0; }

  .ekit-heading { position: relative; }
  .ekit-heading--title { margin: 0; line-height: 1.3; }
  .ekit-heading--subtitle { margin: 0 0 8px; font-size: 1rem; font-weight: 500; }
  .ekit-heading .elementskit-section-subtitle { margin: 0 0 8px; }
  .ekit-heading__description { margin-top: 12px; }
  .ekit-heading__shadow-text { position: absolute; left: 0; right: 0; top: 50%; transform: translateY(-50%); font-size: 5rem; font-weight: 800; color: rgba(0,0,0,0.06); white-space: nowrap; pointer-events: none; z-index: 0; }
  .elementskit-highlight { font-style: inherit; }
  .ekit_heading_separetor_wraper { margin: 10px 0; }
  .ekit_heading_separetor_wraper .elementskit-border-divider { border-top-width: 3px; border-top-style: solid; }
  .elementskit-border-divider { width: 80px; }
  .elementskit-border-star, .elementskit-border-star.elementskit-bullet { width: 80px; height: 10px; border-top-width: 3px; border-top-style: solid; }
  .elementskit-border-divider.ekit-dotted { border-top-style: dotted; }

  .elementskit-infobox { padding: 30px; border-radius: 8px; transition: all 0.3s; }
  .elementskit-infobox.text-center { text-align: center; }
  .elementskit-infobox.text-left { text-align: left; }
  .elementskit-infobox.text-right { text-align: right; }
  .elementskit-infobox .elementskit-box-header { margin-bottom: 20px; }
  .elementskit-infobox .elementskit-info-box-icon { display: inline-flex; font-size: 50px; color: var(--e-global-color-primary, ${primary}); }
  .elementskit-infobox .elementskit-info-box-icon img { max-width: 80px; border-radius: 8px; }
  .elementskit-infobox .elementkit-infobox-icon { font-size: 50px; }
  .elementskit-infobox .box-body .elementskit-info-box-title { margin: 0 0 10px; font-size: 1.4rem; font-weight: 600; }
  .elementskit-infobox .box-body p { margin: 0; font-size: 1rem; line-height: 1.6; }
  .elementskit-infobox .box-footer { margin-top: 20px; }
  .elementskit-infobox .elementskit-btn { padding: 12px 30px; }
  .elementskit-infobox .icon-hover { margin-top: 16px; font-size: 40px; color: var(--e-global-color-primary, ${primary}); }
  .elementskit-infobox .image-hover img { border-radius: 8px; margin-top: 16px; }
  .ekit-icon-box-badge { position: absolute; z-index: 2; }
  .ekit-icon-box-badge .ekit-badge { display: inline-block; padding: 6px 14px; background-color: var(--e-global-color-primary, ${primary}); color: #fff; border-radius: 20px; font-size: 0.85rem; font-weight: 600; }
  .ekit_position_top_left { top: 12px; left: 12px; }
  .ekit_position_top_right { top: 12px; right: 12px; }
  .ekit_position_bottom_left { bottom: 12px; left: 12px; }
  .ekit_position_bottom_right { bottom: 12px; right: 12px; }

  .elementskit-info-image-box { border-radius: 10px; overflow: hidden; transition: all 0.3s; }
  .elementskit-info-image-box .elementskit-box-header img { width: 100%; height: auto; object-fit: cover; display: block; }
  .elementskit-info-image-box .elementskit-box-body { padding: 24px; }
  .elementskit-info-image-box .elementskit-info-box-title { margin: 0 0 10px; font-size: 1.3rem; font-weight: 600; }
  .elementskit-info-image-box .elementskit-box-style-content { font-size: 1rem; line-height: 1.6; color: inherit; }
  .elementskit-info-image-box .elementskit-box-footer { padding: 0 24px 24px; }
  .elementskit-info-image-box .elementskit-btn { padding: 12px 30px; }
  .elementskit-info-image-box.text-center { text-align: center; }
  .elementskit-info-image-box.text-left { text-align: left; }
  .elementskit-info-image-box.text-right { text-align: right; }

  .elementskit-funfact { padding: 30px; border-radius: 8px; }
  .elementskit-funfact .elementskit-funfact-inner { display: flex; flex-direction: column; align-items: center; gap: 16px; }
  .elementskit-funfact .funfact-icon { font-size: 50px; color: var(--e-global-color-primary, ${primary}); }
  .elementskit-funfact .funfact-icon img { max-width: 80px; }
  .elementskit-funfact .funfact-content { text-align: center; }
  .elementskit-funfact .number-percentage-wraper { display: flex; align-items: baseline; justify-content: center; gap: 4px; }
  .elementskit-funfact .funfact-title { margin: 8px 0 0; font-size: 1.05rem; font-weight: 500; }

  /* --- QI Addons widgets --- */
  .qodef-qi-separator { clear: both; }
  .qodef-qi-separator .qodef-m-line { border-top-style: solid; }
  .qodef-qi-parallax-images .qodef-m-images { position: relative; }
  .qodef-qi-parallax-images .qodef-e-main-image { position: relative; z-index: 1; }
  .qodef-qi-parallax-images .qodef-e-main-image img { width: 100%; display: block; }
  .qodef-qi-parallax-images .qodef-e-parallax-image { position: absolute; z-index: 2; }
  .qodef-qi-parallax-images .qodef-e-parallax-image img { display: block; }
  .qodef-qi-text-marquee .qodef-m-content { display: flex; }
  .qodef-qi-text-marquee .qodef-m-text { display: flex; align-items: center; animation: qodef-marquee linear infinite; white-space: nowrap; }
  .qodef-qi-text-marquee .qodef-m-text-item { padding: 0 20px; font-size: 2.2rem; font-weight: 700; }
  .qodef-qi-text-marquee .qodef-e-icon-holder { display: inline-flex; align-items: center; }
  .qodef-qi-text-marquee .qodef-e-icon-holder i { display: block; line-height: 1; }
  @keyframes qodef-marquee { from { transform: translateX(0); } to { transform: translateX(-100%); } }
  .qodef-text--copy { position: absolute; left: 100%; top: 0; }

  /* --- Jeg Elementor Kit widgets --- */
  .jeg-elementor-kit.jkit-testimonials .testimonials-list { overflow: hidden; }
  .jeg-elementor-kit.jkit-testimonials .testimonials-track { display: flex; gap: 24px; overflow-x: auto; scroll-snap-type: x mandatory; scrollbar-width: none; }
  .jeg-elementor-kit.jkit-testimonials .testimonials-track::-webkit-scrollbar { display: none; }
  .jeg-elementor-kit.jkit-testimonials .testimonial-item { flex: 0 0 33.333%; max-width: 33.333%; scroll-snap-align: start; }
  .jeg-elementor-kit.jkit-testimonials .testimonial-box { border-radius: 12px; padding: 30px; height: 100%; }
  .jeg-elementor-kit.jkit-testimonials .comment-bio { text-align: center; margin-bottom: 16px; }
  .jeg-elementor-kit.jkit-testimonials .profile-image { margin-bottom: 8px; }
  .jeg-elementor-kit.jkit-testimonials .profile-name { display: block; font-size: 1.05rem; }
  .jeg-elementor-kit.jkit-testimonials .profile-des { margin: 2px 0 0; font-size: 0.9rem; color: #999; }
  .jeg-elementor-kit.jkit-testimonials .icon-content { text-align: center; margin-bottom: 10px; font-size: 34px; color: var(--e-global-color-primary, ${primary}); }
  .jeg-elementor-kit.jkit-testimonials .comment-content { text-align: center; font-style: italic; line-height: 1.6; }
  .jeg-elementor-kit.jkit-client-logo .client-list { overflow: hidden; }
  .jeg-elementor-kit.jkit-client-logo .client-track { display: flex; gap: 24px; overflow-x: auto; scrollbar-width: none; }
  .jeg-elementor-kit.jkit-client-logo .client-track::-webkit-scrollbar { display: none; }
  .jeg-elementor-kit.jkit-client-logo .client-slider { flex: 0 0 220px; scroll-snap-align: start; }
  .jeg-elementor-kit.jkit-client-logo .client-slider img { max-height: 80px; width: auto; display: block; margin: 0 auto; filter: grayscale(1); opacity: 0.6; transition: all 0.3s; }
  .jeg-elementor-kit.jkit-client-logo .client-slider:hover img { filter: none; opacity: 1; }
  .jeg-elementor-kit.jkit-client-logo .content-image { text-align: center; padding: 20px; border: 1px solid #e5e7eb; border-radius: 10px; }

  .elementor-testimonial { padding: 20px; }
  .elementor-testimonial__image img { width: 60px; height: 60px; border-radius: 50%; object-fit: cover; margin: 0 auto 12px; }
  .elementor-testimonial__content { font-style: italic; margin: 0 0 12px; font-size: 1.05rem; line-height: 1.6; }
  .elementor-testimonial__name { font-style: normal; font-weight: 600; }
  .elementor-testimonial__job { display: block; font-size: 0.9rem; color: #999; margin-top: 4px; }

  .elementor-star-rating { margin: 10px 0; }
  .elementor-star-rating__title { margin: 0 0 8px; font-weight: 600; }
  .elementor-star-rating__wrapper { display: flex; gap: 4px; }
  .elementor-star { transition: color 0.2s; }

  .elementor-rating { display: flex; gap: 4px; align-items: center; }

  .elementor-tabs { display: flex; flex-direction: column; }
  .elementor-tabs-horizontal .elementor-tabs-wrapper { display: flex; border-bottom: 2px solid #e5e7eb; }
  .elementor-tab-desktop-title { padding: 12px 20px; cursor: pointer; font-weight: 600; border-bottom: 2px solid transparent; margin-bottom: -2px; transition: all 0.2s; }
  .elementor-tab-desktop-title.elementor-active { border-bottom-color: var(--e-global-color-primary, ${primary}); color: var(--e-global-color-primary, ${primary}) !important; }
  .elementor-tabs-content-wrapper { padding: 16px 0; }
  .elementor-tabs-content-wrapper .elementor-tab-content { padding: 12px 0; line-height: 1.6; }

  .elementor-toggle { border: 1px solid #e5e7eb; border-radius: 8px; overflow: hidden; }
  .elementor-toggle-item { border-bottom: 1px solid #e5e7eb; }
  .elementor-toggle-item:last-child { border-bottom: none; }
  .elementor-toggle .elementor-tab-title { padding: 16px; background: #f9fafb; cursor: pointer; font-weight: 600; }
  .elementor-toggle .elementor-tab-title a { color: inherit; }
  .elementor-toggle .elementor-tab-content { padding: 16px; }

  .elementor-alert { position: relative; }
  .elementor-alert-title { margin: 0 0 8px; font-size: 1.1rem; }
  .elementor-alert-description { font-size: 0.95rem; }

  /* --- Container-level transitions --- */
  .elementor-element { transition: background 0.3s, border 0.3s, box-shadow 0.3s, opacity 0.3s; }

  /* --- Box shadow --- */
  .elementor-element { transition: box-shadow 0.3s; }

  /* --- Responsive hide --- */
  @media (max-width: 767px) { .elementor-hidden-mobile { display: none !important; } }
  @media (min-width: 768px) and (max-width: 1024px) { .elementor-hidden-tablet { display: none !important; } }
  @media (min-width: 1025px) { .elementor-hidden-desktop { display: none !important; } }

  /* --- Image hover animation --- */
  .elementor-image img { transition: transform 0.3s, filter 0.3s; }
  .elementor-image img:hover { transform: var(--sf-img-hover-scale, none); }

  /* --- Animations --- */
  @keyframes sf-fadeInUp { from { opacity: 0; transform: translateY(30px); } to { opacity: 1; transform: translateY(0); } }
  @keyframes sf-fadeIn { from { opacity: 0; } to { opacity: 1; } }
  @keyframes sf-slideInLeft { from { opacity: 0; transform: translateX(-40px); } to { opacity: 1; transform: translateX(0); } }
  @keyframes sf-slideInRight { from { opacity: 0; transform: translateX(40px); } to { opacity: 1; transform: translateX(0); } }
  @keyframes sf-countUp { from { opacity: 0; } to { opacity: 1; } }
  @keyframes sf-pulse { 0%, 100% { transform: scale(1); } 50% { transform: scale(1.05); } }
  @keyframes sf-shimmer { 0% { background-position: -200% 0; } 100% { background-position: 200% 0; } }
  @keyframes sfKenBurns { from { transform: scale(1.1); } to { transform: scale(1); } }
  @keyframes sfKenBurnsOut { from { transform: scale(1); } to { transform: scale(1.1); } }

  .elementor-section { animation: sf-fadeInUp 0.6s ease-out both; }
  .elementor-section:nth-child(2) { animation-delay: 0.1s; }
  .elementor-section:nth-child(3) { animation-delay: 0.2s; }
  .elementor-section:nth-child(4) { animation-delay: 0.3s; }
  .elementor-section:nth-child(5) { animation-delay: 0.4s; }

  .elementor-counter-number-animate { animation: sf-countUp 0.8s ease-out both; }
  .elementor-accordion-item { transition: all 0.3s ease; }

  @media (prefers-reduced-motion: reduce) {
    .elementor-section { animation: none; }
    .elementor-counter-number-animate { animation: none; }
  }

  @media (max-width: 1024px) {
    .elementor-col-10, .elementor-col-11, .elementor-col-12, .elementor-col-14, .elementor-col-16,
    .elementor-col-20, .elementor-col-25, .elementor-col-30, .elementor-col-33, .elementor-col-40,
    .elementor-col-50, .elementor-col-60, .elementor-col-66, .elementor-col-70, .elementor-col-75,
    .elementor-col-80, .elementor-col-83, .elementor-col-90, .elementor-col-100 { width: 100%; }
    .elementor-top-section { padding: 40px 16px; }
  }
  @media (max-width: 767px) {
    .elementor-column { width: 100% !important; }
  }

  /* Elementor defaults: column direction, no wrapping, children share a row by shrinking. */
  .e-con { --width: 100%; --flex-direction: column; --flex-wrap: nowrap; --justify-content: flex-start; --align-items: stretch; --align-content: flex-start; --gap: 20px; --row-gap: var(--gap); --column-gap: var(--gap); --content-width: 1140px; display: flex; flex-direction: var(--flex-direction, column); flex-wrap: var(--flex-wrap, nowrap); position: relative; min-width: 0; min-height: 0; width: var(--width, 100%); max-width: 100%; flex-shrink: 1; justify-content: var(--justify-content, flex-start); align-items: var(--align-items, stretch); align-content: var(--align-content, flex-start); gap: var(--row-gap, var(--gap, 20px)) var(--column-gap, var(--gap, 20px)); }
  /* Boxed: the outer box is a plain full-width wrapper; the inner box carries the layout. */
  .e-con.e-con-boxed { flex-direction: column; flex-wrap: nowrap; justify-content: normal; align-items: normal; align-content: normal; gap: 0; }
  .e-con-boxed > .e-con-inner { display: flex; flex-direction: var(--flex-direction, column); flex-wrap: var(--flex-wrap, nowrap); max-width: var(--content-width, 1140px); width: 100%; margin: 0 auto; justify-content: var(--justify-content, flex-start); align-items: var(--align-items, stretch); align-content: var(--align-content, flex-start); gap: var(--row-gap, var(--gap, 20px)) var(--column-gap, var(--gap, 20px)); }
  .e-con-row { flex-direction: row; }
  .e-con-column { flex-direction: column; }
  @media (max-width: 767px) { .e-con { --flex-wrap: var(--flex-wrap-mobile, wrap); } }
  .e-con > .elementor-widget { width: auto; }
  .e-con > .elementor-widget:not(:last-child) { margin-bottom: 0; }
  .e-con > .elementor-background-overlay, .e-con > .elementor-background-video-container { z-index: 0; }
  .e-con > .e-con-inner, .e-con > .elementor-widget, .e-con > .e-con { position: relative; z-index: 1; }

  /* --- Responsive overrides (from *_tablet / *_mobile / *_widescreen settings) --- */
  ${collectResponsiveCss(elements as unknown as ResponsiveNode[])}
`;
}

/**
 * The kit's site-wide styles for publishing to WordPress: global colour/font
 * variables, theme styles (body, headings, links, buttons) and the Google Fonts
 * URL. Scoped to `scope` (the plugin adds `siteforge-page` to the page's body),
 * so they beat the WordPress site's own Elementor kit on that page only.
 */
export function kitSiteCss(
  globalKitPageSettings: Record<string, unknown> | undefined,
  extractKit: RenderDocumentOptions['extractKit'],
  scope = 'body.siteforge-page',
  uploadedFamilies: string[] = []
): { css: string; fontsUrl: string } {
  const kitStyles = extractKit([], globalKitPageSettings);
  const resolved = resolveKitStyles(kitStyles);
  const fonts = new Set<string>();
  Object.values(resolved.typography).forEach((t) => { if (t.fontFamily && /^[A-Za-z0-9 ]+$/.test(t.fontFamily)) fonts.add(t.fontFamily); });
  if (resolved.defaultFonts.heading && /^[A-Za-z0-9 ]+$/.test(resolved.defaultFonts.heading)) fonts.add(resolved.defaultFonts.heading);
  if (resolved.defaultFonts.body && /^[A-Za-z0-9 ]+$/.test(resolved.defaultFonts.body)) fonts.add(resolved.defaultFonts.body);
  const fontsUrl = googleFontsHref(fonts, uploadedFamilies);
  const ss = new Stylesheet();
  buildKitThemeCss(globalKitPageSettings || {}, resolved.colors, ss, scope);
  const vars = buildKitCssVars(resolved, kitStyles.defaultGenericFonts || 'Sans-serif');
  const body = [
    resolved.defaultFonts.body && `font-family: ${resolved.defaultFonts.body}, sans-serif;`,
    resolved.colors.text && `color: ${resolved.colors.text};`,
    resolved.pageBackground && `background: ${resolved.pageBackground};`,
  ].filter(Boolean).join(' ');
  return { css: guardCss(`${scope} { ${vars} ${body} }\n${ss.toString()}`), fontsUrl };
}
