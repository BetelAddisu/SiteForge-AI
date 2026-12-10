import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../prisma';
import { canCreateProject, consumeUsage, refundUsage, usageSummary } from './store';

let user: { id: string; isAdmin: boolean };

beforeAll(async () => {
  process.env.USAGE_LIMITS = JSON.stringify({ ai: 3 });
  process.env.MAX_PROJECTS_PER_USER = '1';
  const u = await prisma.user.create({ data: { supabaseId: `test-${Date.now()}`, email: `usage-${Date.now()}@test.local` } });
  user = { id: u.id, isAdmin: false };
});
afterAll(async () => {
  await prisma.user.delete({ where: { id: user.id } }); // cascades to UsageEvent and Project
  await prisma.$disconnect();
});

describe('usage limits on a real database', () => {
  it('lets exactly the limit through when many requests arrive at once', async () => {
    const results = await Promise.all(Array.from({ length: 8 }, () => consumeUsage(user, 'ai')));
    expect(results.filter((r) => r.ok)).toHaveLength(3);
    const refused = results.find((r) => !r.ok);
    expect(refused && !refused.ok && refused.message).toMatch(/^Daily limit reached: 3 AI text requests/);
    expect((await usageSummary(user.id)).ai).toBe(3);
  });
  it('a refund frees one use again', async () => {
    const ev = await prisma.usageEvent.findFirstOrThrow({ where: { userId: user.id, kind: 'ai' } });
    await refundUsage(ev.id);
    await refundUsage(ev.id); // twice is harmless
    expect((await consumeUsage(user, 'ai')).ok).toBe(true);
    expect((await consumeUsage(user, 'ai')).ok).toBe(false);
  });
  it('uses older than 24 hours no longer count', async () => {
    await prisma.usageEvent.updateMany({ where: { userId: user.id }, data: { createdAt: new Date(Date.now() - 25 * 3600_000) } });
    expect((await consumeUsage(user, 'ai')).ok).toBe(true);
  });
  it('admins are never limited and leave no trace', async () => {
    const r = await consumeUsage({ ...user, isAdmin: true }, 'copy', 999);
    expect(r).toEqual({ ok: true, eventId: null });
  });
  it('caps the number of projects', async () => {
    expect((await canCreateProject(user)).ok).toBe(true);
    await prisma.project.create({ data: { userId: user.id, businessName: 'Cap test', industry: 'test' } });
    const r = await canCreateProject(user);
    expect(r.ok).toBe(false);
    expect((await canCreateProject({ ...user, isAdmin: true })).ok).toBe(true);
  });
});
