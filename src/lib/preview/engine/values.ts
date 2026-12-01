/**
 * Value helpers for the Elementor render engine.
 *
 * Normalizes the shapes Elementor stores in settings (strings, size objects,
 * dimension objects, global references) into CSS-ready values, and resolves
 * global kit references into `var(--e-global-...)` tokens exactly like
 * Elementor's `get_selector_global_value()`.
 */

export interface SizeValue {
  size?: number | string;
  unit?: string;
  sizes?: Array<number | string>;
}

export interface DimensionsValue {
  top?: number | string;
  right?: number | string;
  bottom?: number | string;
  left?: number | string;
  unit?: string;
  isLinked?: boolean | string;
}

export type SettingValue = unknown;

const GLOBAL_COLOR_RE = /^globals\/colors\?id=([^&]+)/;
const GLOBAL_TYPO_RE = /^globals\/typography\?id=([^&]+)/;

export function isGlobalRef(value: SettingValue): boolean {
  if (typeof value !== 'string') return false;
  return GLOBAL_COLOR_RE.test(value) || GLOBAL_TYPO_RE.test(value);
}

export function isColorGlobalRef(value: SettingValue): value is string {
  return typeof value === 'string' && GLOBAL_COLOR_RE.test(value);
}

export function isTypographyGlobalRef(value: SettingValue): value is string {
  return typeof value === 'string' && GLOBAL_TYPO_RE.test(value);
}

/**
 * Build a CSS var token for a global reference:
 * `globals/colors?id=primary`      -> `var(--e-global-color-primary)`
 * `globals/typography?id=primary`  -> `var(--e-global-typography-primary)`
 * plus an optional property suffix for typography sub-values.
 */
export function globalVarToken(ref: string, property?: string): string | null {
  let m = ref.match(GLOBAL_COLOR_RE);
  if (m) return `var(--e-global-color-${m[1]})`;
  m = ref.match(GLOBAL_TYPO_RE);
  if (m) return `var(--e-global-typography-${m[1]}${property ? `-${property}` : ''})`;
  return null;
}

/**
 * Resolve a color setting that may be a plain hex, a css var, a global ref
 * string, or carry an `__globals__` entry. Returns the value to put in CSS
 * (either the literal color or a `var(--e-global-color-...)` token).
 */
export function resolveColorValue(
  value: SettingValue,
  globals: Record<string, string> | undefined
): string | null {
  if (value == null || value === '') return null;
  if (isColorGlobalRef(value)) return globalVarToken(value);
  if (typeof value === 'string') return value;
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    if (typeof obj.value === 'string') return resolveColorValue(obj.value, globals);
    if (typeof obj.color === 'string') return resolveColorValue(obj.color, globals);
  }
  return null;
}

/**
 * Resolve a global reference for a given control name using the element's
 * `__globals__` map. Returns a `var(...)` token or null.
 */
export function resolveControlGlobal(
  settings: Record<string, unknown>,
  controlName: string,
  type: 'color' | 'typography'
): string | null {
  const g = settings.__globals__ as Record<string, unknown> | undefined;
  if (!g) return null;
  const ref = g[controlName];
  if (typeof ref !== 'string') return null;
  if (type === 'color' && isColorGlobalRef(ref)) return globalVarToken(ref);
  if (type === 'typography' && isTypographyGlobalRef(ref)) return globalVarToken(ref);
  return null;
}

export function esc(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function attr(value: unknown): string {
  return esc(value);
}

export function unitize(raw: SettingValue, fallbackUnit = 'px'): string {
  const v = raw as SizeValue | string | number | undefined;
  if (v == null || v === '') return '';
  if (typeof v === 'number') return `${v}${fallbackUnit}`;
  if (typeof v === 'string') {
    if (/^-?[\d.]+$/.test(v)) return `${v}${fallbackUnit}`;
    return v;
  }
  const size = v.size;
  const unit = v.unit || fallbackUnit;
  if (size == null || size === '') return '';
  return `${size}${unit === 'custom' ? '' : unit}`;
}

/** `{ size, unit }` -> `"42px"` or `""` when unset. */
export function sizeToCss(value: SettingValue): string {
  return unitize(value);
}

/** `{ top, right, bottom, left, unit }` -> `"10px 20px 10px 20px"`. */
export function dimensionsToCss(value: SettingValue): string {
  const d = value as DimensionsValue | string | undefined;
  if (d == null) return '';
  if (typeof d === 'string') return unitize(d);
  const unit = d.unit === 'custom' ? '' : d.unit || 'px';
  const t = d.top ?? '';
  const r = d.right ?? '';
  const b = d.bottom ?? '';
  const l = d.left ?? '';
  const p = (v: number | string) => (v === '' || v == null ? '0' : `${v}${unit}`);
  return `${p(t)} ${p(r)} ${p(b)} ${p(l)}`.trim();
}

export function isYes(value: SettingValue): boolean {
  return value === 'yes' || value === true || value === 1 || value === '1';
}

export function str(value: SettingValue): string {
  if (value == null) return '';
  return typeof value === 'string' ? value : String(value);
}

export function num(value: SettingValue, fallback = 0): number {
  if (value == null) return fallback;
  if (typeof value === 'number') return value;
  if (typeof value === 'object') {
    const obj = value as SizeValue;
    const n = typeof obj.size === 'number' ? obj.size : parseFloat(String(obj.size));
    return Number.isFinite(n) ? n : fallback;
  }
  const n = parseFloat(String(value));
  return Number.isFinite(n) ? n : fallback;
}

/** Upgrade http:// asset urls so the preview iframe (served over https) loads them. */
export function upgradeAssetUrls(html: string): string {
  return html
    .replace(/(src|href|poster|data-path|data-src)="http:\/\//g, '$1="https://')
    .replace(/url\(('|")?http:\/\//g, 'url($1https://')
    .replace(/srcset="[^"]*\bhttp:\/\//g, (m) => m.replace(/http:\/\//g, 'https://'));
}
