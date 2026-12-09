import { describe, it, expect } from 'vitest';
import { readPlanDraft } from './plan-draft';

describe('plan draft', () => {
  const plan = { mode: 'single', kitId: 'k1', kitName: 'Salon kit', reason: 'You chose this kit.', sections: [], pages: ['About', 'Contact'], aiUsed: false };
  it('reads a saved draft and fills defaults', () => {
    expect(readPlanDraft({ mode: 'single', kitChoice: 'k1', plan, pages: ['About'] })).toMatchObject({ mode: 'single', kitChoice: 'k1', url: '', usePhotos: true, pages: ['About'], plan: { kitName: 'Salon kit' } });
    expect(readPlanDraft({ mode: 'single', plan: { ...plan, kitChosen: true } })?.plan?.kitChosen).toBe(true);
    expect(readPlanDraft({ mode: 'mix', plan: null })).toMatchObject({ mode: 'mix', plan: null, pages: [] });
  });
  it('ignores missing or malformed drafts', () => {
    expect(readPlanDraft(null)).toBeNull();
    expect(readPlanDraft({ mode: 'other', plan: null })).toBeNull();
    expect(readPlanDraft({ mode: 'single', plan: { ...plan, sections: 'x' } })).toBeNull();
  });
});
