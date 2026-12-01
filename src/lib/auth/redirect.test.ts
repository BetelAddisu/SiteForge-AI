import { describe, it, expect } from 'vitest';
import { safeNextPath } from './redirect';

const origin = 'https://app.example';

describe('safeNextPath', () => {
  it('follows same-site paths', () => {
    expect(safeNextPath('?next=%2Fprojects%2F1%2Feditor', origin)).toBe('/projects/1/editor');
    expect(safeNextPath('?next=%2Ftemplates%3Fq%3Dwine', origin)).toBe('/templates?q=wine');
  });
  it.each(['//evil.com', '/\\evil.com', '/\t/evil.com', 'https://evil.com/x', 'javascript:alert(1)'])(
    'refuses %s',
    (next) => {
      expect(safeNextPath(`?next=${encodeURIComponent(next)}`, origin)).toBe('/dashboard');
    }
  );
  it('defaults to the dashboard', () => {
    expect(safeNextPath('', origin)).toBe('/dashboard');
  });
});
