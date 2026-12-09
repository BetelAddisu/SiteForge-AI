import { describe, it, expect } from 'vitest';
import { renderElementorToHtml } from '../render';
import { translateAddon, genericAddon } from './addon-map';

const render = (widgetType: string, settings: Record<string, unknown>) => {
  const html = renderElementorToHtml([{ id: 'c', elType: 'container', settings: {}, elements: [{ id: 'w', elType: 'widget', widgetType, settings, elements: [] }] } as never]);
  return html.slice(html.indexOf('<body'));
};

describe('add-on widgets', () => {
  it('maps accordions, counters and bars to core widgets', () => {
    expect(translateAddon('tfaccordion', { accordion_list: [{ list_title: 'Q1', list_content: 'A1' }] })).toEqual({ widgetType: 'accordion', settings: { tabs: [{ tab_title: 'Q1', tab_content: 'A1' }] } });
    const counter = render('premium-counter', { premium_counter_end_value: 8451, premium_counter_suffix: '+', premium_counter_title: 'staff' });
    expect(counter).toContain('data-target="8451"');
    expect(counter).toContain('staff');
    expect(render('jkit_progress_bar', { sg_progress_title: 'Quality', sg_progress_percentage: { size: 92 } })).toContain('width:92%');
  });

  it('renders headings with the highlighted part and escapes text', () => {
    const h = render('rkit_advanced_heading', { text: 'All your {{Questions}} <b>', html_tag: 'h2' });
    expect(h).toContain('<span style="color:var(--e-global-color-primary)">Questions</span>');
    expect(h).toContain('&lt;b&gt;');
    expect(render('pp-dual-heading', { first_text: 'Our', second_text: 'Clients' })).toContain('Clients</span>');
  });

  it('never shows the placeholder for the mapped widgets', () => {
    for (const t of ['tp-button', 'tp-heading-title', 'elementskit-header-info', 'elementskit-piechart', 'pp-flipbox', 'tfteam', 'price-list', 'jkit_mailchimp']) {
      expect(render(t, { button_text: 'Go', title: 'T', ekit_piechart_percentage: 40 })).not.toContain('not yet supported');
    }
  });

  it('generic fallback shows title, text and button of unknown add-ons', () => {
    const g = genericAddon({ box_title: 'Hello', box_description: 'World', btn_text: 'Click', title_color: '#fff' });
    expect(g).toContain('<h3>Hello</h3>');
    expect(g).toContain('World');
    expect(g).toContain('Click');
    expect(genericAddon({ title_color: '#fff' })).toBeNull();
    expect(render('some-unknown-widget', { only_color: '#fff' })).toContain('not yet supported');
  });
});
