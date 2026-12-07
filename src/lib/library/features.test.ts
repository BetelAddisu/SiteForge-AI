import { describe, it, expect } from 'vitest';
import { featureMatch, kitColorMap, pluginFor, sectionFeatures } from './features';

const w = (widgetType: string, settings = {}) => ({ id: Math.random().toString(36).slice(2, 9), elType: 'widget', widgetType, settings });
const c = (settings: Record<string, unknown>, elements: unknown[]) => ({ id: Math.random().toString(36).slice(2, 9), elType: 'container', settings, elements });

describe('sectionFeatures', () => {
  it('reads image side, columns, tone (also from kit colour refs) and plugins', () => {
    const node = c({ flex_direction: 'row', __globals__: { background_color: 'globals/colors?id=primary' } }, [c({}, [w('image')]), c({}, [w('heading'), w('text-editor'), w('ekit-button')])]);
    const f = sectionFeatures(node as never, kitColorMap({ system_colors: [{ _id: 'primary', color: '#101820' }] }));
    expect(f).toMatchObject({ columns: 2, imageSide: 'left', tone: 'dark', plugins: ['ElementsKit Lite'], hasButton: true });
  });
  it('finds cards, forms and sliders', () => {
    const cards = c({}, [w('heading'), c({ flex_direction: 'row' }, [1, 2, 3].map(() => c({}, [w('icon-box')])))]);
    expect(sectionFeatures(cards as never).cards).toBe(3);
    expect(sectionFeatures(c({}, [w('mf-text'), w('image-carousel')]) as never)).toMatchObject({ hasForm: true, hasSlider: true, plugins: ['MetForm'], tone: 'light' });
  });
  it('maps widgets to plugins', () => {
    expect(pluginFor('slides')).toBe('Elementor Pro');
    expect(pluginFor('jkit_nav_menu')).toBe('Jeg Elementor Kit');
    expect(pluginFor('heading')).toBeNull();
  });
  it('scores matching layouts higher', () => {
    const want = { columns: 2, imageSide: 'right' as const, cards: 0, tone: 'light' as const };
    expect(featureMatch(want, { columns: 2, imageSide: 'right', cards: 0, tone: 'light' })).toBeGreaterThan(featureMatch(want, { columns: 1, imageSide: 'none', cards: 3, tone: 'dark' }));
  });
});
