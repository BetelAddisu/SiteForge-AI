/**
 * AI router: one call, several free providers, automatic fallback.
 *
 * Order: Gemini → Groq → Cloudflare Workers AI → OpenRouter (free models).
 * A provider that answers "too many requests / quota" is skipped for a while
 * on this server instance, so the next request goes straight to the next one.
 *
 * Key names: the conventional ones, plus the names Betel used in Vercel
 * (GroqAPI, OpenRouter, CloudflareWorkersAI).
 */
import { z } from 'zod';
import { GeminiProvider } from '../elementor/schemas';
import { zodToGeminiSchema } from '../elementor/zod-to-gemini';

export type ProviderId = 'gemini' | 'groq' | 'cloudflare' | 'openrouter';
type Env = Record<string, string | undefined>;

export interface ProviderInfo {
  id: ProviderId;
  label: string;
  configured: boolean;
  model: string;
  /** Why it can't be used, when configured is false. */
  missing?: string;
}

const first = (env: Env, ...names: string[]) => names.map((n) => env[n]?.trim()).find((v) => v) || undefined;

/** Cloudflare account id: explicit, R2's (same account), or the R2 endpoint host. */
export function cloudflareAccountId(env: Env): string | undefined {
  const explicit = first(env, 'CLOUDFLARE_ACCOUNT_ID', 'R2_ACCOUNT_ID');
  if (explicit) return explicit;
  const m = (env.R2_ENDPOINT || '').match(/^https?:\/\/([a-f0-9]{32})\./i);
  return m?.[1];
}

export function cloudflareCredentials(env: Env): { accountId?: string; token?: string } {
  const raw = first(env, 'CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_AI_TOKEN', 'CloudflareWorkersAI');
  // Also accept "accountId:token" in one value.
  if (raw && /^[a-f0-9]{32}:/i.test(raw)) {
    const [accountId, ...rest] = raw.split(':');
    return { accountId, token: rest.join(':') };
  }
  return { accountId: cloudflareAccountId(env), token: raw };
}

export function providerKey(id: ProviderId, env: Env = process.env): string | undefined {
  switch (id) {
    case 'gemini': return first(env, 'GEMINI_API_KEY', 'GOOGLE_API_KEY');
    case 'groq': return first(env, 'GROQ_API_KEY', 'GroqAPI');
    case 'openrouter': return first(env, 'OPENROUTER_API_KEY', 'OpenRouter');
    case 'cloudflare': return cloudflareCredentials(env).token;
  }
}

const DEFAULT_MODELS: Record<ProviderId, string> = {
  gemini: 'gemini-2.5-flash-lite',
  groq: 'llama-3.3-70b-versatile',
  cloudflare: '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
  openrouter: 'meta-llama/llama-3.3-70b-instruct:free',
};

const LABELS: Record<ProviderId, string> = { gemini: 'Google Gemini', groq: 'Groq', cloudflare: 'Cloudflare Workers AI', openrouter: 'OpenRouter (free models)' };
export const PROVIDER_ORDER: ProviderId[] = ['gemini', 'groq', 'cloudflare', 'openrouter'];

export function modelFor(id: ProviderId, env: Env = process.env): string {
  const override = env[`${id.toUpperCase()}_MODEL`]?.trim();
  return override || DEFAULT_MODELS[id];
}

export function listProviders(env: Env = process.env): ProviderInfo[] {
  return PROVIDER_ORDER.map((id) => {
    const key = providerKey(id, env);
    let missing = key ? undefined : 'no key';
    if (id === 'cloudflare' && key && !cloudflareCredentials(env).accountId) missing = 'no Cloudflare account id';
    return { id, label: LABELS[id], configured: !missing, model: modelFor(id, env), ...(missing ? { missing } : {}) };
  });
}

/** Order to try: AI_PROVIDER (if set and configured) first, then the default order. */
export function providerOrder(env: Env = process.env): ProviderId[] {
  const configured = listProviders(env).filter((p) => p.configured).map((p) => p.id);
  const preferred = env.AI_PROVIDER as ProviderId | undefined;
  if (preferred && configured.includes(preferred)) return [preferred, ...configured.filter((p) => p !== preferred)];
  return configured;
}

// ---------------------------------------------------------------------------
// Cool-down after quota errors (per server instance)
// ---------------------------------------------------------------------------
const coolUntil = new Map<ProviderId, number>();
export const isQuotaError = (msg: string) => /\b429\b|quota|rate.?limit|RESOURCE_EXHAUSTED|too many requests|daily limit|neurons/i.test(msg);

function coolDown(id: ProviderId, msg: string, now = Date.now()) {
  // "per day" limits: wait until the next UTC midnight; otherwise a short pause.
  const daily = /per.?day|daily|RESOURCE_EXHAUSTED|neurons/i.test(msg);
  const until = daily ? Date.UTC(new Date(now).getUTCFullYear(), new Date(now).getUTCMonth(), new Date(now).getUTCDate() + 1) : now + 2 * 60_000;
  coolUntil.set(id, until);
}
export function isCooling(id: ProviderId, now = Date.now()) { return (coolUntil.get(id) ?? 0) > now; }
export function resetCooldowns() { coolUntil.clear(); }

