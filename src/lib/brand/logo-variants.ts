/**
 * Logo versions for the brand guideline, made from RGBA pixels (a <canvas> in
 * the browser), so the maths is testable:
 *  - removeBackground: a logo saved on a plain background (e.g. JPG) gets a transparent one
 *  - recolor: one-colour versions (white for dark backgrounds, black, brand colour), alpha kept
 */

/** Make the plain background transparent (the colour of the corners, if they agree). */
export function removeBackground(rgba: Uint8ClampedArray, width: number, height: number, tolerance = 40): { pixels: Uint8ClampedArray; removed: boolean; background?: [number, number, number] } {
  const out = new Uint8ClampedArray(rgba);
  const at = (x: number, y: number) => (y * width + x) * 4;
  const corners = [at(0, 0), at(width - 1, 0), at(0, height - 1), at(width - 1, height - 1)];
  // Already transparent corners: nothing to do.
  if (corners.every((i) => rgba[i + 3] < 20)) return { pixels: out, removed: false };
  const [r, g, b] = [rgba[corners[0]], rgba[corners[0] + 1], rgba[corners[0] + 2]];
  const close = (i: number, tol: number) => Math.abs(rgba[i] - r) + Math.abs(rgba[i + 1] - g) + Math.abs(rgba[i + 2] - b) <= tol;
  if (!corners.every((i) => close(i, tolerance))) return { pixels: out, removed: false };
  // Flood fill from the edges so inner parts with the same colour (e.g. white inside letters) are kept.
  const seen = new Uint8Array(width * height);
  const stack: number[] = [];
  for (let x = 0; x < width; x++) stack.push(x, (height - 1) * width + x);
  for (let y = 0; y < height; y++) stack.push(y * width, y * width + width - 1);
  while (stack.length) {
    const p = stack.pop()!;
    if (seen[p]) continue;
    seen[p] = 1;
    const i = p * 4;
    if (!close(i, tolerance)) continue;
    // Soft edge: pixels close to the background become partly transparent.
    const d = Math.abs(rgba[i] - r) + Math.abs(rgba[i + 1] - g) + Math.abs(rgba[i + 2] - b);
    out[i + 3] = Math.round(rgba[i + 3] * Math.min(1, d / tolerance) * (d > tolerance / 2 ? 1 : 0));
    const x = p % width, y = (p - x) / width;
    if (x > 0) stack.push(p - 1);
    if (x < width - 1) stack.push(p + 1);
    if (y > 0) stack.push(p - width);
    if (y < height - 1) stack.push(p + width);
  }
  return { pixels: out, removed: true, background: [r, g, b] };
}

/**
 * For one-colour versions: parts in the "paper" colour (the removed background,
 * or white) become see-through, so holes inside letters and shapes stay open
 * instead of being filled. Skipped when that colour is most of the logo
 * (e.g. a logo that is already white).
 */
export function knockout(rgba: Uint8ClampedArray, paper: [number, number, number] = [255, 255, 255], tolerance = 40): Uint8ClampedArray {
  const [r, g, b] = paper;
  let visible = 0, near = 0;
  const hit = (i: number) => Math.abs(rgba[i] - r) + Math.abs(rgba[i + 1] - g) + Math.abs(rgba[i + 2] - b) <= tolerance;
  for (let i = 0; i < rgba.length; i += 4) if (rgba[i + 3] > 16) { visible++; if (hit(i)) near++; }
  if (!visible || near / visible > 0.6) return new Uint8ClampedArray(rgba);
  const out = new Uint8ClampedArray(rgba);
  for (let i = 0; i < out.length; i += 4) if (hit(i)) out[i + 3] = 0;
  return out;
}

/** One-colour version: every visible pixel becomes `hex`, transparency kept. */
export function recolor(rgba: Uint8ClampedArray, hex: string): Uint8ClampedArray {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  const out = new Uint8ClampedArray(rgba.length);
  for (let i = 0; i < rgba.length; i += 4) {
    out[i] = r; out[i + 1] = g; out[i + 2] = b; out[i + 3] = rgba[i + 3];
  }
  return out;
}

/** Bounding box of the visible pixels (to trim empty margins). */
export function visibleBox(rgba: Uint8ClampedArray, width: number, height: number): { x: number; y: number; w: number; h: number } | null {
  let minX = width, minY = height, maxX = -1, maxY = -1;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    if (rgba[(y * width + x) * 4 + 3] > 16) { if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; }
  }
  return maxX < 0 ? null : { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
}

/* ── Browser helpers (canvas) ─────────────────────────────────────────── */

export interface LogoSet {
  original: string;
  /** Transparent background (if the upload had a plain one), trimmed. */
  clean: string;
  white: string;
  black: string;
  brand: string;
  width: number;
  height: number;
  backgroundRemoved: boolean;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((ok, fail) => { const im = new Image(); im.onload = () => ok(im); im.onerror = fail; im.src = src; });
}

/** All logo versions as PNG data URLs. */
export async function makeLogoSet(src: string, brandColor: string): Promise<LogoSet> {
  const im = await loadImage(src);
  const scale = Math.min(1, 900 / Math.max(im.naturalWidth, im.naturalHeight));
  const w = Math.max(1, Math.round(im.naturalWidth * scale)), h = Math.max(1, Math.round(im.naturalHeight * scale));
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  const ctx = cv.getContext('2d')!;
  ctx.drawImage(im, 0, 0, w, h);
  const { pixels, removed, background } = removeBackground(ctx.getImageData(0, 0, w, h).data, w, h);
  const mono = knockout(pixels, background ?? [255, 255, 255]);
  const box = visibleBox(pixels, w, h) ?? { x: 0, y: 0, w, h };
  const toUrl = (px: Uint8ClampedArray) => {
    const c = document.createElement('canvas'); c.width = box.w; c.height = box.h;
    const full = new ImageData(new Uint8ClampedArray(px), w, h);
    const tmp = document.createElement('canvas'); tmp.width = w; tmp.height = h; tmp.getContext('2d')!.putImageData(full, 0, 0);
    c.getContext('2d')!.drawImage(tmp, box.x, box.y, box.w, box.h, 0, 0, box.w, box.h);
    return c.toDataURL('image/png');
  };
  return {
    original: src, clean: toUrl(pixels), white: toUrl(recolor(mono, '#ffffff')), black: toUrl(recolor(mono, '#111111')), brand: toUrl(recolor(mono, brandColor)),
    width: box.w, height: box.h, backgroundRemoved: removed,
  };
}

/** Square icon (favicon / app icon) with the logo centred on a background. */
export async function makeIcon(logo: string, size: number, bg: string | null, padding = 0.16, radius = 0): Promise<string> {
  const im = await loadImage(logo);
  const c = document.createElement('canvas'); c.width = size; c.height = size;
  const ctx = c.getContext('2d')!;
  if (bg) {
    ctx.fillStyle = bg;
    if (radius) { ctx.beginPath(); ctx.roundRect(0, 0, size, size, radius * size); ctx.fill(); } else ctx.fillRect(0, 0, size, size);
  }
  const box = size * (1 - padding * 2);
  const s = Math.min(box / im.naturalWidth, box / im.naturalHeight);
  const w = im.naturalWidth * s, h = im.naturalHeight * s;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(im, (size - w) / 2, (size - h) / 2, w, h);
  return c.toDataURL('image/png');
}
