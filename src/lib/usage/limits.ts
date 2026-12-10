/**
 * Per-user limits (pure). Every costly action counts for 24 hours (a rolling window, not a calendar
 * day). Admins are not limited. Defaults can be changed without code via the USAGE_LIMITS environment
 * variable, e.g. {"ai":40,"site":10}.
 */
export const USAGE_KINDS = ['site', 'page', 'ai', 'copy', 'photo', 'font'] as const;
export type UsageKind = (typeof USAGE_KINDS)[number];

export const DEFAULT_LIMITS: Record<UsageKind, number> = {
  site: 5, // websites generated (home page + plan)
  page: 30, // extra pages built from a kit
  ai: 20, // AI text requests: captions, brand texts, rewrites, section fills, AI plans
  copy: 3, // websites copied from an address (layout or exact)
  photo: 200, // photos uploaded
  font: 20, // font files uploaded
};

/** Projects a (non-admin) user can have at once. */
export const DEFAULT_MAX_PROJECTS = 50;

export const LABEL: Record<UsageKind, string> = {
  site: 'website generations', page: 'new pages', ai: 'AI text requests', copy: 'website copies', photo: 'photo uploads', font: 'font uploads',
};

export function readLimits(raw: string | undefined = process.env.USAGE_LIMITS): Record<UsageKind, number> {
  const out = { ...DEFAULT_LIMITS };
  if (!raw) return out;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    for (const k of USAGE_KINDS) {
      const v = parsed[k];
      if (typeof v === 'number' && Number.isFinite(v) && v >= 0) out[k] = Math.floor(v);
    }
  } catch { /* bad JSON: keep the defaults */ }
  return out;
}

export const WINDOW_MS = 24 * 60 * 60 * 1000;

/** The message shown when a limit is reached. `oldest` = the oldest counted use in the window. */
export function limitMessage(kind: UsageKind, limit: number, oldest: Date | null, now = new Date()): string {
  const free = oldest ? new Date(oldest.getTime() + WINDOW_MS) : now;
  const mins = Math.max(1, Math.ceil((free.getTime() - now.getTime()) / 60000));
  const when = mins < 60 ? `${mins} minute${mins === 1 ? '' : 's'}` : `${Math.round(mins / 60)} hour${Math.round(mins / 60) === 1 ? '' : 's'}`;
  return `Daily limit reached: ${limit} ${LABEL[kind]} per 24 hours. You can do this again in about ${when}.`;
}

export interface UsageRow { kind: UsageKind; label: string; used: number; limit: number }

/** Rows for the Settings page: every kind, with what was used in the last 24 hours. */
export function usageRows(used: Record<string, number>, limits: Record<UsageKind, number>): UsageRow[] {
  return USAGE_KINDS.map((kind) => ({ kind, label: LABEL[kind], used: Math.max(0, used[kind] ?? 0), limit: limits[kind] }));
}
