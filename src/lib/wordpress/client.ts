/**
 * WordPress REST client (server only).
 * - Finds the API root itself: /wp-json/ when pretty permalinks work, else
 *   /?rest_route= (sites on "Plain" permalinks).
 * - All requests go through safeFetch (no internal addresses, safe redirects).
 * - Publishing uses the SiteForge Connector plugin (siteforge/v1), because
 *   core WordPress does not let the API write Elementor's page data.
 */
import { safeFetch, UnsafeUrlError } from '../security/safe-url';

export interface WordPressConfig {
  siteUrl: string;
  username: string;
  appPassword: string;
}

export class WordPressError extends Error {
  constructor(message: string, public status: number, public code?: string) {
    super(message);
    this.name = 'WordPressError';
  }
}

type RootMode = { kind: 'pretty'; base: string } | { kind: 'query'; base: string };

export interface ConnectorStatus {
  ok: boolean;
  version: string;
  elementor: string | null;
  elementorPro: string | null;
  user: string | null;
  canPublish: boolean;
  canUpload: boolean;
  /** Connector 1.1+: working forms (contact, booking, newsletter). */
  forms?: boolean;
  /** Connector 1.5+: saves font files sent with a page (uploaded brand fonts, Amharic). */
  fonts?: boolean;
  /** Connector 1.2+: site menus for multi-page sites. */
  menus?: boolean;
  /** Connector 1.4+: exact-copy (full HTML) pages. */
  rawPages?: boolean;
}

export interface FormEntry {
  id: number;
  type: 'contact' | 'booking' | 'newsletter' | string;
  date: string;
  page: { id: number; title: string };
  fields: Record<string, string>;
  mailed: boolean;
}

export interface PublishResult {
  id: number;
  status: string;
  link: string;
  editLink: string;
  images?: { imported: number; failed: number };
}

export class WordPressClient {
  private site: string;
  private auth: string;
  private root: RootMode | null = null;

  constructor(config: WordPressConfig) {
    this.site = config.siteUrl.trim().replace(/\/+$/, '');
    this.auth = `Basic ${Buffer.from(`${config.username}:${config.appPassword}`).toString('base64')}`;
  }

  /** Build the URL for a REST route like "/wp/v2/users/me". */
  url(route: string, query: Record<string, string> = {}): string {
    if (!this.root) throw new Error('API root not discovered yet');
    const qs = new URLSearchParams(query).toString();
    if (this.root.kind === 'pretty') return `${this.root.base}${route}${qs ? `?${qs}` : ''}`;
    return `${this.root.base}/?rest_route=${encodeURIComponent(route)}${qs ? `&${qs}` : ''}`;
  }

  async discover(): Promise<RootMode> {
    if (this.root) return this.root;
    const tryJson = async (u: string) => {
      const r = await safeFetch(u, { headers: { Accept: 'application/json' } }).catch((e) => {
        if (e instanceof UnsafeUrlError) throw e; // refused address: report that, not "no WordPress"
        return null;
      });
      if (!r || !r.ok || !(r.headers.get('content-type') || '').includes('json')) return false;
      const j = (await r.json().catch(() => null)) as { namespaces?: unknown } | null;
      return Boolean(j && Array.isArray(j.namespaces));
    };
    if (await tryJson(`${this.site}/wp-json/`)) this.root = { kind: 'pretty', base: `${this.site}/wp-json` };
    else if (await tryJson(`${this.site}/?rest_route=/`)) this.root = { kind: 'query', base: this.site };
    else throw new WordPressError('No WordPress REST API found at this address. Check the site URL.', 404, 'no_rest_api');
    return this.root;
  }

  async request<T>(route: string, init: RequestInit = {}, query: Record<string, string> = {}): Promise<T> {
    await this.discover();
    const res = await safeFetch(this.url(route, query), {
      ...init,
      headers: { Authorization: this.auth, Accept: 'application/json', ...(init.body ? { 'Content-Type': 'application/json' } : {}), ...(init.headers as Record<string, string> | undefined) },
    }, { timeoutMs: 120000 });
    const text = await res.text();
    let data: unknown = null;
    try { data = text ? JSON.parse(text) : null; } catch { /* non-JSON */ }
    if (!res.ok) {
      const err = (data ?? {}) as { code?: string; message?: string };
      throw new WordPressError(explain(res.status, err.code, err.message), res.status, err.code);
    }
    return data as T;
  }

