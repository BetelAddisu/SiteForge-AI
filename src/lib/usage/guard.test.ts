import { beforeEach, describe, expect, it, vi } from 'vitest';

const consumeUsage = vi.fn();
const refundUsage = vi.fn();
vi.mock('./store', () => ({ consumeUsage: (...a: unknown[]) => consumeUsage(...a), refundUsage: (...a: unknown[]) => refundUsage(...a) }));
const { withUsage } = await import('./guard');

const auth = { appUser: { id: 'u1' }, isAdmin: false };
const json = (status: number) => new Response('{}', { status });

beforeEach(() => {
  consumeUsage.mockReset().mockResolvedValue({ ok: true, eventId: 'e1' });
  refundUsage.mockReset().mockResolvedValue(undefined);
});

describe('withUsage', () => {
  it('counts one use and keeps it when the action succeeds', async () => {
    const res = await withUsage(auth, 'ai', async () => json(200));
    expect(res.status).toBe(200);
    expect(consumeUsage).toHaveBeenCalledWith({ id: 'u1', isAdmin: false }, 'ai', 1);
    expect(refundUsage).not.toHaveBeenCalled();
  });
  it('refuses with 429 and a clear message without running the action', async () => {
    consumeUsage.mockResolvedValue({ ok: false, message: 'Daily limit reached' });
    const run = vi.fn();
    const res = await withUsage(auth, 'copy', run);
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({ error: 'Daily limit reached', code: 'limit' });
    expect(run).not.toHaveBeenCalled();
  });
  it('gives the use back on a 5xx answer', async () => {
    await withUsage(auth, 'ai', async () => json(502));
    expect(refundUsage).toHaveBeenCalledWith('e1');
  });
  it('keeps the use on a 4xx answer (the user asked for something that cannot be done)', async () => {
    await withUsage(auth, 'ai', async () => json(422));
    expect(refundUsage).not.toHaveBeenCalled();
  });
  it('gives the use back when the action says so', async () => {
    await withUsage(auth, 'photo', async ({ giveBack }) => { giveBack(); return json(200); });
    expect(refundUsage).toHaveBeenCalledWith('e1');
  });
  it('gives the use back and rethrows when the action throws', async () => {
    await expect(withUsage(auth, 'site', async () => { throw new Error('boom'); })).rejects.toThrow('boom');
    expect(refundUsage).toHaveBeenCalledWith('e1');
  });
  it('passes the amount through', async () => {
    await withUsage(auth, 'photo', async () => json(201), 3);
    expect(consumeUsage).toHaveBeenCalledWith({ id: 'u1', isAdmin: false }, 'photo', 3);
  });
});
