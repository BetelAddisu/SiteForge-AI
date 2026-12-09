/**
 * Server-side photo handling (sharp). Nothing from the browser is trusted: the real type is read
 * from the bytes, the photo is decoded with a pixel limit, turned upright, re-encoded (which also
 * drops EXIF, so no GPS position or camera data is kept) and measured for the look analysis.
 */
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { analysePixels } from './aesthetic';
import type { PhotoAnalysis } from './types';

export const IMAGE_LIMITS = {
  /** Upload size before our own downsizing. */
  maxBytes: 8_000_000,
  /** Decoded size (width × height) we agree to open: blocks "decompression bombs". */
  maxPixels: 60_000_000,
  minSide: 200,
} as const;

/** Sizes we keep: full (WordPress), preview (embedded in previews/editor), thumb (grids). */
export const VARIANTS = {
  full: { side: 1600, format: 'jpeg', quality: 82, type: 'image/jpeg' },
  preview: { side: 960, format: 'webp', quality: 72, type: 'image/webp' },
  thumb: { side: 400, format: 'webp', quality: 70, type: 'image/webp' },
} as const;
export type Variant = keyof typeof VARIANTS;

export class ImageError extends Error {
  constructor(public code: 'type' | 'size' | 'small' | 'decode', message: string) {
    super(message);
  }
}

/** JPEG, PNG or WebP by magic bytes; anything else is refused. */
export function sniffImage(b: Uint8Array): 'jpeg' | 'png' | 'webp' | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg';
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'png';
  if (b.length >= 12 && String.fromCharCode(...b.subarray(0, 4)) === 'RIFF' && String.fromCharCode(...b.subarray(8, 12)) === 'WEBP') return 'webp';
  return null;
}

export interface ProcessedImage {
  sha256: string;
  width: number;
  height: number;
  files: Record<Variant, Buffer>;
  analysis: PhotoAnalysis;
}

export async function processImage(input: Uint8Array): Promise<ProcessedImage> {
  if (input.length > IMAGE_LIMITS.maxBytes) throw new ImageError('size', 'The photo is larger than 8 MB.');
  if (!sniffImage(input)) throw new ImageError('type', 'Only JPG, PNG and WebP photos can be used.');
  let base: sharp.Sharp;
  let width = 0, height = 0;
  try {
    // rotate() applies the EXIF orientation; output never carries metadata unless asked.
    const upright = await sharp(input, { limitInputPixels: IMAGE_LIMITS.maxPixels, failOn: 'error' }).rotate().toBuffer({ resolveWithObject: true });
    base = sharp(upright.data, { limitInputPixels: IMAGE_LIMITS.maxPixels });
    ({ width, height } = upright.info);
  } catch {
    throw new ImageError('decode', 'This photo could not be read. Try saving it again as JPG.');
  }
  if (Math.min(width, height) < IMAGE_LIMITS.minSide) throw new ImageError('small', `The photo is too small (at least ${IMAGE_LIMITS.minSide} px on each side).`);

  const out = {} as Record<Variant, Buffer>;
  for (const [name, v] of Object.entries(VARIANTS) as [Variant, (typeof VARIANTS)[Variant]][]) {
    const img = base.clone().resize({ width: v.side, height: v.side, fit: 'inside', withoutEnlargement: true });
    out[name] = v.format === 'jpeg' ? await img.flatten({ background: '#ffffff' }).jpeg({ quality: v.quality, mozjpeg: true }).toBuffer() : await img.webp({ quality: v.quality }).toBuffer();
  }
  const fullMeta = await sharp(out.full).metadata();
  const small = await base.clone().resize(48, 48, { fit: 'inside' }).removeAlpha().raw().toBuffer();
  return {
    sha256: createHash('sha256').update(out.full).digest('hex'),
    width: fullMeta.width ?? width,
    height: fullMeta.height ?? height,
    files: out,
    analysis: analysePixels(small, 3),
  };
}
