import { describe, it, expect, vi, afterEach } from 'vitest';
import { assertPublicUrl, isPrivateAddress, parsePublicUrl, safeFetch, UnsafeUrlError, makeSafeLookup } from './safe-url';

describe('isPrivateAddress', () => {
  it.each(['127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254', '0.0.0.0', '100.64.0.1', '::1', '::ffff:127.0.0.1', 'fd00::1', 'fe80::1'])(
    'blocks %s',
    (ip) => expect(isPrivateAddress(ip)).toBe(true)
  );
  it.each(['8.8.8.8', '172.32.0.1', '104.16.0.1', '2606:4700::1111'])('allows %s', (ip) =>
    expect(isPrivateAddress(ip)).toBe(false)
  );
});

describe('IPv6 forms that hide IPv4 (via the URL parser)', () => {
  it.each([
    'http://[::ffff:a9fe:a9fe]/',
    'http://[::ffff:127.0.0.1]/',
    'http://[::7f00:1]/',
    'http://[64:ff9b::a9fe:a9fe]/',
    'http://[2002:7f00:1::]/',
    'http://[::1]/',
    'http://[0:0:0:0:0:0:0:1]/',
    'http://[fec0::1]/',
    'http://[2001:0:4136:e378:8000:63bf:3fff:fdd2]/',
  ])('rejects %s', (u) => {
    expect(() => parsePublicUrl(u)).toThrow(UnsafeUrlError);
  });
  it('accepts a public IPv6 literal', () => {
    expect(parsePublicUrl('http://[2606:4700:4700::1111]/').hostname).toBe('[2606:4700:4700::1111]');
  });
  it('treats decimal/hex IPv4 tricks as their real address', () => {
    for (const u of ['http://2130706433/', 'http://0x7f.1/', 'http://127.0.0.1./', 'http://017700000001/']) {
      expect(() => parsePublicUrl(u)).toThrow(UnsafeUrlError);
    }
  });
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

  it('drops the Authorization header when redirected to another site', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 302, headers: { location: 'https://other.example/x' } }))
      .mockResolvedValueOnce(new Response('ok', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    await safeFetch('https://ok.example', { headers: { Authorization: 'Basic c2VjcmV0' } }, { resolve: async () => ['93.184.215.14'] });
    const first = new Headers(fetchMock.mock.calls[0][1].headers);
    const second = new Headers(fetchMock.mock.calls[1][1].headers);
    expect(first.get('authorization')).toBe('Basic c2VjcmV0');
    expect(second.get('authorization')).toBeNull();
  });

  it('keeps the Authorization header on a same-site redirect', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 301, headers: { location: '/wp-json/' } }))
      .mockResolvedValueOnce(new Response('ok', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    await safeFetch('https://ok.example/a', { headers: { Authorization: 'Basic x' } }, { resolve: async () => ['93.184.215.14'] });
    expect(new Headers(fetchMock.mock.calls[1][1].headers).get('authorization')).toBe('Basic x');
  });

  it('turns a POST into a GET without body after a 303/302', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 302, headers: { location: '/done' } }))
      .mockResolvedValueOnce(new Response('ok', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    await safeFetch('https://ok.example/post', { method: 'POST', body: '{"a":1}' }, { resolve: async () => ['93.184.215.14'] });
    expect(fetchMock.mock.calls[1][1].method).toBe('GET');
    expect(fetchMock.mock.calls[1][1].body).toBeUndefined();
  });

  it('gives up after too many redirects', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 302, headers: { location: '/again' } })));
    await expect(safeFetch('https://ok.example', {}, { maxRedirects: 2, resolve: async () => ['93.184.215.14'] })).rejects.toThrow('Too many redirects');
  });
});

describe('connect-time DNS check (DNS rebinding)', () => {
  const fakeDns = (addrs: string[]) => ((_h: string, _o: unknown, cb: (e: null, a: { address: string; family: number }[]) => void) => cb(null, addrs.map((address) => ({ address, family: address.includes(':') ? 6 : 4 })))) as Parameters<typeof makeSafeLookup>[0];
  const run = (addrs: string[], all = false) => new Promise<{ err: unknown; address: unknown }>((resolve) => {
    makeSafeLookup(fakeDns(addrs))('host.example', { all }, (err, address) => resolve({ err, address }));
  });
  it('lets a public address through', async () => {
    expect(await run(['93.184.215.14'])).toEqual({ err: null, address: '93.184.215.14' });
  });
  it('refuses when the answer has turned private by the time we connect', async () => {
    const r = await run(['93.184.215.14', '169.254.169.254']);
    expect(r.err).toBeInstanceOf(UnsafeUrlError);
    expect((await run(['127.0.0.1'])).err).toBeInstanceOf(UnsafeUrlError);
  });
  it('returns every address when asked for all', async () => {
    expect((await run(['93.184.215.14', '2606:2800:21f:cb07:6820:80da:af6b:8b2c'], true)).address).toHaveLength(2);
  });
});

