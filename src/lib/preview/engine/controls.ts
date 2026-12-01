/**
 * Control -> CSS generation.
 *
 * Elementor generates CSS from each control's `selectors` map:
 *   `{ '{{WRAPPER}} .elementor-heading-title' => 'color: {{VALUE}};' }`
 *
 * This module reproduces that mechanism. A `CssControl` describes one setting
 * (or a responsive family of settings) plus the selector/property templates it
 * drives. `applyCssControls` resolves the value (including `__globals__`
 * references and `_tablet`/`_mobile` overrides) and emits rules into the
 * Stylesheet, using the element's unique selector as `{{WRAPPER}}` exactly like
 * Elementor's `get_unique_selector()` -> `.elementor-element-{id}`.
 */

import { Stylesheet, deviceMedia } from './stylesheet';
import {
  unitize,
  dimensionsToCss,
  resolveControlGlobal,
  isGlobalRef,
  globalVarToken,
  type SettingValue,
  type SizeValue,
  type DimensionsValue,
} from './values';

export type Device = 'desktop' | 'tablet' | 'mobile' | 'widescreen';

export interface CssControl {
  /** Base setting key, e.g. `padding` or `text_color`. */
  setting: string;
  /** CSS selector template, may contain `{{WRAPPER}}`. */
  selector: string;
  /** Declaration template, e.g. `color: {{VALUE}};` */
  property: string;
  /**
   * How the raw setting value serializes into CSS:
   *  - 'value'      literal (color, align, unitless) — global refs become var()
   *  - 'size'       {size, unit} -> "42px"
   *  - 'dimensions' {top,right,bottom,left,unit}
   *  - 'raw'        number without unit
   */
  valueType?: 'value' | 'size' | 'dimensions' | 'raw' | 'boxShadow';
  /** Generate `_tablet` / `_mobile` overrides as media queries. */
  responsive?: boolean;
  /** Resolve `__globals__` entries for this control as a color/typography var. */
  globalType?: 'color' | 'typography';
  /** Skip unless condition passes (e.g. only when a mode setting is 'yes'). */
  condition?: (settings: Record<string, unknown>) => boolean;
  /** Only emit on the given device(s). */
  devices?: Device[];
}

const DEVICE_SUFFIX: Record<Device, string> = {
  desktop: '',
  tablet: '_tablet',
  mobile: '_mobile',
  widescreen: '_widescreen',
};

export function getDeviceSetting(
  settings: Record<string, unknown>,
  setting: string,
  device: Device
): SettingValue {
  return settings[`${setting}${DEVICE_SUFFIX[device]}`];
}

export function resolveGlobalValue(settings: Record<string, unknown>, controlName: string, type: 'color' | 'typography'): string | null {
  return resolveControlGlobal(settings, controlName, type);
}

/**
 * Serialize a raw value into the placeholder replacements for a template.
 * Returns a map of placeholder name -> replacement string.
 */
function valuePlaceholders(value: SettingValue, valueType: CssControl['valueType'], globalVar: string | null): Record<string, string> {
  const out: Record<string, string> = {};
  if (globalVar) {
    out.VALUE = globalVar;
    out.SIZE = globalVar;
    out.UNIT = '';
    return out;
  }
  if (valueType === 'size') {
    const v = value as SizeValue | string | number | undefined;
    const size = typeof v === 'object' && v != null ? v.size : v;
    const unit = typeof v === 'object' && v != null ? v.unit || 'px' : 'px';
    out.VALUE = String(size ?? '');
    out.SIZE = String(size ?? '');
    out.UNIT = unit === 'custom' ? '' : String(unit || 'px');
    return out;
  }
  if (valueType === 'dimensions') {
    const d = value as DimensionsValue;
    out.VALUE = dimensionsToCss(value);
    out.TOP = String(d?.top ?? '');
    out.RIGHT = String(d?.right ?? '');
    out.BOTTOM = String(d?.bottom ?? '');
    out.LEFT = String(d?.left ?? '');
    out.UNIT = String(d?.unit || 'px');
    return out;
  }
  if (valueType === 'boxShadow') {
    const s = value as Record<string, unknown> | undefined;
    if (s && typeof s === 'object') {
      const unit = (s.unit as string) || 'px';
      const n = (v: unknown) => String(v ?? 0);
      out.VALUE = `${n(s.horizontal)}${unit} ${n(s.vertical)}${unit} ${n(s.blur)}${unit} ${n(s.spread)}${unit} ${s.color || 'rgba(0,0,0,0.15)'}`;
      out.HORIZONTAL = `${n(s.horizontal)}${unit}`;
      out.VERTICAL = `${n(s.vertical)}${unit}`;
      out.BLUR = `${n(s.blur)}${unit}`;
      out.SPREAD = `${n(s.spread)}${unit}`;
      out.COLOR = (s.color as string) || '';
      out.UNIT = unit;
      return out;
    }
    out.VALUE = String(value ?? '');
    return out;
  }
  // value / raw
  out.VALUE = String(value ?? '');
  out.SIZE = String(value ?? '');
  out.UNIT = '';
  return out;
}

