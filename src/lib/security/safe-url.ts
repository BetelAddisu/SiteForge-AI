/**
 * Outbound URL safety (server only).
 *
 * Any time the server fetches a URL a user typed (WordPress site, later the
 * "copy a website from its URL" feature) it must not be tricked into calling
 * internal addresses such as cloud metadata (169.254.169.254), localhost or
 * private networks. `safeFetch` checks the URL, resolves its hostname, refuses
 * private/reserved addresses, and re-checks every redirect hop.
 */
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

export class UnsafeUrlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UnsafeUrlError';
  }
}

function ipv4ToInt(ip: string): number {
  return ip.split('.').reduce((acc, part) => (acc << 8) + Number(part), 0) >>> 0;
}

const V4_BLOCKS: Array<[string, number]> = [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
];

export function isPrivateAddress(ip: string): boolean {
  const version = isIP(ip);
  if (version === 4) {
    const n = ipv4ToInt(ip);
    return V4_BLOCKS.some(([base, bits]) => {
      const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
      return (n & mask) === (ipv4ToInt(base) & mask);
    });
  }
  if (version === 6) {
    const v = ip.toLowerCase();
    if (v === '::' || v === '::1') return true;
    const mapped = v.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPrivateAddress(mapped[1]);
    if (/^f[cd]/.test(v)) return true; // fc00::/7 unique local
    if (/^fe[89ab]/.test(v)) return true; // fe80::/10 link local
    if (v.startsWith('ff')) return true; // multicast
    if (v.startsWith('2001:db8')) return true; // documentation
    return false;
  }
  return true; // not an IP at all: treat as unsafe
}

/** Synchronous checks on the URL text itself. Returns the parsed URL. */
export function parsePublicUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(String(raw).trim());
  } catch {
    throw new UnsafeUrlError('Not a valid URL');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new UnsafeUrlError('Only http and https URLs are allowed');
  }
  if (url.username || url.password) {
    throw new UnsafeUrlError('URLs with embedded credentials are not allowed');
  }
  const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!host || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new UnsafeUrlError('Internal hostnames are not allowed');
  }
  if (isIP(host) && isPrivateAddress(host)) {
    throw new UnsafeUrlError('Private or reserved IP addresses are not allowed');
  }
  if (url.port && !['80', '443', '8080', '8443'].includes(url.port)) {
    throw new UnsafeUrlError('Only standard web ports are allowed');
  }
  return url;
}

type Resolver = (host: string) => Promise<string[]>;

const defaultResolver: Resolver = async (host) => {
  const results = await lookup(host, { all: true, verbatim: true });
  return results.map((r) => r.address);
};

/** Full check including DNS: every address the host resolves to must be public. */
export async function assertPublicUrl(raw: string, resolve: Resolver = defaultResolver): Promise<URL> {
  const url = parsePublicUrl(raw);
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (isIP(host)) return url;
  let addresses: string[];
  try {
    addresses = await resolve(host);
  } catch {
    throw new UnsafeUrlError(`Could not resolve ${host}`);
  }
  if (addresses.length === 0 || addresses.some(isPrivateAddress)) {
    throw new UnsafeUrlError('This address points to a private network');
  }
  return url;
}

/**
 * fetch() that refuses unsafe targets and validates each redirect hop.
 * Note: a hostile DNS server could still answer differently between our check
 * and fetch's own lookup (DNS rebinding); acceptable for this app's risk level,
 * revisit before opening the URL importer to the public.
 */
export async function safeFetch(
  raw: string,
  init: RequestInit = {},
  options: { maxRedirects?: number; timeoutMs?: number; resolve?: Resolver } = {}
): Promise<Response> {
  const maxRedirects = options.maxRedirects ?? 3;
  let current = raw;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const url = await assertPublicUrl(current, options.resolve);
    const response = await fetch(url, {
      ...init,
      redirect: 'manual',
      signal: init.signal ?? AbortSignal.timeout(options.timeoutMs ?? 30000),
    });
    if (response.status >= 300 && response.status < 400 && response.headers.get('location')) {
      current = new URL(response.headers.get('location')!, url).toString();
      continue;
    }
    return response;
  }
  throw new UnsafeUrlError('Too many redirects');
}
