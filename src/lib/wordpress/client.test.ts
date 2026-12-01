import { describe, it, expect, vi, afterEach } from 'vitest';

vi.mock('../security/safe-url', () => ({ safeFetch: (u: string, init?: RequestInit) => fetch(u, init), UnsafeUrlError: class UnsafeUrlError extends Error {} }));

import { WordPressClient, WordPressError, explain } from './client';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

afterEach(() => vi.unstubAllGlobals());

describe('WordPressClient', () => {
  it('uses /wp-json/ when pretty permalinks work', async () => {
    const calls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (u: string) => {
      calls.push(u);
      if (u.endsWith('/wp-json/')) return json({ namespaces: ['wp/v2'] });
      return json({ slug: 'siteforge', name: 'SiteForge', capabilities: { edit_pages: true } });
    }));
    const c = new WordPressClient({ siteUrl: 'https://wp.example/', username: 'u', appPassword: 'p' });
    const me = await c.me();
    expect(me).toEqual({ username: 'siteforge', name: 'SiteForge', canEditPages: true });
    expect(calls[1]).toBe('https://wp.example/wp-json/wp/v2/users/me?context=edit');
  });

  it('falls back to ?rest_route= on sites with plain permalinks', async () => {
    const calls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (u: string) => {
      calls.push(u);
      if (u.endsWith('/wp-json/')) return new Response('<html>404</html>', { status: 404, headers: { 'content-type': 'text/html' } });
      if (u.endsWith('?rest_route=/')) return json({ namespaces: ['wp/v2', 'siteforge/v1'] });
      return json({ ok: true, version: '1.0.0', elementor: '3.25', elementorPro: null, user: 'siteforge', canPublish: true, canUpload: true });
    }));
    const c = new WordPressClient({ siteUrl: 'https://wp.example', username: 'u', appPassword: 'p' });
    const status = await c.connectorStatus();
    expect(status?.version).toBe('1.0.0');
    expect(calls[2]).toBe('https://wp.example/?rest_route=%2Fsiteforge%2Fv1%2Fstatus');
  });

  it('reports a missing connector plugin as null, and explains login problems', async () => {
    vi.stubGlobal('fetch', vi.fn(async (u: string) => {
      if (u.endsWith('/wp-json/')) return json({ namespaces: ['wp/v2'] });
      if (u.includes('siteforge')) return json({ code: 'rest_no_route', message: 'No route' }, 404);
      return json({ code: 'rest_not_logged_in', message: 'You are not currently logged in.' }, 401);
    }));
    const c = new WordPressClient({ siteUrl: 'https://wp.example', username: 'u', appPassword: 'p' });
    expect(await c.connectorStatus()).toBeNull();
    await expect(c.me()).rejects.toThrow(/stripping the login header/);
  });

  it('sends the login and the page to the connector', async () => {
    let sent: { url: string; init?: RequestInit } | null = null;
    vi.stubGlobal('fetch', vi.fn(async (u: string, init?: RequestInit) => {
      if (u.endsWith('/wp-json/')) return json({ namespaces: ['wp/v2'] });
      sent = { url: u, init };
      return json({ id: 7, status: 'draft', link: 'https://wp.example/?page_id=7', editLink: 'x' });
    }));
    const c = new WordPressClient({ siteUrl: 'https://wp.example', username: 'u', appPassword: 'p' });
    const r = await c.publishPage({ title: 'T', status: 'draft', elementorData: [{ id: 'a', elType: 'container' }] });
    expect(r.id).toBe(7);
    expect(sent!.url).toBe('https://wp.example/wp-json/siteforge/v1/pages');
    expect((sent!.init!.headers as Record<string, string>).Authorization).toBe(`Basic ${Buffer.from('u:p').toString('base64')}`);
    expect(JSON.parse(String(sent!.init!.body)).elementorData).toHaveLength(1);
  });

  it('says clearly when there is no WordPress at the address', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('nope', { status: 404, headers: { 'content-type': 'text/html' } })));
    const c = new WordPressClient({ siteUrl: 'https://not-wp.example', username: 'u', appPassword: 'p' });
    await expect(c.me()).rejects.toBeInstanceOf(WordPressError);
  });
});

describe('explain', () => {
  it('turns common WordPress errors into actions', () => {
    expect(explain(401, 'incorrect_password')).toMatch(/Application Password/);
    expect(explain(403, 'rest_cannot_create')).toMatch(/Editor role/);
    expect(explain(404, 'rest_no_route')).toMatch(/Connector plugin/);
    expect(explain(500, undefined, '<b>Oops</b>')).toBe('WordPress: Oops');
  });
});
