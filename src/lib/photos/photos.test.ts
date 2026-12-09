import { describe, it, expect } from 'vitest';
import { photoScore, topicsFor } from './topics';
import { replacePhotos, type LibraryPhoto } from './replace';
import type { EditorNode } from '../editor/tree';

const n = (widgetType: string | null, settings: Record<string, unknown>, elements: EditorNode[] = []): EditorNode =>
  ({ id: Math.random().toString(36).slice(2, 9), elType: widgetType ? 'widget' : 'container', ...(widgetType ? { widgetType } : {}), settings, elements } as EditorNode);
const P = (i: number, w = 1600, h = 1000): LibraryPhoto => ({ url: `https://images.unsplash.com/photo-${i}`, alt: `Photo ${i}`, width: w, height: h });

describe('photo topics', () => {
  it('matches a business to its topics, then general ones', () => {
    expect(topicsFor('Abebe Coffee — single-origin coffee roaster in Addis Ababa').slice(0, 2)).toEqual(['coffee', 'ethiopia']);
    expect(topicsFor('Something unusual')).toEqual(['office', 'people', 'colourful', 'nature']);
  });
  it('ranks popular and colourful photos higher', () => {
    expect(photoScore(5000, '#e63946')).toBeGreaterThan(photoScore(5000, '#808080'));
    expect(photoScore(5000, '#808080')).toBeGreaterThan(photoScore(10, '#808080'));
  });
});

describe('replacePhotos', () => {
  const kitImg = { url: 'https://kitpro.site/wp-content/uploads/2023/demo-hero.jpg', id: 123 };
  it('replaces kit pictures in content sections, keeps header/footer, logos and small icons', () => {
    const header = n(null, {}, [n('image', { image: { url: 'https://kitpro.site/uploads/logo.png' } })]);
    const hero = n(null, { background_background: 'classic', background_image: { url: 'https://kitpro.site/uploads/hero-bg.jpg' } }, [
      n('image', { image: kitImg }),
      n('image', { image: { url: 'https://kitpro.site/uploads/icon-1.png' }, width: { unit: 'px', size: 64 } }),
      n('image', { image: { url: 'https://kitpro.site/uploads/brand-logo.png' } }),
    ]);
    const footer = n(null, {}, [n('image', { image: kitImg })]);
    const r = replacePhotos([{ node: header, role: 'header' }, { node: hero, role: 'hero' }, { node: footer, role: 'footer' }], [P(1), P(2), P(3, 800, 1200)]);
    const json = JSON.stringify(r.nodes);
    expect(r.replaced).toBe(2);
    expect(r.nodes[0]).toBe(header);
    expect(r.nodes[2]).toBe(footer);
    expect(json).toContain('photo-1');
    expect(json).toContain('photo-2');
    expect(json).toContain('icon-1.png');
    expect(json).toContain('brand-logo.png');
    expect(json).not.toContain('hero-bg.jpg');
  });
  it('does nothing without library photos', () => {
    const hero = n(null, {}, [n('image', { image: kitImg })]);
    expect(replacePhotos([{ node: hero, role: 'hero' }], []).replaced).toBe(0);
  });
  it('keeps decorative backgrounds (patterns, shapes)', () => {
    const sec = n(null, { background_background: 'classic', background_image: { url: 'https://kit.site/uploads/pattern-dots.png' } });
    expect(replacePhotos([{ node: sec, role: 'services' }], [P(1)]).replaced).toBe(0);
  });
});
