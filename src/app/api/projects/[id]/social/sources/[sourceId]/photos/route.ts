/**
 * POST /api/projects/:id/social/sources/:sourceId/photos (multipart: file, caption?, takenAt?, permalink?, position?)
 * → { photo: { id, duplicate } }. One photo per request (the browser downsizes first), so requests
 * stay far below the host's 4.5 MB limit and one bad photo doesn't fail the whole import.
 */
import { NextResponse } from 'next/server';
import { ownedProject } from '@/lib/snapshot/store';
import { ImageError, IMAGE_LIMITS, processImage } from '@/lib/social/images';
import { addPhoto, getSource, SOCIAL_LIMITS } from '@/lib/social/store';
import { withUsage } from '@/lib/usage/guard';

export const maxDuration = 30;

const field = (form: FormData, name: string, max: number) => {
  const v = form.get(name);
  return typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined;
};

export async function POST(request: Request, { params }: { params: Promise<{ id: string; sourceId: string }> }) {
  const { id, sourceId } = await params;
  const r = await ownedProject(id);
  if ('error' in r) return r.error;
  if (Number(request.headers.get('content-length') ?? 0) > IMAGE_LIMITS.maxBytes + 100_000) return NextResponse.json({ error: 'The photo is larger than 8 MB.' }, { status: 413 });
  if (!(await getSource(id, sourceId))) return NextResponse.json({ error: 'Import not found' }, { status: 404 });
  const form = await request.formData().catch(() => null);
  const file = form?.get('file');
  if (!form || !(file instanceof File)) return NextResponse.json({ error: 'Choose a photo.' }, { status: 400 });
  return withUsage(r.auth, 'photo', async ({ giveBack }) => {
    try {
      const img = await processImage(new Uint8Array(await file.arrayBuffer()));
      const res = await addPhoto(id, sourceId, img, {
        caption: field(form, 'caption', 2200),
        takenAt: field(form, 'takenAt', 40),
        permalink: field(form, 'permalink', 500),
        position: Math.max(0, Math.min(10_000, Number(field(form, 'position', 6) ?? 0) || 0)),
      });
      if ('error' in res) {
        const error = res.error === 'project-limit'
          ? `A project can keep up to ${SOCIAL_LIMITS.maxPhotosPerProject} photos. Delete an import first.`
          : `One import can hold up to ${SOCIAL_LIMITS.maxPhotosPerSource} photos. Import the rest separately.`;
        giveBack();
        return NextResponse.json({ error }, { status: 400 });
      }
      if (res.duplicate) giveBack(); // the same photo again costs nothing
      return NextResponse.json({ photo: { id: res.photo.id, duplicate: res.duplicate } }, { status: res.duplicate ? 200 : 201 });
    } catch (err) {
      if (err instanceof ImageError) { giveBack(); return NextResponse.json({ error: err.message }, { status: 400 }); }
      console.error('Social photo upload failed', err);
      return NextResponse.json({ error: 'The photo could not be saved. Try again.' }, { status: 500 });
    }
  });
}
