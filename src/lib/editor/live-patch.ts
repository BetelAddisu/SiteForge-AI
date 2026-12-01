/**
 * Instant canvas updates while typing. For the most common text settings we
 * know exactly which element the renderer puts the text in, so the canvas can
 * be patched in place; the full re-render follows a moment later.
 * Headings and buttons are rendered as escaped text, the text editor as HTML
 * (sanitized again before sending).
 */
import type { EditorNode } from './tree';

export type LivePatch = { selector: string; text: string } | { selector: string; html: string };

export function livePatchFor(node: EditorNode, path: string, value: unknown, sanitize?: (html: string) => string): LivePatch | null {
  if (typeof value !== 'string') return null;
  const type = node.widgetType;
  if (type === 'heading' && path === 'title') return { selector: '.elementor-heading-title', text: value };
  if (type === 'button' && path === 'text') return { selector: '.elementor-button-text', text: value };
  if (type === 'text-editor' && path === 'editor' && sanitize) return { selector: '.elementor-text-editor', html: sanitize(value) };
  return null;
}