// ---------------------------------------------------------------------------
// Calls
// ---------------------------------------------------------------------------
export interface CompleteRequest {
  prompt: string;
  system?: string;
  /** Gemini-style response schema (Gemini uses it natively; others get it as text). */
  schema?: Record<string, unknown>;
  timeoutMs?: number;
}

/** Strip ``` fences and any text around the first JSON object/array. */
export function extractJson(text: string): string {
  const t = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
  if (t.startsWith('{') || t.startsWith('[')) return t;
  const a = t.indexOf('{');
  const b = t.lastIndexOf('}');
  return a >= 0 && b > a ? t.slice(a, b + 1) : t;
}

async function openAiCompatible(url: string, token: string, model: string, req: CompleteRequest, extra: { jsonMode: boolean; headers?: Record<string, string> }): Promise<string> {
  const system = [req.system, req.schema && `Answer with JSON only (no prose, no code fences), matching this schema:\n${JSON.stringify(req.schema)}`].filter(Boolean).join('\n\n');
  const body: Record<string, unknown> = {
    model,
    messages: [...(system ? [{ role: 'system', content: system }] : []), { role: 'user', content: req.prompt }],
    temperature: 0.6,
    max_tokens: 8000,
  };
  if (extra.jsonMode && req.schema) body.response_format = { type: 'json_object' };
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, ...extra.headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(req.timeoutMs ?? 55_000),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${res.status} ${text.slice(0, 300)}`);
  const data = JSON.parse(text) as { choices?: { message?: { content?: string } }[]; result?: { response?: string } };
  const content = data.choices?.[0]?.message?.content ?? data.result?.response;
  if (!content) throw new Error('empty answer');
  return content;
}

export async function callProvider(id: ProviderId, req: CompleteRequest, env: Env = process.env): Promise<string> {
  const key = providerKey(id, env);
  if (!key) throw new Error(`${id}: no key`);
  const model = modelFor(id, env);
  switch (id) {
    case 'gemini': {
      const r = await new GeminiProvider({ apiKey: key }).generateContent({
        model,
        contents: req.prompt,
        config: { responseMimeType: req.schema ? 'application/json' : undefined, responseSchema: req.schema, systemInstruction: req.system ? { text: req.system } : undefined },
      });
      if (!r.text) throw new Error('empty answer');
      return r.text;
    }
    case 'groq':
      return openAiCompatible('https://api.groq.com/openai/v1/chat/completions', key, model, req, { jsonMode: true });
    case 'cloudflare': {
      const { accountId } = cloudflareCredentials(env);
      if (!accountId) throw new Error('cloudflare: no account id');
      return openAiCompatible(`https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/v1/chat/completions`, key, model, req, { jsonMode: false });
    }
    case 'openrouter':
      return openAiCompatible('https://openrouter.ai/api/v1/chat/completions', key, model, req, { jsonMode: false, headers: { 'X-Title': 'SiteForge AI' } });
  }
}

export interface JsonResult<T> {
  success: boolean;
  data?: T;
  error?: string;
  provider?: ProviderId;
  /** Every provider tried, with the error if it failed. */
  tried: { id: ProviderId; error?: string }[];
}

/**
 * Ask for JSON matching `schema`. Tries each configured provider in order
 * (skipping ones cooling down after a quota error) until one returns valid JSON.
 */
export async function generateJson<T>(schema: z.ZodType<T>, prompt: string, opts: { system?: string; only?: ProviderId[]; env?: Env; timeoutMs?: number } = {}): Promise<JsonResult<T>> {
  const env = opts.env ?? process.env;
  const order = providerOrder(env).filter((p) => !opts.only || opts.only.includes(p));
  const tried: JsonResult<T>['tried'] = [];
  if (!order.length) return { success: false, error: 'No AI key configured', tried };
  const geminiSchema = zodToGeminiSchema(schema as unknown as z.ZodTypeAny);
  for (const id of order) {
    if (isCooling(id)) { tried.push({ id, error: 'skipped (daily limit reached earlier)' }); continue; }
    try {
      const text = await callProvider(id, { prompt, system: opts.system, schema: geminiSchema, timeoutMs: opts.timeoutMs }, env);
      const parsed = schema.safeParse(JSON.parse(extractJson(text)));
      if (!parsed.success) throw new Error(`answer did not match the expected shape: ${parsed.error.errors[0]?.message ?? ''}`);
      tried.push({ id });
      return { success: true, data: parsed.data, provider: id, tried };
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (isQuotaError(msg)) coolDown(id, msg);
      tried.push({ id, error: msg.slice(0, 300) });
    }
  }
  const allQuota = tried.length > 0 && tried.every((t) => t.error && (isQuotaError(t.error) || t.error.startsWith('skipped')));
  return { success: false, error: allQuota ? 'All AI providers have reached their free daily limit.' : tried[tried.length - 1]?.error ?? 'AI returned nothing', tried };
}
