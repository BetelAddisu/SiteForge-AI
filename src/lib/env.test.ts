import { describe, expect, it, vi } from 'vitest';
import { checkEnv, logEnvReport } from './env';

const good = {
  NEXT_PUBLIC_SUPABASE_URL: 'https://abc.supabase.co',
  NEXT_PUBLIC_SUPABASE_ANON_KEY: 'a'.repeat(40),
  SUPABASE_SERVICE_ROLE_KEY: 'b'.repeat(40),
  DATABASE_URL: 'postgresql://u:p@host:6543/postgres',
  DIRECT_URL: 'postgresql://u:p@host:5432/postgres',
  ENCRYPTION_KEY: 'x'.repeat(32),
  R2_ENDPOINT: 'https://acc.r2.cloudflarestorage.com',
  R2_ACCESS_KEY_ID: 'k', R2_SECRET_ACCESS_KEY: 's', R2_BUCKET_NAME: 'templates',
  ADMIN_EMAILS: 'a@b.c', UNSPLASH_ACCESS_KEY: 'u', NEXT_PUBLIC_APP_URL: 'https://app', GroqAPI: 'g',
};

describe('checkEnv', () => {
  it('is quiet when everything is set', () => {
    expect(checkEnv(good)).toEqual({ missing: [], invalid: [], warnings: [] });
  });
  it('names missing and wrong settings, never their values', () => {
    const r = checkEnv({ ...good, ENCRYPTION_KEY: 'short-secret', DATABASE_URL: 'mysql://x', R2_BUCKET_NAME: ' ' });
    expect(r.missing).toEqual(['R2_BUCKET_NAME']);
    expect(r.invalid.join(' ')).toMatch(/ENCRYPTION_KEY: must be at least 16/);
    expect(r.invalid.join(' ')).toMatch(/DATABASE_URL/);
    expect(r.invalid.join(' ')).not.toContain('short-secret');
  });
  it('warns about optional features and missing AI keys', () => {
    const { GroqAPI: _g, UNSPLASH_ACCESS_KEY: _u, ...rest } = good;
    const r = checkEnv({ ...rest, USAGE_LIMITS: '{bad' });
    expect(r.warnings.join(' ')).toMatch(/UNSPLASH_ACCESS_KEY is not set/);
    expect(r.warnings.join(' ')).toMatch(/No AI key/);
    expect(r.invalid).toContain('USAGE_LIMITS: must be JSON, e.g. {"ai":40}');
  });
  it('logEnvReport says whether the app can run', () => {
    const log = { error: vi.fn(), warn: vi.fn() };
    expect(logEnvReport(checkEnv(good), log)).toBe(true);
    expect(logEnvReport(checkEnv({}), log)).toBe(false);
    expect(log.error).toHaveBeenCalledWith(expect.stringMatching(/^\[env\] Missing required settings: NEXT_PUBLIC_SUPABASE_URL/));
  });
});
