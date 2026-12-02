/**
 * Logo → brand colours, and logo → page.
 * extractLogoColors works on raw RGBA pixels (from a <canvas> in the browser), so it is testable.
 */
import type { EditorNode } from '../editor/tree';

export interface LogoPalette {
  primary: string;
  secondary: string;
  accent: string;
  text: string;
  background: string;
  /** All dominant colours found, most common first. */
  colors: string[];
}

const hex = (r: number, g: number, b: number) => `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;

function hsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}

/** Lighten/darken a colour by mixing with white/black (amount 0–1). */
export function mix(color: string, withColor: '#ffffff' | '#000000', amount: number): string {
  const p = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  const [a, b] = [p(color), p(withColor)];
  return hex(a[0] + (b[0] - a[0]) * amount, a[1] + (b[1] - a[1]) * amount, a[2] + (b[2] - a[2]) * amount);
}

/**
 * Dominant colours of a logo: pixels are grouped into buckets (transparent pixels
 * skipped); near-white/near-grey backgrounds count less than real brand colours.
 */
export function extractLogoColors(rgba: Uint8ClampedArray | number[]): LogoPalette {
  const buckets = new Map<string, { n: number; r: number; g: number; b: number }>();
  for (let i = 0; i < rgba.length; i += 4) {
    const a = rgba[i + 3];
    if (a < 128) continue;
    const r = rgba[i], g = rgba[i + 1], b = rgba[i + 2];
    const key = `${r >> 5},${g >> 5},${b >> 5}`; // 8 levels per channel
    const e = buckets.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
    e.n++; e.r += r; e.g += g; e.b += b;
    buckets.set(key, e);
  }
  const groups = [...buckets.values()].map((e) => {
    const [r, g, b] = [e.r / e.n, e.g / e.n, e.b / e.n];
    const [, s, l] = hsl(r, g, b);
    const colourful = s > 0.25 && l > 0.12 && l < 0.9;
    return { color: hex(r, g, b), n: e.n, weight: e.n * (colourful ? 3 : 1), colourful, l, s };
  }).sort((x, y) => y.weight - x.weight);

  const distinct: typeof groups = [];
  const far = (a: string, b: string) => {
    const p = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
    const [x, y] = [p(a), p(b)];
    return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]) > 60;
  };
  for (const g of groups) if (distinct.every((d) => far(d.color, g.color))) distinct.push(g);

  const brand = distinct.filter((g) => g.colourful);
  const dark = distinct.find((g) => g.l < 0.25);
  const primary = brand[0]?.color ?? dark?.color ?? '#1f2937';
  const secondary = brand[1]?.color ?? (dark && dark.color !== primary ? dark.color : mix(primary, '#000000', 0.35));
  const accent = brand[2]?.color ?? mix(primary, '#ffffff', 0.35);
  return { primary, secondary, accent, text: dark?.color && dark.color !== primary ? dark.color : '#1f2937', background: '#ffffff', colors: distinct.slice(0, 6).map((g) => g.color) };
}

/**
 * Put the business's logo into the page in place of the kit's logo:
 * Site Logo widgets, image widgets that are logos (name/alt/url says "logo",
 * or the first image in the header block), and addon settings named *logo* with a url.
 */
export function applyLogo(tree: EditorNode[], logoUrl: string, businessName: string): { tree: EditorNode[]; replaced: number } {
  let replaced = 0;
  const setLogo = (img: unknown) => ({ ...(typeof img === 'object' && img ? img : {}), url: logoUrl, id: '', alt: businessName });
  const fixSettings = (s: Record<string, unknown>) => {
    let changed = false;
    const out: Record<string, unknown> = { ...s };
    for (const [k, v] of Object.entries(s)) {
      if (/logo/i.test(k) && v && typeof v === 'object' && 'url' in (v as object)) { out[k] = setLogo(v); changed = true; }
    }
    return changed ? out : null;
  };
  const isLogoImage = (n: EditorNode) => {
    const s = (n.settings || {}) as { image?: { url?: string; alt?: string }; _css_classes?: string; _element_id?: string };
    return /logo/i.test(`${s.image?.url ?? ''} ${s.image?.alt ?? ''} ${s._css_classes ?? ''} ${s._element_id ?? ''}`);
  };
  const walk = (nodes: EditorNode[], inHeader: boolean, firstImage: { done: boolean }): EditorNode[] => nodes.map((n) => {
    let node = n;
    if (n.elType === 'widget') {
      const w = n.widgetType || '';
      const s = (n.settings || {}) as Record<string, unknown>;
      if (/site-logo|logo/i.test(w) && !/carousel|grid|slider/i.test(w)) { node = { ...n, settings: { ...s, image: setLogo(s.image), ...(fixSettings(s) ?? {}) } }; replaced++; }
      else if (w === 'image' && (isLogoImage(n) || (inHeader && !firstImage.done))) { node = { ...n, settings: { ...s, image: setLogo(s.image) } }; replaced++; firstImage.done = true; }
      else { const f = fixSettings(s); if (f) { node = { ...n, settings: f }; replaced++; } }
    }
    return node.elements?.length ? { ...node, elements: walk(node.elements, inHeader, firstImage) } : node;
  });
  // Only the first top-level block counts as "the header" for the first-image rule.
  const out = tree.map((n, i) => walk([n], i === 0, { done: false })[0]);
  return { tree: out, replaced };
}

/** A logo we accept: a small PNG/JPEG/WebP data URL (the browser resizes it first). Null = remove. */
export function validLogo(v: unknown): string | null | undefined {
  if (v === null || v === '') return null;
  if (typeof v !== 'string') return undefined;
  if (!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(v) || v.length > 700_000) return undefined;
  return v;
}
