import { describe, it, expect, afterEach, vi } from 'vitest';

vi.mock('../prisma', () => ({ prisma: {} }));

import { encryptPassword, decryptPassword, EncryptionKeyMissingError } from './index';

describe('WordPress password encryption', () => {
  const original = process.env.ENCRYPTION_KEY;
  afterEach(() => {
    process.env.ENCRYPTION_KEY = original;
  });

  it('round-trips with authenticated encryption (v2)', () => {
    process.env.ENCRYPTION_KEY = 'a-test-key-that-is-long-enough';
    const stored = encryptPassword('abcd efgh ijkl');
    expect(stored.startsWith('v2:')).toBe(true);
    expect(stored).not.toContain('abcd');
    expect(decryptPassword(stored)).toBe('abcd efgh ijkl');
  });

  it('refuses to work without a key (no hard-coded fallback)', () => {
    delete process.env.ENCRYPTION_KEY;
    expect(() => encryptPassword('x')).toThrow(EncryptionKeyMissingError);
  });

  it('rejects short keys', () => {
    process.env.ENCRYPTION_KEY = 'short';
    expect(() => encryptPassword('x')).toThrow(EncryptionKeyMissingError);
  });

  it('detects tampering', () => {
    process.env.ENCRYPTION_KEY = 'a-test-key-that-is-long-enough';
    const stored = encryptPassword('secret');
    const parts = stored.split(':');
    parts[3] = (parts[3][0] === '0' ? '1' : '0') + parts[3].slice(1);
    expect(() => decryptPassword(parts.join(':'))).toThrow();
  });

  it('fails with a different key', () => {
    process.env.ENCRYPTION_KEY = 'a-test-key-that-is-long-enough';
    const stored = encryptPassword('secret');
    process.env.ENCRYPTION_KEY = 'another-key-that-is-long-enough';
    expect(() => decryptPassword(stored)).toThrow();
  });
});
