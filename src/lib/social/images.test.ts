import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { processImage, sniffImage, VARIANTS } from './images';

const photo = (w: number, h: number, fmt: 'jpeg' | 'png' | 'webp' = 'jpeg', color = { r: 200, g: 120, b: 60 }) =>
  sharp({ create: { width: w, height: h, channels: 3, background: color } })[fmt]().toBuffer();

describe('processImage', () => {
  it('re-encodes into three sizes and measures the photo', async () => {
    const r = await processImage(await photo(2400, 1800));
    expect(r.width).toBe(1600);
    expect(r.height).toBe(1200);
    expect(sniffImage(r.files.full)).toBe('jpeg');
    expect(sniffImage(r.files.preview)).toBe('webp');
    expect((await sharp(r.files.preview).metadata()).width).toBe(VARIANTS.preview.side);
    expect((await sharp(r.files.thumb).metadata()).width).toBe(VARIANTS.thumb.side);
    expect(r.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(r.analysis.colors[0].weight).toBeCloseTo(1, 1);
    expect(r.analysis.stats.warmth).toBeGreaterThan(20);
  });

  it('never enlarges small photos and keeps PNG/WebP input', async () => {
    for (const fmt of ['png', 'webp'] as const) {
      const r = await processImage(await photo(500, 700, fmt));
      expect([r.width, r.height]).toEqual([500, 700]);
    }
  });

  it('drops EXIF (no GPS kept) and turns photos upright', async () => {
    const tagged = await sharp({ create: { width: 400, height: 300, channels: 3, background: '#336699' } })
      .withExif({ IFD0: { Make: 'Camera' }, IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '9/1 1/1 0/1' } })
      .withMetadata({ orientation: 6 })
      .jpeg()
      .toBuffer();
    expect((await sharp(tagged).metadata()).exif).toBeTruthy();
    const r = await processImage(tagged);
    const meta = await sharp(r.files.full).metadata();
    expect(meta.exif).toBeUndefined();
    expect([r.width, r.height]).toEqual([300, 400]); // orientation 6 = rotated 90°
  });

  it('refuses non-images, fakes, tiny and oversized files', async () => {
    await expect(processImage(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>'))).rejects.toMatchObject({ code: 'type' });
    await expect(processImage(new Uint8Array([0xff, 0xd8, 0xff, 0, 1, 2, 3]))).rejects.toMatchObject({ code: 'decode' });
    await expect(processImage(await photo(150, 150))).rejects.toMatchObject({ code: 'small' });
    await expect(processImage(new Uint8Array(8_000_001))).rejects.toMatchObject({ code: 'size' });
    // Small file, huge picture (a "decompression bomb"): refused from the header, before decoding.
    await expect(processImage(await photo(5100, 5100, 'png'))).rejects.toMatchObject({ code: 'size' });
  });

  it('handles black-and-white photos', async () => {
    const grey = await sharp({ create: { width: 400, height: 400, channels: 3, background: '#777777' } }).toColourspace('b-w').jpeg().toBuffer();
    expect((await sharp(grey).metadata()).channels).toBe(1);
    const r = await processImage(grey);
    expect(r.analysis.stats.colourfulness).toBeLessThan(3);
  });
});
