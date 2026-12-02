import { describe, it, expect } from 'vitest';

import { limitConvertedEntries } from './import-kit';
describe('limitConvertedEntries', () => {
  it('keeps each title once, drops Elementor leftovers, puts headers/footers first, caps the count', () => {
    const e = (name: string, t = 'page') => ({ name, source: `${name}.json`, metadata: { template_type: t } });
    const list = [e('Home'), e('Home'), e('Elementor #123'), e('Hero block', 'section'), e('Main Header', 'header'), ...Array.from({ length: 60 }, (_, i) => e(`Page ${i}`))];
    const out = limitConvertedEntries(list);
    expect(out).toHaveLength(40);
    expect(out[0].name).toBe('Main Header');
    expect(out.filter((x) => x.name === 'Home')).toHaveLength(1);
    expect(out.some((x) => x.name === 'Elementor #123')).toBe(false);
  });
});