  /** Who are we logged in as, and can we edit pages? */
  async me(): Promise<{ username: string; name: string; canEditPages: boolean }> {
    const u = await this.request<{ slug?: string; username?: string; name?: string; capabilities?: Record<string, boolean> }>('/wp/v2/users/me', {}, { context: 'edit' });
    return { username: u.username ?? u.slug ?? '', name: u.name ?? '', canEditPages: Boolean(u.capabilities?.edit_pages) };
  }

  async connectorStatus(): Promise<ConnectorStatus | null> {
    try {
      return await this.request<ConnectorStatus>('/siteforge/v1/status');
    } catch (e) {
      if (e instanceof WordPressError && (e.code === 'rest_no_route' || e.status === 404)) return null;
      throw e;
    }
  }

  async publishPage(page: { id?: number; title: string; slug?: string; status: 'draft' | 'publish'; elementorData: unknown[]; html?: string; importImages?: boolean; notifyEmail?: string; fullPage?: boolean; css?: string; fontsUrl?: string; fonts?: { name: string; format: string; data: string }[]; fontCss?: string }): Promise<PublishResult> {
    return this.request<PublishResult>('/siteforge/v1/pages', { method: 'POST', body: JSON.stringify(page) });
  }

  /** Save an exact-copy page (Connector 1.4+). */
  async saveRawPage(page: { id?: number; title: string; slug: string; status: 'draft' | 'publish'; html: string; group: string; key: string; notifyEmail?: string; copyAssets?: boolean }): Promise<{ id: number; status: string; link: string; stylesheetsCopied: number }> {
    return this.request('/siteforge/v1/raw-page', { method: 'POST', body: JSON.stringify(page) });
  }

  /** Create/update the site menu (Connector 1.2+). Items in order. */
  async saveMenu(menu: { slug: string; name: string; items: { pageId: number; title: string }[] }): Promise<{ id: number; slug: string; count: number }> {
    return this.request('/siteforge/v1/menu', { method: 'POST', body: JSON.stringify(menu) });
  }

  /** Form messages stored by the connector (newest first). */
  async entries(perPage = 50): Promise<FormEntry[]> {
    const data = await this.request<FormEntry[]>('/siteforge/v1/entries', {}, { per_page: String(perPage) });
    return Array.isArray(data) ? data.map((e) => ({ ...e, fields: e.fields && typeof e.fields === 'object' ? e.fields : {} })) : [];
  }
}

/** Plain-language explanations for the errors people actually hit. */
export function explain(status: number, code?: string, message?: string): string {
  if (code === 'rest_not_logged_in') {
    return 'WordPress did not receive the login. Your host may be stripping the login header: add the two .htaccess lines from the SiteForge Connector instructions, then try again.';
  }
  if (code === 'incorrect_password' || code === 'invalid_username' || code === 'invalid_application_credentials') {
    return 'WordPress rejected the username or Application Password. Create a new Application Password and enter it again.';
  }
  if (code === 'rest_no_route') return 'The SiteForge Connector plugin is not installed or not active on this site.';
  if (code === 'rest_forbidden' || code === 'rest_cannot_create' || status === 403) {
    return 'This WordPress user is not allowed to create pages. Give it the Editor role.';
  }
  return message ? `WordPress: ${message.replace(/<[^>]*>/g, '').slice(0, 200)}` : `WordPress error (${status})`;
}

/** Same WordPress site? Hosts compared without "www." (permalinks may use either form). */
export function sameSite(a: string, b: string): boolean {
  try {
    const h = (u: string) => new URL(u).host.toLowerCase().replace(/^www\./, '');
    return h(a) === h(b);
  } catch {
    return false;
  }
}
