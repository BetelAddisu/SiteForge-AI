/**
 * Stylesheet builder.
 *
 * Mirrors Elementor's `includes/stylesheet.php`: rules are keyed by media
 * query (desktop = "all", tablet = `@media (max-width: 1024px)`, mobile =
 * `@media (max-width: 767px)`). Rules for the same selector are merged into a
 * single declaration block, and media queries are emitted in specificity order
 * so responsive overrides win over the desktop base.
 */

interface Rule {
  selector: string;
  declarations: string;
  media: string | null;
}

function normalizeMedia(media: string | null): string | null {
  if (!media) return null;
  return media.trim().replace(/\s+/g, ' ').replace(/ ?\{ ?$/, '');
}

export class Stylesheet {
  private rules: Rule[] = [];

  /**
   * Add a rule. `declarations` is a semicolon-terminated list of
   * `property: value;` pairs.
   */
  add(selector: string, declarations: string, media: string | null = null): void {
    const sel = selector.trim();
    const dec = declarations.trim();
    if (!sel || !dec) return;
    this.rules.push({ selector: sel, declarations: dec.replace(/;+$/, ';'), media: normalizeMedia(media) });
  }

  /**
   * Add a raw CSS string (e.g. `@keyframes` blocks or custom helper rules).
   */
  addRaw(css: string): void {
    const trimmed = css.trim();
    if (!trimmed) return;
    this.rules.push({ selector: '', declarations: trimmed, media: null });
  }

  get isEmpty(): boolean {
    return this.rules.length === 0;
  }

  toString(): string {
    // Group by media so we can merge duplicate selectors.
    const groups = new Map<string, Map<string, string[]>>();
    const order: string[] = [];

    for (const rule of this.rules) {
      if (!rule.selector) {
        // Raw CSS (keyframes, helper blocks) is appended verbatim.
        if (!groups.has('\0raw')) {
          groups.set('\0raw', new Map());
          order.push('\0raw');
        }
        const rawMap = groups.get('\0raw')!;
        const key = `__raw_${rawMap.size}`;
        rawMap.set(key, [rule.declarations]);
        continue;
      }
      const media = rule.media || 'all';
      if (!groups.has(media)) {
        groups.set(media, new Map());
        order.push(media);
      }
      const selMap = groups.get(media)!;
      const existing = selMap.get(rule.selector) || [];
      if (!existing.length) selMap.set(rule.selector, existing);
      existing.push(rule.declarations);
    }

    // Order: raw first, then desktop (all), then breakpoints descending width.
    const mediaRank = (m: string): number => {
      if (m === '\0raw') return -1;
      if (m === 'all') return 0;
      const match = m.match(/max-width:\s*(\d+)/);
      return match ? 10000 - parseInt(match[1], 10) : 1;
    };
    order.sort((a, b) => mediaRank(a) - mediaRank(b));

    const out: string[] = [];
    for (const media of order) {
      const selMap = groups.get(media)!;
      if (media === '\0raw') {
        for (const [, css] of selMap) out.push(css.join(''));
        continue;
      }
      const blocks: string[] = [];
      for (const [selector, decls] of selMap) {
        blocks.push(`${selector}{${decls.join('')}}`);
      }
      if (media === 'all') {
        out.push(blocks.join('\n'));
      } else {
        out.push(`${media}{${blocks.join('')}}`);
      }
    }
    return out.join('\n');
  }
}

/**
 * CSS media-query wrapper string for a device, matching Elementor's defaults:
 * desktop is unqualified, tablet <=1024px, mobile <=767px.
 */
export function deviceMedia(device: 'desktop' | 'tablet' | 'mobile' | 'widescreen'): string | null {
  switch (device) {
    case 'desktop':
    case 'widescreen':
      return null;
    case 'tablet':
      return '@media (max-width: 1024px)';
    case 'mobile':
      return '@media (max-width: 767px)';
    default:
      return null;
  }
}
