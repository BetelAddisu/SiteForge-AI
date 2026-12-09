/** What GET /api/projects/:id/social returns (JSON: dates are strings). */
import type { TextSuggestion } from '@/lib/social/apply';
import type { Aesthetic, BrandColors, Swatch } from '@/lib/social/types';

export interface SocialSourceView { id: string; platform: string; method: string; handle: string | null; createdAt: string; photoCount: number }
export interface SocialPhotoView { id: string; sourceId: string; width: number; height: number; caption: string | null; takenAt: string | null; selected: boolean; colors: Swatch[] }

export interface SocialOverview {
  sources: SocialSourceView[];
  photos: SocialPhotoView[];
  look: Aesthetic | null;
  brand: BrandColors | null;
  suggestions: TextSuggestion[];
  siteReady: boolean;
}

export const thumbUrl = (projectId: string, id: string) => `/api/projects/${encodeURIComponent(projectId)}/social/media/${encodeURIComponent(id)}?size=thumb`;

export async function api<T = Record<string, unknown>>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, init);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((j as { error?: string }).error || `Error ${r.status}`);
  return j as T;
}

export const json = (method: string, body: unknown): RequestInit => ({ method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
