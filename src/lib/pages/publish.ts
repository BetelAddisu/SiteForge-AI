/**
 * Publishing multi-page sites to WordPress.
 * Nav menu widgets on WordPress show a WordPress menu (chosen by its slug).
 * SiteForge keeps one menu per project ("siteforge-<id>") listing the
 * published pages, and points every nav widget at it.
 */
import type { EditorNode } from '../editor/tree';
import { classifySection } from '../library/sections';

export const siteMenuSlug = (projectId: string) => `siteforge-${projectId.toLowerCase().replace(/[^a-z0-9]/g, '').slice(-10)}`;

/** Elementor/addon settings that hold the WordPress menu slug. */
const MENU_KEYS: Record<string, string> = {
  'nav-menu': 'menu',
  'ekit-nav-menu': 'elementskit_nav_menu',
  'navigation-menu': 'menu',
  jkit_nav_menu: 'sg_menu_choose',
  'hfe-nav-menu': 'menu',
};

export function setNavMenus(nodes: EditorNode[], slug: string): EditorNode[] {
  return nodes.map((n) => {
    const key = n.elType === 'widget' && n.widgetType ? MENU_KEYS[n.widgetType] : undefined;
    const next = key ? { ...n, settings: { ...(n.settings || {}), [key]: slug } } : n;
    return next.elements?.length ? { ...next, elements: setNavMenus(next.elements, slug) } : next;
  });
}

export function hasOwnHeader(nodes: EditorNode[]): boolean {
  const first = nodes.find((n) => n.elType === 'container' || n.elType === 'section');
  return Boolean(first && classifySection(first, { index: 0, total: nodes.length, pageKind: 'other' }).role === 'header');
}
