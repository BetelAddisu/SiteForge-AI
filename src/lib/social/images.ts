/**
 * Server-side photo handling (sharp). Nothing from the browser is trusted: the real type is read
 * from the bytes, the photo is decoded with a pixel limit, turned upright, re-encoded (which also
 * drops EXIF, so no GPS position or camera data is kept) and measured for the look analysis.
 */
import { createHash } from 'node:crypto';
import sharp, { type Metadata, type OutputInfo } from 'sharp';
import { analysePixels } from './aesthetic';
import type { PhotoAnalysis } from './types';

export const IMAGE_LIMITS = {
  /** Upload size before our own downsizing. */
  maxBytes: 8_000_000,
  /** Decoded size (width × height) we agree to open: blocks "decompression bombs" (25 MP ≈ 100 MB of pixels). */
  maxPixels: 25_000_000,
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
  // Dimensions from the header first: too-big or too-small photos are refused before decoding.
  let meta: Metadata;
  try {
    meta = await sharp(input).metadata();
  } catch {
    throw new ImageError('decode', 'This photo could not be read. Try saving it again as JPG.');
  }
  if (!meta.width || !meta.height) throw new ImageError('decode', 'This photo could not be read. Try saving it again as JPG.');
  if (meta.width * meta.height > IMAGE_LIMITS.maxPixels) throw new ImageError('size', 'The photo has too many pixels (at most 25 megapixels).');
  if (Math.min(meta.width, meta.height) < IMAGE_LIMITS.minSide) throw new ImageError('small', `The photo is too small (at least ${IMAGE_LIMITS.minSide} px on each side).`);

  // One decode: upright (EXIF orientation), on white, at the largest size we keep, as raw pixels.
  // Every size below is made from these pixels; output never carries metadata (EXIF/GPS) unless asked.
  let pixels: { data: Buffer; info: OutputInfo };
  try {
    pixels = await sharp(input, { limitInputPixels: IMAGE_LIMITS.maxPixels, failOn: 'error' })
      .rotate()
      .resize({ width: VARIANTS.full.side, height: VARIANTS.full.side, fit: 'inside', withoutEnlargement: true })
      .flatten({ background: '#ffffff' })
      .toColourspace('srgb')
      .raw()
      .toBuffer({ resolveWithObject: true });
  } catch {
    throw new ImageError('decode', 'This photo could not be read. Try saving it again as JPG.');
  }
  const { width, height } = pixels.info;
  const channels = pixels.info.channels === 4 ? 4 : 3;
  const base = () => sharp(pixels.data, { raw: { width, height, channels } });

  const out = {} as Record<Variant, Buffer>;
  for (const [name, v] of Object.entries(VARIANTS) as [Variant, (typeof VARIANTS)[Variant]][]) {
    const img = base().resize({ width: v.side, height: v.side, fit: 'inside', withoutEnlargement: true });
    out[name] = v.format === 'jpeg' ? await img.jpeg({ quality: v.quality, mozjpeg: true }).toBuffer() : await img.webp({ quality: v.quality }).toBuffer();
  }
  const small = await base().resize(48, 48, { fit: 'inside' }).raw().toBuffer();
  return {
    sha256: createHash('sha256').update(out.full).digest('hex'),
    width,
    height,
    files: out,
    analysis: analysePixels(small, channels),
  };
}
