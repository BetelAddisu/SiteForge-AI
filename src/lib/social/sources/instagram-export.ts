/**
 * Instagram "Download your information" export (ZIP, JSON or HTML format), read in the browser.
 *
 * Why in the browser: the export also holds private messages, contacts and searches. We list only
 * photos from posts, profile, stories and reels, and only the photos the user ticks are uploaded.
 * Anything under messages/inbox is never even listed.
 *
 * Meta doesn't document the layout and it changes, so the reader is tolerant: photos are found by
 * file type under a "media/" folder at any depth, and captions/dates/profile fields by their
 * JSON shape (objects with "media":[{uri,…}] or "string_map_data"), not by fixed file names.
 * The pure parts are exported for tests; openInstagramExport is the zip.js glue.
 *
 * Exports can be several GB (and Instagram splits big ones into parts), so the ZIP is never read
 * whole: zip.js reads only the central directory from the end of the file, then each ticked
 * photo's bytes on demand. Sizes are checked from the directory before anything is unpacked.
 */
import type { Entry, FileEntry } from '@zip.js/zip.js';
import type { ImportedMediaMeta, ImportedProfile } from '../types';

export type ExportFolder = 'posts' | 'profile' | 'stories' | 'reels' | 'other';

export interface ExportPhotoEntry {
  path: string;
  /** Path from "media/" on: how the export's JSON refers to the file. */
  key: string;
  folder: ExportFolder;
  meta: ImportedMediaMeta;
}

export interface ExportPlan {
  photos: ExportPhotoEntry[];
  jsonPaths: string[];
  /** Photos skipped because they belong to private messages. */
  skippedPrivate: number;
}

export const EXPORT_LIMITS = {
  /** Entries looked at in the ZIP (an export has a few thousand). */
  maxEntries: 50_000,
  /** Photos listed for review. */
  maxPhotos: 600,
  /** JSON files read for captions/profile, and their size. */
  maxJsonFiles: 60,
  maxJsonBytes: 8_000_000,
  /** A single photo inside the ZIP. */
  maxPhotoBytes: 30_000_000,
} as const;

const IMAGE = /\.(jpe?g|png|webp)$/i;
const PRIVATE = /(^|\/)(messages|inbox|message_requests|archived_threads|direct)(\/|$)/i;
/** JSON worth reading: posts/content/profile files (names vary by export version). */
const USEFUL_JSON = /(posts?|content|profile|personal_information|stories|reels)[^/]*\.json$/i;
/** Files that describe the account owner: the only place profile fields are taken from. */
const PROFILE_FILE = /(^|\/)(personal_information|profile_information)[^/]*\.json$/i;
export const isProfileFile = (path: string) => PROFILE_FILE.test(path.replace(/\\/g, '/'));

export function folderOf(key: string): ExportFolder {
  const m = /^media\/([^/]+)\//i.exec(key);
  const f = (m?.[1] ?? '').toLowerCase();
  if (f === 'posts' || f === 'post') return 'posts';
  if (f === 'profile' || f === 'profile_photos') return 'profile';
  if (f === 'stories' || f === 'story') return 'stories';
  if (f === 'reels' || f === 'reel') return 'reels';
  return 'other';
}

