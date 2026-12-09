/**
 * Admin: the photo library (curated Unsplash photos, links only).
 *  GET  → photos per topic
 *  POST { topics?: string[] } → collect the next topics (empty ones first), max 10 per call
 */
import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/auth/server';
import { collectTopic, libraryCounts } from '@/lib/photos/library';

export const maxDuration = 60;

export async function GET() {
  const admin = await requireAdmin();
  if (admin instanceof NextResponse) return admin;
  return NextResponse.json({ topics: await libraryCounts() });
}

export async function POST(request: Request) {
  const admin = await requireAdmin();
  if (admin instanceof NextResponse) return admin;
  const key = process.env.UNSPLASH_ACCESS_KEY;
  if (!key) return NextResponse.json({ error: 'UNSPLASH_ACCESS_KEY is not set.' }, { status: 503 });
  const body = await request.json().catch(() => ({}));
  const counts = await libraryCounts();
  const wanted: string[] = Array.isArray(body?.topics) && body.topics.length
    ? body.topics.filter((t: unknown) => typeof t === 'string')
    : counts.filter((c) => c.count === 0).map((c) => c.topic);
  const done: { topic: string; added: number }[] = [];
  let error: string | undefined;
  for (const topic of wanted.slice(0, 10)) {
    try { done.push({ topic, added: await collectTopic(topic, key) }); }
    catch (e) { error = e instanceof Error ? e.message : String(e); break; }
  }
  return NextResponse.json({ done, error, topics: await libraryCounts() });
}
