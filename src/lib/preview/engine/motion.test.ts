import { describe, it, expect } from 'vitest';
import { renderElementorToHtml } from '../render';
import { entranceName, motionFor, usedAnimations } from './motion';

describe('motion', () => {
  it('maps Elementor animation names, unknown ones fade in, none is none', () => {
    expect(entranceName('fadeInUp')).toBe('fadeInUp');
    expect(entranceName('bounceInLeft')).toBe('fadeInLeft');
    expect(entranceName('somethingNew')).toBe('fadeIn');
    expect(entranceName('none')).toBeNull();
    expect(entranceName('')).toBeNull();
  });

  it('reads widget and container keys, delay, speed, hover and sticky', () => {
    const w = motionFor({ id: 'w', elType: 'widget', widgetType: 'button', settings: { _animation: 'zoomIn', _animation_delay: 300, animation_duration: 'fast', hover_animation: 'grow' } } as never);
    expect(w.classes).toEqual(['sf-anim', 'sf-hover-grow']);
    expect(w.attrs).toEqual({ 'data-sf-anim': 'zoomIn', 'data-sf-delay': '300', 'data-sf-duration': '0.75s' });
    const c = motionFor({ id: 'c', elType: 'container', settings: { animation: 'fadeInLeft', sticky: 'top', sticky_offset: { size: 10 } } } as never);
    expect(c.classes).toEqual(['sf-anim', 'sf-sticky-top']);
    expect(c.attrs['data-sf-sticky-offset']).toBe('10');
    // a widget's `animation` key is not an entrance animation (e.g. a slider setting)
    expect(motionFor({ id: 'x', elType: 'widget', settings: { animation: 'slide' } } as never).classes).toEqual([]);
  });

  it('renders the classes, only the keyframes the page uses, and the script', () => {
    const tree = [{ id: 'c1', elType: 'container', settings: { animation: 'fadeInUp' }, elements: [{ id: 'h1', elType: 'widget', widgetType: 'heading', settings: { title: 'Hi', _animation: 'zoomIn' } }] }];
    expect([...usedAnimations(tree as never)].sort()).toEqual(['fadeInUp', 'zoomIn']);
    const html = renderElementorToHtml(tree as never);
    expect(html).toMatch(/class="[^"]*sf-anim[^"]*" data-sf-anim="fadeInUp"/);
    expect(html).toContain('@keyframes sf-zoomIn');
    expect(html).not.toContain('@keyframes sf-rollIn');
    expect(html).toContain('window.sfReplayMotion');
    expect(html).toContain('html.sf-editing .sf-anim');
  });
});
