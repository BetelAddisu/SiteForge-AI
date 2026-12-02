/**
 * Motion: Elementor entrance animations, hover animations and sticky
 * sections, for the preview, the editor (paused while editing) and the
 * HTML export. WordPress itself uses Elementor's own scripts.
 *
 * Settings read (Elementor's names):
 *  - widgets: `_animation`, `_animation_delay`, `_animation_duration`
 *  - containers/sections/columns: `animation`, `animation_delay`, `animation_duration`
 *  - `hover_animation` (buttons, images, icons)
 *  - `sticky` ('top' | 'bottom') + `sticky_offset` (Elementor Pro)
 */
import type { ElementorNode } from './elements';

/** Elementor animation name → our keyframe (prefixed sf-). Unknown names fade in. */
const ENTRANCE: Record<string, string> = {
  fadeIn: 'fadeIn', fadeInDown: 'fadeInDown', fadeInUp: 'fadeInUp', fadeInLeft: 'fadeInLeft', fadeInRight: 'fadeInRight',
  zoomIn: 'zoomIn', zoomInDown: 'zoomInDown', zoomInUp: 'zoomInUp', zoomInLeft: 'zoomInLeft', zoomInRight: 'zoomInRight',
  slideInDown: 'slideInDown', slideInUp: 'slideInUp', slideInLeft: 'slideInLeft', slideInRight: 'slideInRight',
  bounceIn: 'bounceIn', bounceInDown: 'fadeInDown', bounceInUp: 'fadeInUp', bounceInLeft: 'fadeInLeft', bounceInRight: 'fadeInRight',
  rotateIn: 'rotateIn', rotateInDownLeft: 'rotateIn', rotateInDownRight: 'rotateIn', rotateInUpLeft: 'rotateIn', rotateInUpRight: 'rotateIn',
  lightSpeedIn: 'lightSpeedIn', rollIn: 'rollIn',
  bounce: 'bounce', flash: 'flash', pulse: 'pulse', rubberBand: 'pulse', shake: 'shake', headShake: 'shake', swing: 'swing', tada: 'pulse', wobble: 'shake', jello: 'pulse',
};

const DURATION: Record<string, string> = { slow: '2s', fast: '0.75s' };

const HOVER = ['grow', 'shrink', 'pulse', 'pulse-grow', 'pulse-shrink', 'push', 'pop', 'bounce-in', 'bounce-out', 'rotate', 'grow-rotate', 'float', 'sink', 'bob', 'hang', 'skew', 'skew-forward', 'skew-backward', 'wobble-vertical', 'wobble-horizontal', 'wobble-to-bottom-right', 'wobble-to-top-right', 'wobble-top', 'wobble-bottom', 'wobble-skew', 'buzz', 'buzz-out'];

const pick = (s: Record<string, unknown>, ...keys: string[]) => {
  for (const k of keys) {
    const v = s[k];
    if (v !== undefined && v !== null && v !== '') return v;
  }
  return undefined;
};

export interface Motion {
  classes: string[];
  attrs: Record<string, string>;
}

export function entranceName(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw || raw === 'none') return null;
  return ENTRANCE[raw] ?? 'fadeIn';
}

export function motionFor(node: ElementorNode): Motion {
  const s = (node.settings || {}) as Record<string, unknown>;
  const isWidget = node.elType === 'widget';
  const classes: string[] = [];
  const attrs: Record<string, string> = {};

  const anim = entranceName(isWidget ? pick(s, '_animation') : pick(s, 'animation', '_animation'));
  if (anim) {
    classes.push('sf-anim');
    attrs['data-sf-anim'] = anim;
    const delay = Number(isWidget ? pick(s, '_animation_delay') : pick(s, 'animation_delay', '_animation_delay'));
    if (Number.isFinite(delay) && delay > 0) attrs['data-sf-delay'] = String(Math.min(delay, 10000));
    const dur = String(isWidget ? pick(s, '_animation_duration', 'animation_duration') ?? '' : pick(s, 'animation_duration', '_animation_duration') ?? '');
    if (DURATION[dur]) attrs['data-sf-duration'] = DURATION[dur];
  }

  const hover = pick(s, 'hover_animation', '_hover_animation');
  if (typeof hover === 'string' && HOVER.includes(hover)) classes.push(`sf-hover-${hover}`);

  const sticky = pick(s, 'sticky');
  if (sticky === 'top' || sticky === 'bottom') {
    classes.push(`sf-sticky-${sticky}`);
    const so = s.sticky_offset;
    const off = Number(so && typeof so === 'object' ? (so as { size?: number }).size : so);
    if (Number.isFinite(off) && off > 0) attrs['data-sf-sticky-offset'] = String(off);
  }
  return { classes, attrs };
}

