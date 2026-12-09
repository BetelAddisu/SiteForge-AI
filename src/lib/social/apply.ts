/**
 * Using an import on the site: which photos go first, the photos into the page tree, and the
 * profile into empty business details. Pure, unit-tested; the API route does the saving.
 */
import type { EditorNode } from '../editor/tree';
import { isDemoImageUrl, replacePhotos, type LibraryPhoto } from '../photos/replace';
import { mediaRef, parseMediaRef } from './media-ref';
import type { ImportedProfile, PhotoStats } from './types';

export interface StoredPhoto {
  id: string;
  width: number;
  height: number;
  caption?: string | null;
  stats: PhotoStats;
}

/**
 * Higher is better for a website: big enough to fill a hero (1080 px+), not too dark or washed
 * out, with some contrast. Ties keep the original (newest-first) order.
 */
export function photoQuality(p: Pick<StoredPhoto, 'width' | 'height' | 'stats'>): number {
  const size = Math.min(1, Math.min(p.width, p.height) / 1080);
  const light = 1 - Math.min(1, Math.abs(p.stats.lightness - 58) / 45);
  const punch = Math.min(1, p.stats.contrast / 22);
  return Math.round((size * 0.45 + light * 0.35 + punch * 0.2) * 1000) / 1000;
}

/** A short alt text from a caption: first sentence, without hashtags/mentions, ≤ 120 chars. */
export function altFromCaption(caption: string | null | undefined, fallback: string): string {
  const clean = (caption ?? '')
    .replace(/[#@][\p{L}\p{N}_.]+/gu, '')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const first = clean.split(/(?<=[.!?።])\s/u)[0]?.trim() ?? '';
  const out = first.length > 120 ? `${first.slice(0, 117).trimEnd()}…` : first;
  return out || fallback;
}

/** Library-style photo list for replacePhotos: best first, referenced as siteforge-media:<id>. */
export function asLibraryPhotos(photos: StoredPhoto[], businessName: string): LibraryPhoto[] {
  return photos
    .map((p, i) => ({ p, i, q: photoQuality(p) }))
    .sort((a, b) => b.q - a.q || a.i - b.i)
    .map(({ p }) => ({ url: mediaRef(p.id), alt: altFromCaption(p.caption, businessName), width: p.width, height: p.height }));
}

/** Stock photos and photos from an earlier import may always be swapped for the client's own. */
const isStockOrImported = (url: string) => Boolean(parseMediaRef(url)) || /^https:\/\/images\.unsplash\.com\//i.test(url);
const isPlaceholder = (url: string) => url.startsWith('data:image/svg+xml') || /placeholder/i.test(url);

/** Host of a web link, lower case; null for anything else. */
export function imageHost(url: string): string | null {
  const m = /^https?:\/\/([^/?#:]+)/i.exec(url);
  return m ? m[1].toLowerCase() : null;
}

/**
 * Hosts of the web pictures in these trees that are neither stock nor imported photos: the ones
 * that are either the template's demo pictures or pictures the user added or copied (the server
 * checks which against the template library).
 */
export function otherImageHosts(nodes: unknown): string[] {
  const hosts = new Set<string>();
  const walk = (v: unknown) => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object') {
      for (const [k, x] of Object.entries(v)) {
        if (k === 'url' && isDemoImageUrl(x) && !isStockOrImported(x) && !isPlaceholder(x)) { const h = imageHost(x); if (h) hosts.add(h); }
        else walk(x);
      }
    }
  };
  walk(nodes);
  return [...hosts];
}

export interface PlaceOptions {
  /** Also replace pictures the user added or copied (default: only template demo pictures, stock and placeholders). */
  replaceOwn?: boolean;
  /** Hosts known to serve template demo pictures (from the template library). */
  demoHosts?: Set<string>;
}

/**
 * Put the client's photos into the site's sections (header/footer, logos and icons stay; see
 * photos/replace.ts). Template demo pictures, stock photos, placeholders and photos from an earlier
 * import are replaced; other pictures (added or copied by the user) only with `replaceOwn`.
 */
export function placeSocialPhotos(sections: { node: EditorNode; role?: string }[], photos: StoredPhoto[], businessName: string, opts: PlaceOptions = {}) {
  const canReplace = (url: string) => {
    if (isStockOrImported(url) || isPlaceholder(url)) return true;
    if (!isDemoImageUrl(url)) return false;
    if (opts.replaceOwn) return true;
    const host = imageHost(url);
    return Boolean(host && opts.demoHosts?.has(host));
  };
  return replacePhotos(sections, asLibraryPhotos(photos, businessName), { canReplace });
}

// ---------------------------------------------------------------------------
// Profile → business details
// ---------------------------------------------------------------------------

export type SuggestionField = 'description' | 'email' | 'phone' | 'website' | 'instagram';

export interface TextSuggestion {
  field: SuggestionField;
  label: string;
  value: string;
  /** What is saved now ('' when empty). Suggestions for filled fields are shown but not ticked. */
  current: string;
}

export interface CurrentDetails {
  description?: string | null;
  email?: string;
  phone?: string;
  website?: string;
  instagram?: string;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const LABELS: Record<SuggestionField, string> = {
  description: 'About the business (from the bio)',
  email: 'Email',
  phone: 'Phone',
  website: 'Website',
  instagram: 'Instagram link',
};

function cleanWebsite(v: string | undefined): string | undefined {
  if (!v) return undefined;
  const s = v.trim();
  const url = /^https?:\/\//i.test(s) ? s : `https://${s}`;
  try {
    const u = new URL(url);
    return u.hostname.includes('.') ? u.toString().replace(/\/$/, '') : undefined;
  } catch {
    return undefined;
  }
}

/** Suggestions from an imported profile, compared with what the project already has. */
export function profileSuggestions(profile: ImportedProfile, current: CurrentDetails, platform: string): TextSuggestion[] {
  const out: TextSuggestion[] = [];
  const add = (field: SuggestionField, value: string | undefined) => {
    const v = value?.trim();
    const now = (current[field] ?? '').trim();
    if (v && v !== now) out.push({ field, label: LABELS[field], value: v, current: now });
  };
  add('description', profile.bio?.replace(/\s+\n/g, '\n').slice(0, 600));
  add('email', profile.email && EMAIL.test(profile.email.trim()) ? profile.email.trim() : undefined);
  add('phone', profile.phone && /\d{6,}/.test(profile.phone.replace(/\D/g, '')) ? profile.phone.trim() : undefined);
  add('website', cleanWebsite(profile.website));
  if (platform === 'instagram' && profile.username && /^[\w.]{1,30}$/.test(profile.username)) add('instagram', `https://www.instagram.com/${profile.username}/`);
  return out;
}

/**
 * Merge accepted suggestions into businessInfo (contact, website, socialLinks) and the project
 * description. Only the given fields change.
 */
export function mergeDetails(info: Record<string, unknown>, accepted: { field: SuggestionField; value: string }[]): { businessInfo: Record<string, unknown>; description?: string } {
  const next: Record<string, unknown> = { ...info };
  let description: string | undefined;
  for (const { field, value } of accepted) {
    const v = value.trim().slice(0, field === 'description' ? 600 : 300);
    if (!v) continue;
    if (field === 'description') description = v;
    else if (field === 'email' || field === 'phone') next.contact = { ...((next.contact as object | null) ?? {}), [field]: v };
    else if (field === 'website') next.website = v;
    else if (field === 'instagram') next.socialLinks = { ...((next.socialLinks as object | null) ?? {}), instagram: v };
  }
  return { businessInfo: next, ...(description ? { description } : {}) };
}
