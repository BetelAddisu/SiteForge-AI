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
