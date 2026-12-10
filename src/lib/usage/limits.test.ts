import { describe, expect, it } from 'vitest';
import { DEFAULT_LIMITS, limitMessage, readLimits, WINDOW_MS } from './limits';

describe('readLimits', () => {
  it('uses the defaults without an override', () => {
    expect(readLimits(undefined)).toEqual(DEFAULT_LIMITS);
    expect(readLimits('')).toEqual(DEFAULT_LIMITS);
  });
  it('takes valid numbers from the JSON override and ignores the rest', () => {
    const l = readLimits('{"ai":40,"site":2.7,"copy":-1,"photo":"9","nope":5}');
    expect(l.ai).toBe(40);
    expect(l.site).toBe(2);
    expect(l.copy).toBe(DEFAULT_LIMITS.copy);
    expect(l.photo).toBe(DEFAULT_LIMITS.photo);
    expect(l).not.toHaveProperty('nope');
  });
  it('allows 0 to switch an action off', () => {
    expect(readLimits('{"copy":0}').copy).toBe(0);
  });
  it('keeps the defaults on bad JSON', () => {
    expect(readLimits('{ai:4')).toEqual(DEFAULT_LIMITS);
  });
});

describe('limitMessage', () => {
  const now = new Date('2026-12-10T12:00:00Z');
  it('says when the oldest use leaves the 24-hour window, in minutes', () => {
    const oldest = new Date(now.getTime() - WINDOW_MS + 5 * 60_000);
    expect(limitMessage('ai', 20, oldest, now)).toBe('Daily limit reached: 20 AI text requests per 24 hours. You can do this again in about 5 minutes.');
  });
  it('in hours when it is longer', () => {
    const oldest = new Date(now.getTime() - 3 * 3600_000);
    expect(limitMessage('copy', 3, oldest, now)).toMatch(/3 website copies per 24 hours\. You can do this again in about 21 hours\.$/);
  });
  it('never says 0 minutes', () => {
    expect(limitMessage('site', 0, null, now)).toMatch(/about 1 minute\.$/);
  });
});

describe('usageRows', () => {
  it('lists every kind with its use and limit', async () => {
    const { usageRows } = await import('./limits');
    const rows = usageRows({ ai: 4, junk: 9 }, DEFAULT_LIMITS);
    expect(rows.map((r) => r.kind)).toEqual(['site', 'page', 'ai', 'copy', 'photo', 'font']);
    expect(rows.find((r) => r.kind === 'ai')).toEqual({ kind: 'ai', label: 'AI text requests', used: 4, limit: 20 });
    expect(rows.find((r) => r.kind === 'site')?.used).toBe(0);
  });
});
