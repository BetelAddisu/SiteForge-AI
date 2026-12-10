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
import dns, { type LookupAddress, type LookupOptions } from 'node:dns';
import { isIP } from 'node:net';
import { Agent } from 'undici';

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
    const g = expandIPv6(ip);
    if (!g) return true;
    const v4At = (hi: number, lo: number) =>
      `${g[hi] >> 8}.${g[hi] & 255}.${g[lo] >> 8}.${g[lo] & 255}`;
    const zeros = (from: number, to: number) => g.slice(from, to).every((x) => x === 0);

    if (zeros(0, 8)) return true; // ::
    if (zeros(0, 7) && g[7] === 1) return true; // ::1
    if (zeros(0, 5) && g[5] === 0xffff) return isPrivateAddress(v4At(6, 7)); // ::ffff:a.b.c.d
    if (zeros(0, 4) && g[4] === 0xffff && g[5] === 0) return true; // ::ffff:0:a.b.c.d (SIIT)
    if (zeros(0, 6)) return true; // ::a.b.c.d (deprecated IPv4-compatible)
    if (g[0] === 0x64 && g[1] === 0xff9b) {
      // NAT64: 64:ff9b::/96 embeds IPv4; 64:ff9b:1::/48 is local-use
      return g[2] !== 0 || !zeros(3, 6) ? true : isPrivateAddress(v4At(6, 7));
    }
    if (g[0] === 0x2002) return isPrivateAddress(v4At(1, 2)); // 6to4
    if (g[0] === 0x2001 && g[1] === 0) return true; // Teredo
    if (g[0] === 0x2001 && g[1] === 0xdb8) return true; // documentation
    if ((g[0] & 0xfe00) === 0xfc00) return true; // fc00::/7 unique local
    if ((g[0] & 0xffc0) === 0xfe80) return true; // fe80::/10 link local
    if ((g[0] & 0xffc0) === 0xfec0) return true; // fec0::/10 site local
    if ((g[0] & 0xff00) === 0xff00) return true; // multicast
    return false;
  }
  return true; // not an IP at all: treat as unsafe
}

/** Expand any IPv6 text form (incl. "::" and a trailing dotted IPv4) to 8 groups. */
export function expandIPv6(ip: string): number[] | null {
  let v = ip.toLowerCase().replace(/^\[|\]$/g, '').split('%')[0];
  const dotted = v.match(/(\d+\.\d+\.\d+\.\d+)$/);
  if (dotted) {
    const p = dotted[1].split('.').map(Number);
    if (p.some((x) => x > 255)) return null;
    v = v.slice(0, -dotted[1].length) + `${((p[0] << 8) | p[1]).toString(16)}:${((p[2] << 8) | p[3]).toString(16)}`;
  }
  const halves = v.split('::');
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(':') : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const fill = halves.length === 2 ? 8 - head.length - tail.length : 0;
  if (fill < 0 || (halves.length === 1 && head.length !== 8)) return null;
  const parts = [...head, ...Array(fill).fill('0'), ...tail];
  if (parts.length !== 8 || parts.some((p) => !/^[0-9a-f]{1,4}$/.test(p))) return null;
  return parts.map((p) => parseInt(p, 16));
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

type LookupCallback = (err: NodeJS.ErrnoException | null, address: string | LookupAddress[], family?: number) => void;
type DnsAll = (host: string, opts: { all: true; verbatim: true }, cb: (err: NodeJS.ErrnoException | null, addresses: LookupAddress[]) => void) => void;

/**
 * DNS lookup for the connection itself: refuses private addresses at connect time. The check in
 * assertPublicUrl runs earlier; without this, a hostile DNS server could answer "public" to the
 * check and "private" to the connection a moment later (DNS rebinding).
 */
export function makeSafeLookup(dnsLookup: DnsAll = dns.lookup as unknown as DnsAll) {
  return (hostname: string, options: LookupOptions, callback: LookupCallback) => {
    dnsLookup(hostname, { all: true, verbatim: true }, (err, addresses) => {
      if (err) return callback(err, []);
      if (!addresses.length || addresses.some((a) => isPrivateAddress(a.address))) {
        return callback(Object.assign(new UnsafeUrlError('This address points to a private network'), { code: 'EUNSAFE' }) as NodeJS.ErrnoException, []);
      }
      if (options?.all) return callback(null, addresses);
      callback(null, addresses[0].address, addresses[0].family);
    });
  };
}

/** Connections made by safeFetch go through this agent, so the connect-time check always applies. */
const pinnedAgent = new Agent({ connect: { lookup: makeSafeLookup() } });

/**
 * fetch() that refuses unsafe targets: checks the URL and its DNS before each hop, checks the
 * address again when the connection opens (DNS rebinding), and validates every redirect.
 */
export async function safeFetch(
  raw: string,
  init: RequestInit = {},
  options: { maxRedirects?: number; timeoutMs?: number; resolve?: Resolver } = {}
): Promise<Response> {
  const maxRedirects = options.maxRedirects ?? 3;
  let current = raw;
  let req: RequestInit = { ...init, headers: new Headers(init.headers) };
  let origin: string | null = null;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const url = await assertPublicUrl(current, options.resolve);
    if (origin && url.origin !== origin) {
      // Like browsers: never forward credentials to a different site.
      const h = new Headers(req.headers);
      h.delete('authorization');
      h.delete('cookie');
      h.delete('proxy-authorization');
      req = { ...req, headers: h };
    }
    origin = url.origin;
    // Node's fetch is undici; `dispatcher` (not in the DOM RequestInit type) routes the connection
    // through the checking agent.
    const response = await fetch(url, {
      ...req,
      dispatcher: pinnedAgent,
      redirect: 'manual',
      signal: init.signal ?? AbortSignal.timeout(options.timeoutMs ?? 30000),
    } as RequestInit);
    const location = response.headers.get('location');
    if (response.status >= 300 && response.status < 400 && location) {
      const method = (req.method ?? 'GET').toUpperCase();
      if (response.status === 303 || ((response.status === 301 || response.status === 302) && method !== 'GET' && method !== 'HEAD')) {
        const h = new Headers(req.headers);
        h.delete('content-type');
        h.delete('content-length');
        req = { ...req, method: 'GET', body: undefined, headers: h };
      } else if (req.body !== undefined && req.body !== null && typeof req.body !== 'string' && !(req.body instanceof Uint8Array) && !(req.body instanceof URLSearchParams)) {
        throw new UnsafeUrlError('Cannot follow a redirect that needs the request body re-sent');
      }
      current = new URL(location, url).toString();
      continue;
    }
    return response;
  }
  throw new UnsafeUrlError('Too many redirects');
}
