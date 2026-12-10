/** Counting uses against the limits (server only). */
import { Prisma } from '@prisma/client';
import { prisma } from '../prisma';
import { DEFAULT_MAX_PROJECTS, WINDOW_MS, limitMessage, readLimits, type UsageKind } from './limits';

export type UsageResult = { ok: true; eventId: string | null } | { ok: false; message: string };

/**
 * Count `amount` uses of `kind` for this user, or refuse when that would pass the limit.
 * A transaction-scoped advisory lock per user+kind makes "count, then insert" atomic, so two
 * requests at once can't both slip under the limit.
 */
export async function consumeUsage(user: { id: string; isAdmin: boolean }, kind: UsageKind, amount = 1): Promise<UsageResult> {
  if (user.isAdmin) return { ok: true, eventId: null };
  const limit = readLimits()[kind];
  const since = new Date(Date.now() - WINDOW_MS);
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`${user.id}:${kind}`}))`;
    const used = await tx.usageEvent.aggregate({ where: { userId: user.id, kind, createdAt: { gte: since } }, _sum: { amount: true }, _min: { createdAt: true } });
    if ((used._sum.amount ?? 0) + amount > limit) return { ok: false, message: limitMessage(kind, limit, used._min.createdAt) } as const;
    const ev = await tx.usageEvent.create({ data: { userId: user.id, kind, amount }, select: { id: true } });
    return { ok: true, eventId: ev.id } as const;
  });
}

/** Give a use back when the action failed on our side (5xx), so a bug doesn't eat the user's day. */
export async function refundUsage(eventId: string | null): Promise<void> {
  if (!eventId) return;
  await prisma.usageEvent.delete({ where: { id: eventId } }).catch((e: unknown) => {
    if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2025')) console.error('[usage] refund failed', e);
  });
}

/** Uses per kind in the last 24 hours (for the Settings page). */
export async function usageSummary(userId: string): Promise<Record<string, number>> {
  const rows = await prisma.usageEvent.groupBy({ by: ['kind'], where: { userId, createdAt: { gte: new Date(Date.now() - WINDOW_MS) } }, _sum: { amount: true } });
  return Object.fromEntries(rows.map((r) => [r.kind, r._sum.amount ?? 0]));
}

export async function canCreateProject(user: { id: string; isAdmin: boolean }): Promise<{ ok: true } | { ok: false; message: string }> {
  if (user.isAdmin) return { ok: true };
  const max = Number(process.env.MAX_PROJECTS_PER_USER) || DEFAULT_MAX_PROJECTS;
  const count = await prisma.project.count({ where: { userId: user.id } });
  return count < max ? { ok: true } : { ok: false, message: `You can have up to ${max} projects. Delete one you don't need to make room.` };
}
