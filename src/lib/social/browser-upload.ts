/**
 * Uploading photos from the browser, one by one. Each photo is first redrawn on a canvas at
 * most 2,048 px wide/high as JPEG: requests stay small (the host's limit is 4.5 MB), and the
 * file's EXIF data (GPS position, camera) never leaves the computer. The server checks and
 * re-encodes again anyway.
 */
import type { ImportedMediaMeta } from './types';

export const UPLOAD_MAX_SIDE = 2048;

/** Run `fn` over `items` with at most `limit` at a time; results keep the input order. */
export async function runPool<T, R>(items: T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

/** Redraw as JPEG ≤ 2,048 px (browser only). HEIC and other formats the browser can't open fail with a clear message. */
export async function downscaleForUpload(blob: Blob): Promise<Blob> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' });
  } catch {
    throw new Error('This photo format can’t be opened here (HEIC?). Save it as JPG and try again.');
  }
  const scale = Math.min(1, UPLOAD_MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Your browser could not prepare the photo.');
  ctx.fillStyle = '#ffffff'; // transparent PNGs become white, as on most websites
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Your browser could not prepare the photo.'))), 'image/jpeg', 0.9));
}

export interface UploadItem {
  load: () => Promise<Blob>;
  meta: ImportedMediaMeta;
  name: string;
}

export interface UploadOutcome {
  name: string;
  ok: boolean;
  duplicate?: boolean;
  error?: string;
}

/** Upload photos to an import source, three at a time, reporting progress. */
export async function uploadPhotos(projectId: string, sourceId: string, items: UploadItem[], onProgress: (done: number, total: number) => void): Promise<UploadOutcome[]> {
  let done = 0;
  return runPool(items, 3, async (item, i): Promise<UploadOutcome> => {
    try {
      const fd = new FormData();
      fd.append('file', await downscaleForUpload(await item.load()), 'photo.jpg');
      if (item.meta.caption) fd.append('caption', item.meta.caption);
      if (item.meta.takenAt) fd.append('takenAt', item.meta.takenAt);
      if (item.meta.permalink) fd.append('permalink', item.meta.permalink);
      fd.append('position', String(i));
      const r = await fetch(`/api/projects/${projectId}/social/sources/${sourceId}/photos`, { method: 'POST', body: fd });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) return { name: item.name, ok: false, error: j.error || `Error ${r.status}` };
      return { name: item.name, ok: true, duplicate: Boolean(j.photo?.duplicate) };
    } catch (e) {
      return { name: item.name, ok: false, error: e instanceof Error ? e.message : String(e) };
    } finally {
      onProgress(++done, items.length);
    }
  });
}
