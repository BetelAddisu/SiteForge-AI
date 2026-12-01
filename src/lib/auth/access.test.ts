import { describe, it, expect } from 'vitest';
import { hasAppAccess, isAdminEmail, isPublicPath, parseEmailList } from './access';

describe('parseEmailList', () => {
  it('splits on commas, spaces and semicolons and lowercases', () => {
    expect(parseEmailList(' A@x.com, b@Y.com;c@z.com ')).toEqual(['a@x.com', 'b@y.com', 'c@z.com']);
  });
  it('handles empty values', () => {
    expect(parseEmailList(undefined)).toEqual([]);
    expect(parseEmailList('')).toEqual([]);
  });
});

describe('isAdminEmail', () => {
  it('matches case-insensitively', () => {
    expect(isAdminEmail('Boss@Example.com', 'boss@example.com')).toBe(true);
  });
  it('rejects missing email or empty list', () => {
    expect(isAdminEmail(undefined, 'boss@example.com')).toBe(false);
    expect(isAdminEmail('boss@example.com', '')).toBe(false);
  });
  it('does not match partial addresses', () => {
    expect(isAdminEmail('oss@example.com', 'boss@example.com')).toBe(false);
  });
});

describe('hasAppAccess', () => {
  const env = { ADMIN_EMAILS: 'admin@x.com', ALLOWED_EMAILS: 'tester@x.com' };
  const ok = '2026-12-01T00:00:00Z';
  it('lets admins in', () => {
    expect(hasAppAccess({ email: 'admin@x.com', email_confirmed_at: ok }, env)).toBe(true);
  });
  it('lets allow-listed users in', () => {
    expect(hasAppAccess({ email: 'TESTER@x.com', email_confirmed_at: ok }, env)).toBe(true);
  });
  it('lets invited users in', () => {
    expect(hasAppAccess({ email: 'new@x.com', invited_at: ok, email_confirmed_at: ok }, env)).toBe(true);
  });
  it('refuses self-registered users', () => {
    expect(hasAppAccess({ email: 'stranger@x.com', invited_at: null, email_confirmed_at: ok }, env)).toBe(false);
  });
  it('refuses an unconfirmed account even with an admin email (squatting)', () => {
    expect(hasAppAccess({ email: 'admin@x.com', email_confirmed_at: null }, env)).toBe(false);
    expect(hasAppAccess({ email: 'tester@x.com' }, env)).toBe(false);
  });
  it('refuses missing users and missing emails', () => {
    expect(hasAppAccess(null, env)).toBe(false);
    expect(hasAppAccess({ email: '', invited_at: '2026-12-01' }, env)).toBe(false);
  });
});

describe('isPublicPath', () => {
  it('only exposes the landing and auth pages', () => {
    expect(isPublicPath('/')).toBe(true);
    expect(isPublicPath('/login')).toBe(true);
    expect(isPublicPath('/set-password')).toBe(true);
    expect(isPublicPath('/dashboard')).toBe(false);
    expect(isPublicPath('/api/users')).toBe(false);
    expect(isPublicPath('/login/../api/debug/r2')).toBe(false);
  });
});
