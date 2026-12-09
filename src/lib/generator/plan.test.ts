import { describe, it, expect } from 'vitest';
import { defaultPages, pickBest, PlanInput } from './plan';

describe('plan helpers', () => {
  it('suggests a booking page for appointment businesses', () => {
    expect(defaultPages({ businessName: 'x', industry: 'Hair salon' } as never)).toContain('Booking');
    expect(defaultPages({ businessName: 'x', industry: 'Software' } as never)).toEqual(['About', 'Services', 'Contact']);
  });
  it('prefers matching kits and confident sections', () => {
    const rows = [
      { id: 'a', kitName: 'Other', confidence: 0.5, kitScore: 0, sameKit: false },
      { id: 'b', kitName: 'Salon Kit', confidence: 0.9, kitScore: 3, sameKit: true },
    ];
    for (let i = 0; i < 10; i++) expect(pickBest(rows)?.id).toBe('b');
    expect(pickBest([])).toBeNull();
  });
  it('validates plans coming from the browser', () => {
    expect(PlanInput.safeParse({ mode: 'mix', kitId: 'k1', sections: [{ id: 's1', role: 'hero' }] }).success).toBe(true);
    expect(PlanInput.safeParse({ mode: 'evil', kitId: 'k1' }).success).toBe(false);
    expect(PlanInput.safeParse({ mode: 'mix', kitId: 'k1', sections: Array.from({ length: 20 }, (_, i) => ({ id: `s${i}`, role: 'x' })) }).success).toBe(false);
  });
});

import { sweepLorem } from './fill';
describe('sweepLorem', () => {
  it('replaces leftover lorem ipsum in any field, keeps urls', () => {
    const tree = [{ id: 'a', elType: 'widget', settings: { ekit_desc: 'Lorem ipsum dolor sit amet', items: [{ text: '<p>Lorem ipsum dolor</p>' }], link: { url: 'https://x.test/lorem-ipsum' } } }];
    const { tree: out, replaced } = sweepLorem(tree as never, { businessName: 'Rose', mainService: 'Bouquets' } as never);
    expect(replaced).toBe(2);
    expect(JSON.stringify(out)).not.toMatch(/Lorem ipsum dolor/);
    expect((out[0].settings as { link: { url: string } }).link.url).toBe('https://x.test/lorem-ipsum');
  });
});

describe('toneBonus (client photos steer section choice)', () => {
  it('prefers matching backgrounds and ignores unknown tones', async () => {
    const { toneBonus } = await import('./plan');
    expect(toneBonus('light', 'light')).toBe(1);
    expect(toneBonus('light', 'dark')).toBe(-0.5);
    expect(toneBonus('dark', 'image')).toBe(0);
    expect(toneBonus(null, 'dark')).toBe(0);
  });
});

describe('kitToneFrom (client photos steer the kit choice)', () => {
  it('needs a clear majority', async () => {
    const { kitToneFrom } = await import('./plan');
    expect(kitToneFrom({ light: 6, dark: 1 })).toBe('light');
    expect(kitToneFrom({ light: 1, dark: 4 })).toBe('dark');
    expect(kitToneFrom({ light: 3, dark: 2 })).toBeNull();
    expect(kitToneFrom({ light: 1, dark: 0 })).toBeNull();
    expect(kitToneFrom(undefined)).toBeNull();
  });
});
