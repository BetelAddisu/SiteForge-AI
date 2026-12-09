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

describe('guessTextFields switches', () => {
  it('never treats on/off switches in *_title / *_text keys as text', async () => {
    const { guessTextFields } = await import('./widget-fields');
    const fields = guessTextFields({ show_title: 'yes', enable_sub_title: 'yes', show_heading: 'yes', title_text: 'none', item_title: 'auto', link_title: 'self', typed_list_text: 'coffee' }).map((f) => f.path);
    expect(fields).toEqual(['typed_list_text']);
  });
});