/** Collect which keyframes a page needs (keeps the stylesheet small). */
export function usedAnimations(nodes: ElementorNode[], acc = new Set<string>()): Set<string> {
  for (const n of nodes) {
    const m = motionFor(n).attrs['data-sf-anim'];
    if (m) acc.add(m);
    if (n.elements?.length) usedAnimations(n.elements, acc);
  }
  return acc;
}

const KEYFRAMES: Record<string, string> = {
  fadeIn: 'from{opacity:0}to{opacity:1}',
  fadeInDown: 'from{opacity:0;transform:translate3d(0,-40px,0)}to{opacity:1;transform:none}',
  fadeInUp: 'from{opacity:0;transform:translate3d(0,40px,0)}to{opacity:1;transform:none}',
  fadeInLeft: 'from{opacity:0;transform:translate3d(-40px,0,0)}to{opacity:1;transform:none}',
  fadeInRight: 'from{opacity:0;transform:translate3d(40px,0,0)}to{opacity:1;transform:none}',
  zoomIn: 'from{opacity:0;transform:scale3d(.3,.3,.3)}50%{opacity:1}to{opacity:1;transform:none}',
  zoomInDown: 'from{opacity:0;transform:scale3d(.3,.3,.3) translate3d(0,-200px,0)}60%{opacity:1}to{opacity:1;transform:none}',
  zoomInUp: 'from{opacity:0;transform:scale3d(.3,.3,.3) translate3d(0,200px,0)}60%{opacity:1}to{opacity:1;transform:none}',
  zoomInLeft: 'from{opacity:0;transform:scale3d(.3,.3,.3) translate3d(-200px,0,0)}60%{opacity:1}to{opacity:1;transform:none}',
  zoomInRight: 'from{opacity:0;transform:scale3d(.3,.3,.3) translate3d(200px,0,0)}60%{opacity:1}to{opacity:1;transform:none}',
  slideInDown: 'from{transform:translate3d(0,-100%,0);visibility:visible}to{transform:none}',
  slideInUp: 'from{transform:translate3d(0,100%,0);visibility:visible}to{transform:none}',
  slideInLeft: 'from{transform:translate3d(-100%,0,0);visibility:visible}to{transform:none}',
  slideInRight: 'from{transform:translate3d(100%,0,0);visibility:visible}to{transform:none}',
  bounceIn: 'from{opacity:0;transform:scale3d(.3,.3,.3)}20%{transform:scale3d(1.1,1.1,1.1)}40%{transform:scale3d(.9,.9,.9)}60%{opacity:1;transform:scale3d(1.03,1.03,1.03)}80%{transform:scale3d(.97,.97,.97)}to{opacity:1;transform:none}',
  rotateIn: 'from{opacity:0;transform:rotate3d(0,0,1,-200deg)}to{opacity:1;transform:none}',
  lightSpeedIn: 'from{opacity:0;transform:translate3d(100%,0,0) skewX(-30deg)}60%{opacity:1;transform:skewX(20deg)}80%{transform:skewX(-5deg)}to{opacity:1;transform:none}',
  rollIn: 'from{opacity:0;transform:translate3d(-100%,0,0) rotate3d(0,0,1,-120deg)}to{opacity:1;transform:none}',
  bounce: '0%,20%,53%,to{transform:none}40%,43%{transform:translate3d(0,-30px,0)}70%{transform:translate3d(0,-15px,0)}90%{transform:translate3d(0,-4px,0)}',
  flash: '0%,50%,to{opacity:1}25%,75%{opacity:0}',
  pulse: 'from{transform:none}50%{transform:scale3d(1.05,1.05,1.05)}to{transform:none}',
  shake: '0%,to{transform:none}10%,30%,50%,70%,90%{transform:translate3d(-10px,0,0)}20%,40%,60%,80%{transform:translate3d(10px,0,0)}',
  swing: '20%{transform:rotate3d(0,0,1,15deg)}40%{transform:rotate3d(0,0,1,-10deg)}60%{transform:rotate3d(0,0,1,5deg)}80%{transform:rotate3d(0,0,1,-5deg)}to{transform:none}',
};

