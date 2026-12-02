import { describe, it, expect } from 'vitest';
import { designCheck } from './design-check';

describe('designCheck', () => {
  it('flags missing call to action, contact, placeholders and long text', () => {
    const page = [{ id: 's1', elType: 'container', elements: [
      { id: 'h', elType: 'widget', widgetType: 'heading', settings: { title: 'Welcome', header_size: 'h1' } },
      { id: 't', elType: 'widget', widgetType: 'text-editor', settings: { editor: `<p>${'word '.repeat(130)}</p>` } },
    ] }, { id: 's2', elType: 'container', elements: [{ id: 'q', elType: 'widget', widgetType: 'testimonial', settings: { testimonial_content: 'Add a real customer quote here.' } }] }];
    const f = designCheck(page as never, { isHome: true });
    const msgs = f.map((x) => x.message).join('\n');
    expect(msgs).toMatch(/No button/);
    expect(msgs).toMatch(/reach you/);
    expect(f.find((x) => /Placeholder/.test(x.message))?.elementId).toBe('s2');
    expect(f.find((x) => /Long text/.test(x.message))?.elementId).toBe('t');
  });
  it('is quiet for a complete page', () => {
    const page = [{ id: 's1', elType: 'container', elements: [
      { id: 'h', elType: 'widget', widgetType: 'heading', settings: { title: 'Fresh cakes', header_size: 'h1' } },
      { id: 'i', elType: 'widget', widgetType: 'image', settings: {} },
      { id: 'b', elType: 'widget', widgetType: 'button', settings: { text: 'Order', link: { url: '#' } } },
      { id: 'c', elType: 'widget', widgetType: 'text-editor', settings: { editor: 'Email hello@cakes.et' } },
    ] }];
    expect(designCheck(page as never, { isHome: true })).toEqual([]);
  });
});
