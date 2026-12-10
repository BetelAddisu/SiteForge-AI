/**
 * Checks the server's environment variables once at start-up (src/instrumentation.ts) and logs
 * what is missing or wrong, so a bad deploy says so in the logs instead of failing later with an
 * unclear error. Names only, never values. The full list with explanations is in .env.example.
 */
import { z } from 'zod';

type Env = Record<string, string | undefined>;

const url = z.string().url();
/** Needed for the app to work at all. */
const REQUIRED = {
  NEXT_PUBLIC_SUPABASE_URL: url,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(20),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(20),
  DATABASE_URL: z.string().regex(/^postgres(ql)?:\/\//, 'must start with postgresql://'),
  ENCRYPTION_KEY: z.string().min(16, 'must be at least 16 characters'),
  R2_ENDPOINT: url,
  R2_ACCESS_KEY_ID: z.string().min(1),
  R2_SECRET_ACCESS_KEY: z.string().min(1),
  R2_BUCKET_NAME: z.string().min(1),
} as const;

/** Features that are off (with a clear message) when these are missing. */
const OPTIONAL: Record<string, string> = {
  DIRECT_URL: 'database migrations (prisma migrate) need it',
  ADMIN_EMAILS: 'nobody can open the Admin page or send invitations',
  UNSPLASH_ACCESS_KEY: 'stock photo search is off',
  NEXT_PUBLIC_APP_URL: 'links in emails and share links fall back to the request address',
};

const AI_KEYS = ['GEMINI_API_KEY', 'GROQ_API_KEY', 'GroqAPI', 'OPENROUTER_API_KEY', 'OpenRouter', 'CLOUDFLARE_API_TOKEN', 'CloudflareWorkersAI'];

export interface EnvReport { missing: string[]; invalid: string[]; warnings: string[] }

export function checkEnv(env: Env = process.env): EnvReport {
  const report: EnvReport = { missing: [], invalid: [], warnings: [] };
  for (const [name, schema] of Object.entries(REQUIRED)) {
    const v = env[name]?.trim();
    if (!v) { report.missing.push(name); continue; }
    const r = schema.safeParse(v);
    if (!r.success) report.invalid.push(`${name}: ${r.error.issues[0]?.message ?? 'invalid'}`);
  }
  for (const [name, effect] of Object.entries(OPTIONAL)) if (!env[name]?.trim()) report.warnings.push(`${name} is not set: ${effect}.`);
  if (!AI_KEYS.some((k) => env[k]?.trim())) report.warnings.push('No AI key is set: texts are filled without AI.');
  if (env.USAGE_LIMITS?.trim()) {
    try { JSON.parse(env.USAGE_LIMITS); } catch { report.invalid.push('USAGE_LIMITS: must be JSON, e.g. {"ai":40}'); }
  }
  return report;
}

/** One log line per problem; returns true when the app can run. */
export function logEnvReport(report: EnvReport = checkEnv(), log: Pick<Console, 'error' | 'warn'> = console): boolean {
  if (report.missing.length) log.error(`[env] Missing required settings: ${report.missing.join(', ')} (see .env.example).`);
  for (const i of report.invalid) log.error(`[env] ${i}`);
  for (const w of report.warnings) log.warn(`[env] ${w}`);
  return !report.missing.length && !report.invalid.length;
}