function resolveTemplate(template: string, placeholders: Record<string, string>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (_, key) => placeholders[key] ?? '');
}

/**
 * Emit the CSS rules for a single control (across devices).
 */
export function applyCssControl(
  control: CssControl,
  settings: Record<string, unknown>,
  wrapper: string,
  ss: Stylesheet,
  devices: Device[] = ['desktop', 'tablet', 'mobile']
): void {
  if (control.condition && !control.condition(settings)) return;

  const selector = control.selector.split('{{WRAPPER}}').join(wrapper);

  for (const device of devices) {
    if (control.devices && !control.devices.includes(device)) continue;
    if (!control.responsive && device !== 'desktop') continue;

    const settingKey = control.setting;
    const value = getDeviceSetting(settings, settingKey, device);
    if (value == null || value === '') continue;

    // Skip empty size sliders. Templates export responsive "unset" placeholders
    // as `{ size: '', unit: 'px' }`; without this guard they would emit a
    // malformed declaration (e.g. `left: px;`) instead of nothing, matching
    // Elementor which prints no rule for an empty slider value.
    if (control.valueType === 'size' && typeof value === 'object' && value !== null) {
      const size = (value as SizeValue).size;
      if (size === undefined || size === null || size === '') continue;
    }

    // Global resolution takes priority over the stored literal.
    const controlName = control.responsive ? `${settingKey}${DEVICE_SUFFIX[device]}` : settingKey;
    let globalVar: string | null = null;
    if (control.globalType) {
      globalVar = resolveControlGlobal(settings, controlName, control.globalType);
      if (globalVar && isGlobalRef(value)) globalVar = globalVar;
    } else if (isGlobalRef(value)) {
      const token = globalVarToken(value as string);
      globalVar = token;
    }

    const placeholders = valuePlaceholders(value, control.valueType, globalVar);
    const property = resolveTemplate(control.property, placeholders);
    if (!property.trim()) continue;

    ss.add(selector, property, deviceMedia(device));
  }
}

export function applyCssControls(
  controls: CssControl[],
  settings: Record<string, unknown>,
  wrapper: string,
  ss: Stylesheet,
  devices: Device[] = ['desktop', 'tablet', 'mobile']
): void {
  for (const control of controls) applyCssControl(control, settings, wrapper, ss, devices);
}

/**
 * Build the typography declaration list for a global typography reference.
 * A widget that references `globals/typography?id=heading` gets each
 * sub-property emitted as `var(--e-global-typography-heading-<prop>)`.
 */
export function typographyGlobalVars(ref: string): string {
  const m = ref.match(/^globals\/typography\?id=([^&]+)/);
  if (!m) return '';
  const id = m[1];
  const props = [
    'font-family', 'font-size', 'font-weight', 'text-transform',
    'font-style', 'text-decoration', 'line-height', 'letter-spacing', 'word-spacing',
  ];
  return props.map(p => `--e-global-typography-${id}-${p}: var(--e-global-typography-${id}-${p});`).join('\n');
}