const HOVER_TARGET = (name: string, extra = '') => [
  `.sf-hover-${name} .elementor-button${extra}`,
  `.sf-hover-${name} img${extra}`,
  `.sf-hover-${name} .elementor-icon${extra}`,
].join(',');

const HOVER_CSS: Record<string, string> = {
  grow: 'transform:scale(1.1)', shrink: 'transform:scale(.9)', 'pulse-grow': 'transform:scale(1.1)', 'pulse-shrink': 'transform:scale(.9)',
  push: 'transform:scale(.8)', pop: 'transform:scale(1.2)', 'bounce-in': 'transform:scale(1.2)', 'bounce-out': 'transform:scale(.8)',
  rotate: 'transform:rotate(4deg)', 'grow-rotate': 'transform:scale(1.1) rotate(4deg)', float: 'transform:translateY(-8px)', sink: 'transform:translateY(8px)',
  bob: 'transform:translateY(-8px)', hang: 'transform:translateY(8px)', skew: 'transform:skew(-10deg)', 'skew-forward': 'transform:skew(-10deg)', 'skew-backward': 'transform:skew(10deg)',
  'wobble-vertical': 'transform:translateY(-6px)', 'wobble-horizontal': 'transform:translateX(6px)', 'wobble-to-bottom-right': 'transform:translate(6px,6px)', 'wobble-to-top-right': 'transform:translate(6px,-6px)',
  'wobble-top': 'transform:skew(-6deg)', 'wobble-bottom': 'transform:skew(6deg)', 'wobble-skew': 'transform:skew(-6deg)', buzz: 'transform:translateX(3px) rotate(2deg)', 'buzz-out': 'transform:translateX(3px) rotate(2deg)',
  pulse: 'transform:scale(1.1)',
};

export function motionCss(used: Set<string>): string {
  const frames = [...used].filter((n) => KEYFRAMES[n]).map((n) => `@keyframes sf-${n}{${KEYFRAMES[n]}}`).join('\n');
  const hover = Object.entries(HOVER_CSS).map(([n, t]) => `${HOVER_TARGET(n)}{transition:transform .3s}\n${HOVER_TARGET(n, ':hover')}{${t}}`).join('\n');
  return `
  /* Motion (entrance animations run once the element scrolls into view) */
  html.sf-js:not(.sf-editing) .sf-anim:not(.sf-in) { opacity: 0; }
  .sf-anim.sf-in { animation-duration: var(--sf-dur, 1.25s); animation-fill-mode: both; animation-delay: var(--sf-delay, 0ms); }
  html.sf-editing .sf-anim { opacity: 1 !important; animation: none !important; }
  @media (prefers-reduced-motion: reduce) { .sf-anim { opacity: 1 !important; animation: none !important; } }
  .sf-sticky-top { position: sticky; top: var(--sf-sticky-offset, 0px); z-index: 99; }
  .sf-sticky-bottom { position: sticky; bottom: var(--sf-sticky-offset, 0px); z-index: 99; }
  ${frames}
  ${hover}
  `;
}

/** Inline script (no external code). Exposes window.sfReplayMotion for the editor. */
export const MOTION_SCRIPT = `
(function(){
  var root = document.documentElement;
  root.classList.add('sf-js');
  function start(el){
    var name = el.getAttribute('data-sf-anim');
    var d = el.getAttribute('data-sf-delay'); var t = el.getAttribute('data-sf-duration');
    if (d) el.style.setProperty('--sf-delay', d + 'ms');
    if (t) el.style.setProperty('--sf-dur', t);
    el.style.animationName = 'sf-' + name;
    el.classList.add('sf-in');
  }
  var els = [];
  var io = 'IntersectionObserver' in window ? new IntersectionObserver(function(entries){
    entries.forEach(function(e){ if (e.isIntersecting) { start(e.target); io.unobserve(e.target); } });
  }, { threshold: 0.12 }) : null;
  function observeAll(){
    els = Array.prototype.slice.call(document.querySelectorAll('.sf-anim'));
    els.forEach(function(el){ if (io) io.observe(el); else start(el); });
  }
  document.querySelectorAll('[data-sf-sticky-offset]').forEach(function(el){ el.style.setProperty('--sf-sticky-offset', el.getAttribute('data-sf-sticky-offset') + 'px'); });
  window.sfReplayMotion = function(){
    els.forEach(function(el){ el.classList.remove('sf-in'); el.style.animationName = ''; if (io) io.unobserve(el); });
    void root.offsetWidth;
    observeAll();
  };
  observeAll();
})();
`;
