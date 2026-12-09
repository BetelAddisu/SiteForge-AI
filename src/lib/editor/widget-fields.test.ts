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
