/**
 * Route helper: count one use of a costly action, run it, and give the use back if it failed on
 * our side. Call it after the request has been checked (auth, ownership, input), so a bad request
 * never costs anything.
 *
 *   return withUsage(auth, 'ai', async () => { ...; return NextResponse.json(...) });
 *
 * Refused → 429 { error, code: 'limit' }. A response of 500 or more (AI down, website unreachable,
 * a bug) or a thrown error refunds the use. `run` can also call `giveBack()` when it succeeded
 * without doing the costly part (e.g. the AI was asked but didn't answer, and plain text was used).
 */
import { NextResponse } from 'next/server';
import { consumeUsage, refundUsage } from './store';
import type { UsageKind } from './limits';

export interface UsageUser { appUser: { id: string }; isAdmin: boolean }

export async function withUsage(
  auth: UsageUser,
  kind: UsageKind,
  run: (ctx: { giveBack: () => void }) => Promise<Response>,
  amount = 1,
): Promise<Response> {
  const use = await consumeUsage({ id: auth.appUser.id, isAdmin: auth.isAdmin }, kind, amount);
  if (!use.ok) return NextResponse.json({ error: use.message, code: 'limit' }, { status: 429 });
  let back = false;
  try {
    const res = await run({ giveBack: () => { back = true; } });
    if (back || res.status >= 500) await refundUsage(use.eventId);
    return res;
  } catch (err) {
    await refundUsage(use.eventId);
    throw err;
  }
}
