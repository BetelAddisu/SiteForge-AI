import { describe, it, expect, vi, afterEach } from 'vitest';
import { assertPublicUrl, isPrivateAddress, parsePublicUrl, safeFetch, UnsafeUrlError } from './safe-url';

describe('isPrivateAddress', () => {
  it.each(['127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254', '0.0.0.0', '100.64.0.1', '::1', '::ffff:127.0.0.1', 'fd00::1', 'fe80::1'])(
    'blocks %s',
    (ip) => expect(isPrivateAddress(ip)).toBe(true)
  );
  it.each(['8.8.8.8', '172.32.0.1', '104.16.0.1', '2606:4700::1111'])('allows %s', (ip) =>
    expect(isPrivateAddress(ip)).toBe(false)
  );
});

describe('parsePublicUrl', () => {
  it('accepts normal websites', () => {
    expect(parsePublicUrl('https://example.com/wp').hostname).toBe('example.com');
  });
  it.each([
    'ftp://example.com',
    'file:///etc/passwd',
    'http://localhost:3000',
    'http://foo.localhost',
    'http://169.254.169.254/latest/meta-data/',
    'http://[::1]/',
    'http://user:pass@example.com',
    'http://example.com:6379',
    'not a url',
  ])('rejects %s', (u) => {
    expect(() => parsePublicUrl(u)).toThrow(UnsafeUrlError);
  });
});

describe('assertPublicUrl (DNS)', () => {
  it('rejects hostnames that resolve to private addresses', async () => {
    await expect(assertPublicUrl('https://evil.example', async () => ['10.0.0.5'])).rejects.toThrow(UnsafeUrlError);
  });
  it('rejects when any resolved address is private', async () => {
    await expect(assertPublicUrl('https://mixed.example', async () => ['8.8.8.8', '127.0.0.1'])).rejects.toThrow(UnsafeUrlError);
  });
  it('accepts public resolutions', async () => {
    await expect(assertPublicUrl('https://ok.example', async () => ['93.184.215.14'])).resolves.toBeInstanceOf(URL);
  });
});

describe('safeFetch redirects', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('refuses a redirect into a private network', async () => {
    const fetchMock = vi.fn(async () =>
      new Response(null, { status: 302, headers: { location: 'http://169.254.169.254/latest' } })
    );
    vi.stubGlobal('fetch', fetchMock);
    await expect(safeFetch('https://ok.example', {}, { resolve: async () => ['93.184.215.14'] })).rejects.toThrow(UnsafeUrlError);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('follows a safe redirect and returns the final response', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 301, headers: { location: 'https://www.ok.example/' } }))
      .mockResolvedValueOnce(new Response('hi', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const res = await safeFetch('http://ok.example', {}, { resolve: async () => ['93.184.215.14'] });
    expect(res.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('gives up after too many redirects', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 302, headers: { location: '/again' } })));
    await expect(safeFetch('https://ok.example', {}, { maxRedirects: 2, resolve: async () => ['93.184.215.14'] })).rejects.toThrow('Too many redirects');
  });
});
