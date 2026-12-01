import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { z } from 'zod';
import { cloudflareCredentials, extractJson, generateJson, listProviders, providerKey, providerOrder, resetCooldowns, isCooling } from './router';

const Schema = z.object({ items: z.array(z.object({ key: z.string(), text: z.string() })) });
const okBody = (content: string) => new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status: 200 });

beforeEach(() => resetCooldowns());
afterEach(() => vi.unstubAllGlobals());

describe('provider keys', () => {
  it("accepts Betel's Vercel names as well as the usual ones", () => {
    const env = { GroqAPI: 'g', OpenRouter: 'o', CloudflareWorkersAI: 'c', R2_ACCOUNT_ID: 'a'.repeat(32) };
    expect(providerKey('groq', env)).toBe('g');
    expect(providerKey('openrouter', env)).toBe('o');
    expect(providerKey('cloudflare', env)).toBe('c');
    expect(listProviders(env).filter((p) => p.configured).map((p) => p.id)).toEqual(['groq', 'cloudflare', 'openrouter']);
  });
  it('finds the Cloudflare account id from R2 or an "id:token" value', () => {
    const id = 'ab12'.repeat(8);
    expect(cloudflareCredentials({ CloudflareWorkersAI: 't', R2_ENDPOINT: `https://${id}.r2.cloudflarestorage.com` }).accountId).toBe(id);
    expect(cloudflareCredentials({ CloudflareWorkersAI: `${id}:tok:en` })).toEqual({ accountId: id, token: 'tok:en' });
    expect(listProviders({ CloudflareWorkersAI: 't' }).find((p) => p.id === 'cloudflare')?.missing).toMatch(/account id/);
  });
  it('puts AI_PROVIDER first when it is configured', () => {
    expect(providerOrder({ GEMINI_API_KEY: 'x', GroqAPI: 'y', AI_PROVIDER: 'groq' })).toEqual(['groq', 'gemini']);
    expect(providerOrder({ GEMINI_API_KEY: 'x', AI_PROVIDER: 'groq' })).toEqual(['gemini']);
  });
});

describe('extractJson', () => {
  it('strips code fences and surrounding prose', () => {
    expect(extractJson('```json\n{"a":1}\n```')).toBe('{"a":1}');
    expect(extractJson('Sure! Here it is: {"a":1} hope this helps')).toBe('{"a":1}');
  });
});

describe('generateJson fallback', () => {
  const env = { GroqAPI: 'g', OpenRouter: 'o' };
  it('moves to the next provider on a quota error and remembers the cool-down', async () => {
    const calls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (u: string, init: RequestInit) => {
      calls.push(u);
      if (u.includes('groq')) return new Response('{"error":"Rate limit reached: tokens per day"}', { status: 429 });
      expect(JSON.parse(String(init.body)).messages[0].content).toMatch(/JSON only/);
      return okBody('```json\n{"items":[{"key":"a","text":"Hi"}]}\n```');
    }));
    const r = await generateJson(Schema, 'p', { env });
    expect(r.success).toBe(true);
    expect(r.provider).toBe('openrouter');
    expect(r.tried.map((t) => t.id)).toEqual(['groq', 'openrouter']);
    expect(isCooling('groq')).toBe(true);
    await generateJson(Schema, 'p', { env });
    expect(calls.filter((u) => u.includes('groq'))).toHaveLength(1); // skipped the second time
  });
  it('falls through on a wrong-shaped answer and reports all-quota clearly', async () => {
    vi.stubGlobal('fetch', vi.fn(async (u: string) => (u.includes('groq') ? okBody('{"nope":1}') : new Response('quota exceeded', { status: 429 }))));
    const r = await generateJson(Schema, 'p', { env });
    expect(r.success).toBe(false);
    expect(r.tried[0].error).toMatch(/expected shape/);
    expect(r.tried[1].error).toMatch(/quota/);
  });
  it('says so when no key is configured', async () => {
    expect((await generateJson(Schema, 'p', { env: {} })).error).toBe('No AI key configured');
  });
});