/** "any/prefix/media/posts/2023/x.jpg" → "media/posts/2023/x.jpg"; null when not under media/. */
export function mediaKey(path: string): string | null {
  const clean = path.replace(/\\/g, '/');
  const i = clean.search(/(^|\/)media\//i);
  if (i < 0) return null;
  return clean.slice(clean[i] === '/' ? i + 1 : i);
}

/** Which files of the export to look at. */
export function planExport(paths: string[]): ExportPlan {
  const photos: ExportPhotoEntry[] = [];
  const jsonPaths: string[] = [];
  // Photos outside a "media/" folder: used only when the ZIP is not an Instagram export at all,
  // e.g. a plain ZIP of photos from a bulk downloader or a phone (Betel, 10 Dec).
  const loose: ExportPhotoEntry[] = [];
  let skippedPrivate = 0;
  for (const raw of paths.slice(0, EXPORT_LIMITS.maxEntries)) {
    const path = raw.replace(/\\/g, '/');
    if (path.endsWith('/') || /(^|\/)(__MACOSX|\.)/.test(path)) continue;
    if (PRIVATE.test(path)) { if (IMAGE.test(path)) skippedPrivate++; continue; }
    if (IMAGE.test(path)) {
      const key = mediaKey(path);
      if (key && photos.length < EXPORT_LIMITS.maxPhotos) photos.push({ path, key, folder: folderOf(key), meta: {} });
      else if (!key && loose.length < EXPORT_LIMITS.maxPhotos) loose.push({ path, key: path, folder: 'posts', meta: {} });
    } else if (USEFUL_JSON.test(path) && jsonPaths.length < EXPORT_LIMITS.maxJsonFiles) {
      jsonPaths.push(path);
    }
  }
  return { photos: photos.length ? photos : loose, jsonPaths, skippedPrivate };
}

/**
 * Meta's exports write UTF-8 text as one "\u00XX" escape per byte, so "café" arrives as "cafÃ©"
 * and Amharic is unreadable. Re-read such strings as UTF-8; leave real text alone.
 */
export function fixMojibake(s: string): string {
  if (!/[\u0080-ÿ]/.test(s) || /[^\u0000-ÿ]/.test(s)) return s;
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(s, (c) => c.charCodeAt(0)));
  } catch {
    return s;
  }
}

const text = (v: unknown, max: number) => (typeof v === 'string' ? fixMojibake(v).trim().slice(0, max) : undefined);
const isoFromSeconds = (v: unknown) => (typeof v === 'number' && v > 946684800 && v < 4102444800 ? new Date(v * 1000).toISOString() : undefined);

/** Profile fields that hold one text (not the lists). */
type TextProfileField = Exclude<keyof ImportedProfile, 'services' | 'links'>;
const PROFILE_KEYS: Record<string, TextProfileField> = {
  username: 'username',
  name: 'name',
  bio: 'bio',
  biography: 'bio',
  website: 'website',
  email: 'email',
  'email address': 'email',
  'phone number': 'phone',
  phone: 'phone',
};

export interface ExportJsonFindings {
  meta: Map<string, ImportedMediaMeta>;
  profile: ImportedProfile;
}

/**
 * Collect captions/dates (by media key) and profile fields from one parsed JSON file.
 * A post looks like { media: [{ uri, creation_timestamp, title }], title?, creation_timestamp? }.
 * Profile files hold { string_map_data: { "Username": { value }, "Bio": { value }, … } }; pass
 * `profile: true` only for those (see isProfileFile).
 */
export function readExportJson(json: unknown, into: ExportJsonFindings, opts: { profile?: boolean } = {}): void {
  const walk = (v: unknown, depth: number): void => {
    if (depth > 12 || !v || typeof v !== 'object') return;
    if (Array.isArray(v)) { v.forEach((x) => walk(x, depth + 1)); return; }
    const o = v as Record<string, unknown>;
    if (Array.isArray(o.media)) {
      const postCaption = text(o.title, 2200);
      const postTime = isoFromSeconds(o.creation_timestamp);
      for (const m of o.media) {
        if (!m || typeof m !== 'object') continue;
        const mm = m as Record<string, unknown>;
        const key = typeof mm.uri === 'string' ? mediaKey(mm.uri) : null;
        if (!key) continue;
        const caption = text(mm.title, 2200) || postCaption;
        const takenAt = isoFromSeconds(mm.creation_timestamp) ?? postTime;
        into.meta.set(key.toLowerCase(), { ...(caption ? { caption } : {}), ...(takenAt ? { takenAt } : {}) });
      }
    }
    // Other files also use string_map_data (followers, searches, ads…): profile fields only from profile files.
    if (opts.profile && o.string_map_data && typeof o.string_map_data === 'object') {
      for (const [label, cell] of Object.entries(o.string_map_data as Record<string, unknown>)) {
        const field = PROFILE_KEYS[label.toLowerCase().trim()];
        const value = cell && typeof cell === 'object' ? text((cell as Record<string, unknown>).value, field === 'bio' ? 600 : 200) : undefined;
        if (field && value && !into.profile[field]) into.profile[field] = value;
      }
    }
    for (const [k, x] of Object.entries(o)) if (k !== 'media' && k !== 'string_map_data') walk(x, depth + 1);
  };
  walk(json, 0);
}

