/**
 * Social import: database and storage. Photos are stored in R2 in three sizes under
 * social/<projectId>/<sha256>-<size>, de-duplicated per project by the hash of the full size.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../prisma';
import { getStorageProvider } from '../storage';
import { summariseFeed, paletteToBrand } from './aesthetic';
import { VARIANTS, type ProcessedImage, type Variant } from './images';
import type { StoredPhoto } from './apply';
import { collectMediaRefs, resolveMediaRefs } from './media-ref';
import type { ImportedMediaMeta, ImportedProfile, PhotoStats, SocialMethod, SocialPlatform, Swatch } from './types';

export const SOCIAL_LIMITS = {
  /** Photos kept per project (all sources together). */
  maxPhotosPerProject: 120,
  /** Sources per project. */
  maxSources: 12,
} as const;

const EXT: Record<Variant, string> = { full: 'jpg', preview: 'webp', thumb: 'webp' };
export const variantKey = (keyBase: string, v: Variant) => `${keyBase}-${v}.${EXT[v]}`;

export async function countSources(projectId: string) {
  return prisma.socialSource.count({ where: { projectId } });
}

export async function createSource(projectId: string, input: { platform: SocialPlatform; method: SocialMethod; handle?: string | null; profile?: ImportedProfile | null }) {
  return prisma.socialSource.create({
    data: {
      projectId,
      platform: input.platform,
      method: input.method,
      handle: input.handle ?? null,
      profile: (input.profile ?? undefined) as Prisma.InputJsonValue | undefined,
      rightsConfirmedAt: new Date(),
    },
  });
}

export async function getSource(projectId: string, sourceId: string) {
  return prisma.socialSource.findFirst({ where: { id: sourceId, projectId } });
}

export type AddPhotoResult = { photo: PhotoRow; duplicate: boolean } | { error: 'limit' };

/** Store a processed photo (skips the upload when the project already has the same photo). */
export async function addPhoto(projectId: string, sourceId: string, img: ProcessedImage, meta: ImportedMediaMeta & { position?: number }): Promise<AddPhotoResult> {
  const existing = await prisma.socialMedia.findUnique({ where: { projectId_sha256: { projectId, sha256: img.sha256 } } });
  if (existing) return { photo: existing, duplicate: true };
  if ((await prisma.socialMedia.count({ where: { projectId } })) >= SOCIAL_LIMITS.maxPhotosPerProject) return { error: 'limit' };
  const keyBase = `social/${projectId}/${img.sha256}`;
  const storage = await getStorageProvider();
  for (const v of Object.keys(VARIANTS) as Variant[]) await storage.uploadFile(variantKey(keyBase, v), img.files[v], VARIANTS[v].type);
  const takenAt = meta.takenAt && !Number.isNaN(Date.parse(meta.takenAt)) ? new Date(meta.takenAt) : null;
  try {
    const photo = await prisma.socialMedia.create({
      data: {
        projectId,
        sourceId,
        keyBase,
        sha256: img.sha256,
        width: img.width,
        height: img.height,
        caption: meta.caption?.slice(0, 2200) || null,
        takenAt,
        permalink: meta.permalink && /^https:\/\//.test(meta.permalink) ? meta.permalink.slice(0, 500) : null,
        colors: img.analysis.colors as unknown as Prisma.InputJsonValue,
        stats: img.analysis.stats as unknown as Prisma.InputJsonValue,
        position: meta.position ?? 0,
      },
    });
    return { photo, duplicate: false };
  } catch (err) {
    // Same photo uploaded twice at the same moment: the other request won.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      const photo = await prisma.socialMedia.findUnique({ where: { projectId_sha256: { projectId, sha256: img.sha256 } } });
      if (photo) return { photo, duplicate: true };
    }
    throw err;
  }
}

export type PhotoRow = Prisma.SocialMediaGetPayload<object>;

/** Newest post first; photos without a date keep their upload order. */
const PHOTO_ORDER: Prisma.SocialMediaOrderByWithRelationInput[] = [{ takenAt: { sort: 'desc', nulls: 'last' } }, { createdAt: 'asc' }, { position: 'asc' }];

export async function listSocial(projectId: string) {
  const [sources, photos] = await Promise.all([
    prisma.socialSource.findMany({ where: { projectId }, orderBy: { createdAt: 'asc' } }),
    prisma.socialMedia.findMany({ where: { projectId }, orderBy: PHOTO_ORDER }),
  ]);
  return { sources, photos };
}

export const toStoredPhoto = (p: PhotoRow): StoredPhoto => ({ id: p.id, width: p.width, height: p.height, caption: p.caption, stats: p.stats as unknown as PhotoStats });

/** Ticked photos, in PHOTO_ORDER. */
export async function selectedPhotos(projectId: string): Promise<StoredPhoto[]> {
  const rows = await prisma.socialMedia.findMany({ where: { projectId, selected: true }, orderBy: PHOTO_ORDER });
  return rows.map(toStoredPhoto);
}

