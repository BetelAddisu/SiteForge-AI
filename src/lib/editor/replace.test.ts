import { describe, it, expect } from 'vitest';
import { replaceNode } from './tree';
import { buildPrompt } from '../generator/ai-fill';

describe('AI rewrite helpers', () => {
  it('replaces a nested element by id', () => {
    const tree = [{ id: 'a', elType: 'container', elements: [{ id: 'b', elType: 'widget', settings: { title: 'old' } }] }];
    const out = replaceNode(tree as never, { id: 'b', elType: 'widget', settings: { title: 'new' } } as never);
    expect((out[0].elements![0].settings as { title: string }).title).toBe('new');
    expect(tree[0].elements[0].settings.title).toBe('old'); // immutable
  });
  it("puts the editor's instruction into the prompt", () => {
    const slots = [{ key: 's1', role: 'hero', kind: 'heading', plain: 'Hello there' }] as never;
    expect(buildPrompt(slots, { businessName: 'Rose' } as never, 'in Amharic')).toContain('Extra instruction from the website editor (follow it, within the rules above): in Amharic');
    expect(buildPrompt(slots, { businessName: 'Rose' } as never)).not.toContain('Extra instruction');
  });
});

import { textChanges } from './tree';
describe('textChanges', () => {
  it('lists changed texts only (no urls), plain', () => {
    const a = { id: 'a', elType: 'container', elements: [{ id: 'h', elType: 'widget', settings: { title: '<b>Old</b>', link: { url: 'x' } } }] };
    const b = { id: 'a', elType: 'container', elements: [{ id: 'h', elType: 'widget', settings: { title: '<b>New</b>', link: { url: 'y' } } }] };
    expect(textChanges(a as never, b as never)).toEqual([{ before: 'Old', after: 'New' }]);
  });
});