const FOLDER_ORDER: Record<ExportFolder, number> = { posts: 0, profile: 1, reels: 2, stories: 3, other: 4 };

/** Attach captions/dates and sort: posts first, newest first within a folder. */
export function finishPlan(plan: ExportPlan, found: ExportJsonFindings): ExportPhotoEntry[] {
  return plan.photos
    .map((p) => ({ ...p, meta: found.meta.get(p.key.toLowerCase()) ?? {} }))
    .sort((a, b) => FOLDER_ORDER[a.folder] - FOLDER_ORDER[b.folder] || (b.meta.takenAt ?? '').localeCompare(a.meta.takenAt ?? '') || a.path.localeCompare(b.path));
}

export interface OpenedExport {
  profile: ImportedProfile;
  photos: (ExportPhotoEntry & { load: () => Promise<Blob> })[];
  skippedPrivate: number;
}

export class ExportError extends Error {
  constructor(public code: 'not-zip' | 'no-photos' | 'too-big', message: string) {
    super(message);
  }
}

const NOT_ZIP = 'This is not a ZIP file. Download the export from Instagram (Accounts Center → Download your information) and choose the ZIP.';

/**
 * Open an export: one ZIP, or all the parts Instagram split it into (any order). Only the
 * central directories and the small JSON files are read now; photos are read when loaded.
 */
export async function openInstagramExport(input: Blob | Blob[]): Promise<OpenedExport> {
  const { ZipReader, BlobReader, BlobWriter, TextWriter, configure } = await import('@zip.js/zip.js');
  // Built-in DecompressionStream, no worker or WebAssembly files to serve.
  configure({ useWebWorkers: false, useCompressionStream: true });
  const entries = new Map<string, FileEntry>();
  for (const blob of Array.isArray(input) ? input : [input]) {
    let list: Entry[];
    try {
      list = await new ZipReader(new BlobReader(blob)).getEntries();
    } catch {
      throw new ExportError('not-zip', NOT_ZIP);
    }
    for (const e of list) {
      if (e.directory || entries.size >= EXPORT_LIMITS.maxEntries) continue;
      const path = e.filename.replace(/\\/g, '/');
      if (!entries.has(path)) entries.set(path, e);
    }
  }
  const plan = planExport([...entries.keys()]);
  const found: ExportJsonFindings = { meta: new Map(), profile: {} };
  for (const path of plan.jsonPaths) {
    const entry = entries.get(path);
    if (!entry || entry.uncompressedSize > EXPORT_LIMITS.maxJsonBytes || entry.encrypted) continue;
    try {
      readExportJson(JSON.parse(await entry.getData(new TextWriter())), found, { profile: isProfileFile(path) });
    } catch { /* not JSON (HTML export) or damaged: photos still work */ }
  }
  const photos = finishPlan(plan, found)
    .filter((p) => (entries.get(p.path)?.uncompressedSize ?? 0) <= EXPORT_LIMITS.maxPhotoBytes)
    .map((p) => ({
      ...p,
      load: async () => {
        const entry = entries.get(p.path);
        if (!entry) throw new ExportError('not-zip', 'This photo could not be read from the ZIP.');
        return entry.getData(new BlobWriter(/\.png$/i.test(p.path) ? 'image/png' : /\.webp$/i.test(p.path) ? 'image/webp' : 'image/jpeg'));
      },
    }));
  if (!photos.length) {
    throw new ExportError('no-photos', 'No photos found in this ZIP (JPG, PNG or WebP). For an Instagram export, make sure it includes "Content" (posts); if Instagram split it into several ZIPs, choose all of them together.');
  }
  return { profile: found.profile, photos, skippedPrivate: plan.skippedPrivate };
}