/** The look of the ticked photos and the brand colours it suggests. */
export function lookOf(photos: PhotoRow[]) {
  const look = summariseFeed(photos.filter((p) => p.selected).map((p) => ({ colors: p.colors as unknown as Swatch[], stats: p.stats as unknown as PhotoStats })));
  return { look, brand: look ? paletteToBrand(look.palette) : null };
}

/** 'light' / 'dark' when the ticked photos are clearly one or the other (for section choice). */
export async function feedTone(projectId: string): Promise<'light' | 'dark' | null> {
  const rows = await prisma.socialMedia.findMany({ where: { projectId, selected: true }, select: { colors: true, stats: true, selected: true } });
  if (!rows.length) return null;
  const tone = lookOf(rows as PhotoRow[]).look?.tone;
  return tone === 'light' || tone === 'dark' ? tone : null;
}

export async function setSelected(projectId: string, changes: Record<string, boolean>) {
  const on = Object.entries(changes).filter(([, v]) => v).map(([k]) => k);
  const off = Object.entries(changes).filter(([, v]) => !v).map(([k]) => k);
  await prisma.$transaction([
    prisma.socialMedia.updateMany({ where: { projectId, id: { in: on } }, data: { selected: true } }),
    prisma.socialMedia.updateMany({ where: { projectId, id: { in: off } }, data: { selected: false } }),
  ]);
}

export async function mediaFile(projectId: string, mediaId: string, v: Variant): Promise<Buffer | null> {
  const row = await prisma.socialMedia.findFirst({ where: { id: mediaId, projectId }, select: { keyBase: true } });
  if (!row) return null;
  const storage = await getStorageProvider();
  return storage.downloadFile(variantKey(row.keyBase, v)).catch(() => null);
}

/**
 * Data URLs for the given photo ids (only this project's). The preview runs in a sandboxed frame
 * that can't fetch from this app, so photos are embedded; `budget` caps the total bytes, after
 * which photos are left out (they show as a grey placeholder) rather than failing the page.
 */
export async function mediaDataUrls(projectId: string, ids: Iterable<string>, v: Variant, budget = 2_800_000): Promise<Map<string, string>> {
  const list = [...new Set(ids)];
  const out = new Map<string, string>();
  if (!list.length) return out;
  const rows = await prisma.socialMedia.findMany({ where: { projectId, id: { in: list } }, select: { id: true, keyBase: true } });
  const storage = await getStorageProvider();
  const files = await Promise.all(rows.map(async (r) => ({ id: r.id, data: await storage.downloadFile(variantKey(r.keyBase, v)).catch(() => null) })));
  let used = 0;
  for (const id of list) {
    const f = files.find((x) => x.id === id);
    if (!f?.data) continue;
    if (used + f.data.length > budget) break;
    used += f.data.length;
    out.set(id, `data:${VARIANTS[v].type};base64,${Buffer.from(f.data).toString('base64')}`);
  }
  return out;
}

async function deleteFiles(keyBases: string[]) {
  if (!keyBases.length) return;
  const storage = await getStorageProvider();
  await Promise.all(keyBases.flatMap((k) => (Object.keys(VARIANTS) as Variant[]).map((v) => storage.deleteFile(variantKey(k, v)).catch(() => undefined))));
}

/** Delete a source, its photo rows and their files. */
export async function deleteSource(projectId: string, sourceId: string): Promise<boolean> {
  const source = await getSource(projectId, sourceId);
  if (!source) return false;
  const media = await prisma.socialMedia.findMany({ where: { sourceId }, select: { keyBase: true } });
  await prisma.socialSource.delete({ where: { id: sourceId } });
  await deleteFiles(media.map((m) => m.keyBase));
  return true;
}

/** Before a project is deleted: remove its photo files (rows go with the project). */
export async function deleteProjectSocialFiles(projectId: string): Promise<void> {
  const media = await prisma.socialMedia.findMany({ where: { projectId }, select: { keyBase: true } });
  await deleteFiles(media.map((m) => m.keyBase));
}

/**
 * `value` with its siteforge-media references replaced by embedded photos of the given size
 * (preview: sandboxed frames can't fetch from this app; publish: the connector saves embedded
 * images to the WordPress Media Library). No references → returned unchanged, no queries.
 */
export async function embedMedia<T>(projectId: string, value: T, v: Variant, budget?: number, opts: { keepMissing?: boolean } = {}): Promise<T> {
  const ids = collectMediaRefs(value);
  if (!ids.size) return value;
  const urls = await mediaDataUrls(projectId, ids, v, budget);
  return opts.keepMissing ? resolveMediaRefs(value, (id) => urls.get(id), null) : resolveMediaRefs(value, (id) => urls.get(id));
}

/**
 * For WordPress: full-size photos up to about 4 MB in total, then the smaller preview size, so a
 * page with many photos still fits the site's upload limit (PHP's post_max_size is often 8 MB).
 */
export async function embedMediaForPublish<T>(projectId: string, value: T): Promise<T> {
  const big = await embedMedia(projectId, value, 'full', 4_000_000, { keepMissing: true });
  return embedMedia(projectId, big, 'preview', 2_000_000);
}
