/**
 * Photo library (server): collect popular Unsplash photos per topic into the
 * StockPhoto table (links only), and pick photos for a business.
 */
import { prisma } from '../prisma';
import { PHOTO_TOPICS, photoScore, topicsFor } from './topics';
import type { LibraryPhoto } from './replace';

const API = 'https://api.unsplash.com';

interface UnsplashPhoto {
  id: string; width: number; height: number; color?: string; likes?: number; alt_description?: string | null; description?: string | null;
  urls: { regular: string; thumb: string }; links?: { download_location?: string };
  user: { name: string; links?: { html?: string } };
}

/** One search per topic (Unsplash's free limit is 50 requests an hour). */
export async function collectTopic(topicId: string, accessKey: string, keep = 24): Promise<number> {
  const topic = PHOTO_TOPICS.find((t) => t.id === topicId);
  if (!topic) return 0;
  const params = new URLSearchParams({ query: topic.query, per_page: '30', order_by: 'relevant', content_filter: 'high' });
  const r = await fetch(`${API}/search/photos?${params}`, { headers: { Authorization: `Client-ID ${accessKey}`, 'Accept-Version': 'v1' } });
  if (r.status === 403 || r.status === 429) throw new Error('Unsplash hourly limit reached. Try again in an hour.');
  if (!r.ok) throw new Error(`Unsplash answered ${r.status}`);
  const data = (await r.json()) as { results?: UnsplashPhoto[] };
  const best = (data.results ?? [])
    .filter((p) => p.width >= 1200 && p.urls?.regular)
    .map((p) => ({ p, score: photoScore(p.likes ?? 0, p.color) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, keep);
  for (const { p, score } of best) {
    const row = {
      topic: topic.id, url: p.urls.regular, thumb: p.urls.thumb, width: p.width, height: p.height, color: p.color ?? null,
      alt: (p.alt_description || p.description || '').slice(0, 200) || null,
      photographer: p.user.name.slice(0, 120), photographerUrl: p.user.links?.html ?? null,
      downloadLocation: p.links?.download_location ?? null, likes: p.likes ?? 0, score,
    };
    await prisma.stockPhoto.upsert({ where: { providerId: p.id }, create: { providerId: p.id, ...row }, update: row });
  }
  return best.length;
}

/** Photos for a business: its topics first, then general ones; shuffled a little so sites differ. */
export async function photosForBusiness(text: string, count = 24, seed = Date.now()): Promise<(LibraryPhoto & { downloadLocation?: string | null })[]> {
  const topics = topicsFor(text);
  const rows = await prisma.stockPhoto.findMany({ where: { topic: { in: topics } }, orderBy: { score: 'desc' }, take: 200 });
  if (!rows.length) return [];
  const rank = new Map(topics.map((t, i) => [t, i]));
  let s = seed % 2147483647 || 1;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const ordered = rows
    .map((r) => ({ r, k: (rank.get(r.topic) ?? 9) * 10 - r.score + rnd() * 3 }))
    .sort((a, b) => a.k - b.k)
    .slice(0, count)
    .map(({ r }) => ({
      url: r.url, width: r.width, height: r.height, downloadLocation: r.downloadLocation,
      alt: `${r.alt ? `${r.alt[0].toUpperCase()}${r.alt.slice(1)}. ` : ''}Photo by ${r.photographer} on Unsplash`,
    }));
  return ordered;
}

/** Unsplash asks apps to report when a photo is used (counts as a download). Best effort. */
export function trackDownloads(photos: { downloadLocation?: string | null }[], accessKey = process.env.UNSPLASH_ACCESS_KEY): void {
  if (!accessKey) return;
  for (const p of photos.slice(0, 12)) {
    if (p.downloadLocation?.startsWith(API)) fetch(p.downloadLocation, { headers: { Authorization: `Client-ID ${accessKey}` } }).catch(() => {});
  }
}

export async function libraryCounts(): Promise<{ topic: string; count: number }[]> {
  const rows = await prisma.stockPhoto.groupBy({ by: ['topic'], _count: { _all: true } });
  const byTopic = new Map(rows.map((r) => [r.topic, r._count._all]));
  return PHOTO_TOPICS.map((t) => ({ topic: t.id, count: byTopic.get(t.id) ?? 0 }));
}
