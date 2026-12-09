/**
 * Social import: database and storage. Photos are stored in R2 in three sizes under
 * social/<projectId>/<sha256>-<size>, de-duplicated per project by the hash of the full size.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../prisma';
import { getStorageProvider } from '../storage';
import { summariseFeed, paletteToBrand } from './aesthetic';
import { SOCIAL_LIMITS } from './limits';
import { VARIANTS, type ProcessedImage, type Variant } from './images';
import type { StoredPhoto } from './apply';
import { countMediaRefs, resolveMediaRefs } from './media-ref';
import type { ImportedMediaMeta, ImportedProfile, PhotoStats, SocialMethod, SocialPlatform, Swatch } from './types';

export { SOCIAL_LIMITS };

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

export type AddPhotoResult = { photo: PhotoRow; duplicate: boolean } | { error: 'project-limit' | 'source-limit' };

/**
 * Store a processed photo. The same photo again (in any import of the project) is not stored
 * twice: it is ticked again and reported as a duplicate. Limits are checked before uploading and
 * again after saving (two uploads at the same moment can't both squeeze past them); files are
 * removed whenever the row is not kept.
 */
export async function addPhoto(projectId: string, sourceId: string, img: ProcessedImage, meta: ImportedMediaMeta & { position?: number }): Promise<AddPhotoResult> {
  const existing = await prisma.socialMedia.findUnique({ where: { projectId_sha256: { projectId, sha256: img.sha256 } } });
  if (existing) return { photo: await retick(existing), duplicate: true };
  const overLimit = async (slack: number) => {
    const [inProject, inSource] = await Promise.all([prisma.socialMedia.count({ where: { projectId } }), prisma.socialMedia.count({ where: { sourceId } })]);
    if (inProject + slack > SOCIAL_LIMITS.maxPhotosPerProject) return 'project-limit' as const;
    if (inSource + slack > SOCIAL_LIMITS.maxPhotosPerSource) return 'source-limit' as const;
    return null;
  };
  const before = await overLimit(1);
  if (before) return { error: before };

  const keyBase = `social/${projectId}/${img.sha256}`;
  const storage = await getStorageProvider();
  const takenAt = meta.takenAt && !Number.isNaN(Date.parse(meta.takenAt)) ? new Date(meta.takenAt) : null;
  let photo: PhotoRow;
  try {
    for (const v of Object.keys(VARIANTS) as Variant[]) await storage.uploadFile(variantKey(keyBase, v), img.files[v], VARIANTS[v].type);
    photo = await prisma.socialMedia.create({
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
  } catch (err) {
    // Same photo uploaded twice at the same moment: the other request won and owns the files
    // (same keys, same bytes), so they stay.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      const winner = await prisma.socialMedia.findUnique({ where: { projectId_sha256: { projectId, sha256: img.sha256 } } });
      if (winner) return { photo: await retick(winner), duplicate: true };
    }
    await deleteFiles([keyBase]);
    throw err;
  }
  const after = await overLimit(0);
  if (after) {
    await prisma.socialMedia.delete({ where: { id: photo.id } }).catch(() => undefined);
    await deleteFiles([keyBase]);
    return { error: after };
  }
  return { photo, duplicate: false };
}

/** A photo brought in again is wanted: tick it. */
async function retick(photo: PhotoRow): Promise<PhotoRow> {
  return photo.selected ? photo : prisma.socialMedia.update({ where: { id: photo.id }, data: { selected: true } });
}

export type PhotoRow = Prisma.SocialMediaGetPayload<object>;

/**
 * Newest post first; photos without a date by import, then in the order they were chosen
 * (uploads run in parallel, so the time a row was saved says nothing about that order).
 */
const PHOTO_ORDER: Prisma.SocialMediaOrderByWithRelationInput[] = [{ takenAt: { sort: 'desc', nulls: 'last' } }, { source: { createdAt: 'asc' } }, { position: 'asc' }, { id: 'asc' }];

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

/** Embedded photos: what was embedded and how many characters that adds to the page. */
export interface Embedded { urls: Map<string, string>; size: number }

/**
 * Data URLs for the given photos (only this project's). The preview runs in a sandboxed frame
 * that can't fetch from this app, so photos are embedded. `budget` caps the characters added to
 * the page (a data URL counts once per use); photos that don't fit are left out (they show as a
 * grey placeholder, or are tried again in a smaller size) rather than failing the page. Earlier
 * photos (first on the page) win.
 */
export async function mediaDataUrls(projectId: string, uses: Map<string, number>, v: Variant, budget: number): Promise<Embedded> {
  const out: Embedded = { urls: new Map(), size: 0 };
  if (!uses.size) return out;
  const rows = await prisma.socialMedia.findMany({ where: { projectId, id: { in: [...uses.keys()] } }, select: { id: true, keyBase: true } });
  const storage = await getStorageProvider();
  const files = new Map(await Promise.all(rows.map(async (r) => [r.id, await storage.downloadFile(variantKey(r.keyBase, v)).catch(() => null)] as const)));
  for (const [id, count] of uses) {
    const data = files.get(id);
    if (!data) continue;
    const url = `data:${VARIANTS[v].type};base64,${Buffer.from(data).toString('base64')}`;
    if (out.size + url.length * count > budget) continue;
    out.size += url.length * count;
    out.urls.set(id, url);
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
 * Characters of embedded photos per response. Vercel functions can return 4.5 MB; the preview
 * page also carries its HTML, CSS and embedded fonts, so photos get a bit over half.
 */
export const EMBED_BUDGET = { preview: 2_500_000, publishFull: 3_000_000, publishTotal: 4_500_000 } as const;

/**
 * `value` with its siteforge-media references replaced by embedded photos of the given size
 * (preview: sandboxed frames can't fetch from this app). No references → returned unchanged,
 * no queries.
 */
export async function embedMedia<T>(projectId: string, value: T, v: Variant, budget: number = EMBED_BUDGET.preview): Promise<T> {
  const uses = countMediaRefs(value);
  if (!uses.size) return value;
  const { urls } = await mediaDataUrls(projectId, uses, v, budget);
  return resolveMediaRefs(value, (id) => urls.get(id));
}

/**
 * For WordPress (the connector saves embedded images to the Media Library): full-size photos
 * first, then the smaller preview size for the rest, about 4.5 MB in all, so a page with many
 * photos still fits the site's upload limit (PHP's post_max_size is often 8 MB).
 */
export async function embedMediaForPublish<T>(projectId: string, value: T): Promise<T> {
  const uses = countMediaRefs(value);
  if (!uses.size) return value;
  const full = await mediaDataUrls(projectId, uses, 'full', EMBED_BUDGET.publishFull);
  const rest = new Map([...uses].filter(([id]) => !full.urls.has(id)));
  const small = await mediaDataUrls(projectId, rest, 'preview', EMBED_BUDGET.publishTotal - full.size);
  return resolveMediaRefs(value, (id) => full.urls.get(id) ?? small.urls.get(id));
}
