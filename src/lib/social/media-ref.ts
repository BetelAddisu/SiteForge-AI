/**
 * Imported photos are referenced in pages as "siteforge-media:<id>", not by a link: links to
 * social platforms expire, and how a photo is delivered differs (embedded in the preview, sent as
 * data to WordPress). One function swaps the references for real addresses at render/publish
 * time, so the editor and generator never deal with delivery. Pure, unit-tested.
 */

export const MEDIA_SCHEME = 'siteforge-media:';
const ID = /^[a-z0-9]{8,40}$/i;

export const mediaRef = (id: string) => `${MEDIA_SCHEME}${id}`;

export function parseMediaRef(url: unknown): string | null {
  if (typeof url !== 'string' || !url.startsWith(MEDIA_SCHEME)) return null;
  const id = url.slice(MEDIA_SCHEME.length);
  return ID.test(id) ? id : null;
}

/** A light grey 4:3 picture used while a photo loads or when it is missing. */
export const MISSING_PHOTO = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 3"><rect width="4" height="3" fill="#e5e7eb"/></svg>');

/** Every media id used anywhere in a value (elements, a page, a whole site). */
/** How many times each photo is referenced, in order of first appearance. */
export function countMediaRefs(value: unknown, out: Map<string, number> = new Map()): Map<string, number> {
  if (Array.isArray(value)) value.forEach((v) => countMediaRefs(v, out));
  else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      if (k === 'url') { const id = parseMediaRef(v); if (id) out.set(id, (out.get(id) ?? 0) + 1); }
      else countMediaRefs(v, out);
    }
  }
  return out;
}

export function collectMediaRefs(value: unknown, out: Set<string> = new Set()): Set<string> {
  if (Array.isArray(value)) value.forEach((v) => collectMediaRefs(v, out));
  else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      if (k === 'url') { const id = parseMediaRef(v); if (id) out.add(id); }
      else collectMediaRefs(v, out);
    }
  }
  return out;
}

/**
 * Copy of `value` with every { url: "siteforge-media:<id>" } replaced by resolve(id). When resolve
 * has nothing, `missing` is used (default: grey placeholder; null = leave the reference for a
 * later pass). Untouched branches are returned as-is (no copy). The image's WordPress attachment
 * id is cleared, since it can't belong to this photo.
 */
export function resolveMediaRefs<T>(value: T, resolve: (id: string) => string | null | undefined, missing: string | null = MISSING_PHOTO): T {
  const walk = (v: unknown): unknown => {
    if (Array.isArray(v)) {
      let changed = false;
      const next = v.map((x) => { const y = walk(x); if (y !== x) changed = true; return y; });
      return changed ? next : v;
    }
    if (!v || typeof v !== 'object') return v;
    const o = v as Record<string, unknown>;
    const id = parseMediaRef(o.url);
    const url = id ? resolve(id) || missing : null;
    let out: Record<string, unknown> | null = url ? { ...o, url, id: '' } : null;
    for (const [k, x] of Object.entries(o)) {
      if (k === 'url') continue;
      const y = walk(x);
      if (y !== x) { out ??= { ...o }; out[k] = y; }
    }
    return out ?? v;
  };
  return walk(value) as T;
}
