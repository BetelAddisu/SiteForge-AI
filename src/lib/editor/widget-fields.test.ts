import { describe, it, expect } from 'vitest';

describe('guessRepeater (add-on widgets)', () => {
  it('finds list items with readable text', async () => {
    const { getFieldsFor } = await import('./widget-fields');
    const node = { id: 'a', elType: 'widget', widgetType: 'tfaccordion', settings: { accordion_list: [{ _id: 'x', list_title: 'Why repeat lab tests?', list_content: 'Because results vary over time.', set_active: 'yes' }] }, elements: [] };
    const { repeater } = getFieldsFor(node as never);
    expect(repeater?.path).toBe('accordion_list');
    expect(repeater?.items[0].fields.map((f) => f.path)).toEqual(['accordion_list.0.list_title', 'accordion_list.0.list_content']);
  });
});

describe('guessTextFields option values', () => {
  it('skips option slugs and shape settings', async () => {
    const { guessTextFields } = await import('./widget-fields');
    const fields = guessTextFields({ title_text: 'Our menu', highlight_title: 'underline-zigzag', marker_shape: 'circle', before_text: 'fade_in_up', rotating_list_text: 'dummy' }).map((f) => f.path);
    expect(fields).toEqual(['title_text', 'rotating_list_text']);
  });
});
