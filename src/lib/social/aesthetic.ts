/**
 * The look of a set of photos, with plain colour maths (no AI: free, instant, same answer every
 * time). Pixels are converted to CIELAB, where distances match how different colours look, then
 * grouped with a deterministic k-means. A feed's palette, light/dark, warm/cool, vivid/muted and
 * a mood name come from documented thresholds. Pure, unit-tested.
 */
import { contrast, rgbToHex, hexToRgb } from '../brand/guide';
import type { Aesthetic, BrandColors, Mood, PhotoAnalysis, PhotoStats, Swatch } from './types';

// ---------------------------------------------------------------------------
// Colour space (sRGB D65 ↔ CIELAB)
// ---------------------------------------------------------------------------

export type Lab = [number, number, number];

const toLinear = (c: number) => {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};
const fromLinear = (v: number) => 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);
const XN = 0.95047, YN = 1, ZN = 1.08883;
const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
const fInv = (t: number) => (t ** 3 > 216 / 24389 ? t ** 3 : (116 * t - 16) / (24389 / 27));

export function rgbToLab(r: number, g: number, b: number): Lab {
  const [R, G, B] = [toLinear(r), toLinear(g), toLinear(b)];
  const x = (0.4124564 * R + 0.3575761 * G + 0.1804375 * B) / XN;
  const y = (0.2126729 * R + 0.7151522 * G + 0.072175 * B) / YN;
  const z = (0.0193339 * R + 0.119192 * G + 0.9503041 * B) / ZN;
  const [fx, fy, fz] = [f(x), f(y), f(z)];
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

export function labToRgb([L, a, b]: Lab): [number, number, number] {
  const fy = (L + 16) / 116;
  const x = fInv(fy + a / 500) * XN;
  const y = fInv(fy) * YN;
  const z = fInv(fy - b / 200) * ZN;
  const R = 3.2404542 * x - 1.5371385 * y - 0.4985314 * z;
  const G = -0.969266 * x + 1.8760108 * y + 0.041556 * z;
  const B = 0.0556434 * x - 0.2040259 * y + 1.0572252 * z;
  return [fromLinear(R), fromLinear(G), fromLinear(B)].map((v) => Math.max(0, Math.min(255, Math.round(v)))) as [number, number, number];
}

export const labToHex = (lab: Lab) => rgbToHex(...labToRgb(lab));
export const hexToLab = (hex: string): Lab => rgbToLab(...hexToRgb(hex));
export const chroma = ([, a, b]: Lab) => Math.hypot(a, b);
/** CIE76 colour difference: about 2.3 is "just noticeable", above 20 clearly different colours. */
export const deltaE = (p: Lab, q: Lab) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);

// ---------------------------------------------------------------------------
// Deterministic weighted k-means
// ---------------------------------------------------------------------------

interface Point { lab: Lab; w: number }

/**
 * Group points into at most k clusters. Starts from the heaviest point and then repeatedly the
 * point farthest from every chosen centre (weighted), so the result never depends on chance.
 */
export function kMeans(points: Point[], k: number, iterations = 12): Swatch[] {
  const pts = points.filter((p) => p.w > 0);
  if (!pts.length) return [];
  const total = pts.reduce((s, p) => s + p.w, 0);
  const centres: Lab[] = [pts.reduce((m, p) => (p.w > m.w ? p : m)).lab];
  while (centres.length < k) {
    let best: Point | null = null, bestScore = 0;
    for (const p of pts) {
      const d = Math.min(...centres.map((c) => deltaE(c, p.lab)));
      const score = d * Math.sqrt(p.w);
      if (d > 6 && score > bestScore) { best = p; bestScore = score; }
    }
    if (!best) break; // everything is close to an existing centre
    centres.push(best.lab);
  }
  let assign = new Array<number>(pts.length).fill(0);
  for (let it = 0; it < iterations; it++) {
    assign = pts.map((p) => {
      let bi = 0, bd = Infinity;
      centres.forEach((c, i) => { const d = deltaE(c, p.lab); if (d < bd) { bd = d; bi = i; } });
      return bi;
    });
    let moved = 0;
    centres.forEach((c, i) => {
      let w = 0, L = 0, A = 0, B = 0;
      pts.forEach((p, j) => { if (assign[j] === i) { w += p.w; L += p.lab[0] * p.w; A += p.lab[1] * p.w; B += p.lab[2] * p.w; } });
      if (!w) return;
      const next: Lab = [L / w, A / w, B / w];
      moved = Math.max(moved, deltaE(c, next));
      centres[i] = next;
    });
    if (moved < 0.5) break;
  }
  const weights = centres.map((_, i) => pts.reduce((s, p, j) => s + (assign[j] === i ? p.w : 0), 0) / total);
  return centres
    .map((c, i) => ({ hex: labToHex(c), weight: weights[i] }))
    .filter((s) => s.weight > 0)
    .sort((a, b) => b.weight - a.weight);
}

// ---------------------------------------------------------------------------
// One photo
// ---------------------------------------------------------------------------

/**
 * Analyse raw pixels (RGB or RGBA, row by row). Expects a small thumbnail (about 48×48): the
 * caller downsizes, so this stays fast. Fully transparent pixels are skipped.
 */
export function analysePixels(data: ArrayLike<number>, channels: 3 | 4, k = 5): PhotoAnalysis {
  const points: Point[] = [];
  let sL = 0, sL2 = 0, sC = 0, sW = 0, n = 0;
  for (let i = 0; i + channels - 1 < data.length; i += channels) {
    if (channels === 4 && data[i + 3] < 16) continue;
    const lab = rgbToLab(data[i], data[i + 1], data[i + 2]);
    points.push({ lab, w: 1 });
    sL += lab[0]; sL2 += lab[0] ** 2; sC += chroma(lab); sW += warmthOf(lab); n++;
  }
  if (!n) return { colors: [], stats: { lightness: 0, contrast: 0, colourfulness: 0, warmth: 0 } };
  const mean = sL / n;
  const stats: PhotoStats = {
    lightness: round(mean),
    contrast: round(Math.sqrt(Math.max(0, sL2 / n - mean ** 2))),
    colourfulness: round(sC / n),
    warmth: round(sW / n),
  };
  return { colors: kMeans(points, k).slice(0, k), stats };
}

/** Warm = towards yellow/orange/red (b* and some a*), cool = towards blue. */
const warmthOf = ([, a, b]: Lab) => b + 0.3 * a;
const round = (v: number) => Math.round(v * 10) / 10;

// ---------------------------------------------------------------------------
// A whole feed
// ---------------------------------------------------------------------------

/** Mood names shown to the user. */
export const MOOD_LABELS: Record<Mood, string> = {
  airy: 'Bright and airy',
  moody: 'Dark and moody',
  vibrant: 'Bold and vibrant',
  earthy: 'Warm and earthy',
  soft: 'Soft and muted',
  monochrome: 'Calm and monochrome',
  balanced: 'Clean and balanced',
};

/** Thresholds (CIELAB units), in the order they are checked. Kept together so they are easy to tune. */
export const MOOD_RULES = {
  airy: { minLightness: 68, maxContrast: 24 },
  moody: { maxLightness: 38 },
  monochrome: { maxColourfulness: 8 },
  vibrant: { minColourfulness: 32 },
  earthy: { minWarmth: 12, minColourfulness: 12 },
  soft: { maxColourfulness: 20, minLightness: 52 },
} as const;

export function moodOf(s: PhotoStats): Mood {
  const r = MOOD_RULES;
  if (s.lightness >= r.airy.minLightness && s.contrast <= r.airy.maxContrast) return 'airy';
  if (s.lightness <= r.moody.maxLightness) return 'moody';
  if (s.colourfulness <= r.monochrome.maxColourfulness) return 'monochrome';
  if (s.colourfulness >= r.vibrant.minColourfulness) return 'vibrant';
  if (s.warmth >= r.earthy.minWarmth && s.colourfulness >= r.earthy.minColourfulness) return 'earthy';
  if (s.colourfulness <= r.soft.maxColourfulness && s.lightness >= r.soft.minLightness) return 'soft';
  return 'balanced';
}

/** Combine photo analyses (newest first is fine; every photo counts the same). */
export function summariseFeed(photos: PhotoAnalysis[], k = 5): Aesthetic | null {
  const ok = photos.filter((p) => p.colors.length);
  if (!ok.length) return null;
  const avg = (key: keyof PhotoStats) => round(ok.reduce((s, p) => s + p.stats[key], 0) / ok.length);
  const stats: PhotoStats = { lightness: avg('lightness'), contrast: avg('contrast'), colourfulness: avg('colourfulness'), warmth: avg('warmth') };
  const points = ok.flatMap((p) => p.colors.map((c) => ({ lab: hexToLab(c.hex), w: c.weight / ok.length })));
  const palette = kMeans(points, k).slice(0, k).map((s) => ({ hex: s.hex, weight: Math.round(s.weight * 1000) / 1000 }));
  const lightShare = ok.filter((p) => p.stats.lightness >= 55).length / ok.length;
  const mood = moodOf(stats);
  return {
    palette,
    stats,
    tone: lightShare >= 0.65 ? 'light' : lightShare <= 0.35 ? 'dark' : 'mixed',
    temperature: stats.warmth >= 8 ? 'warm' : stats.warmth <= -4 ? 'cool' : 'neutral',
    vividness: stats.colourfulness >= 28 ? 'vivid' : stats.colourfulness <= 14 ? 'muted' : 'balanced',
    mood,
    moodLabel: MOOD_LABELS[mood],
    photoCount: ok.length,
  };
}

// ---------------------------------------------------------------------------
// Feed look → brand colours
// ---------------------------------------------------------------------------

/** Change lightness until white text on the colour is readable (≥ 3:1, large text / buttons). */
function readableWithWhite(hex: string): string {
  let lab = hexToLab(hex);
  for (let i = 0; i < 30 && contrast(labToHex(lab), '#ffffff') < 3; i++) lab = [lab[0] - 3, lab[1], lab[2]];
  return labToHex(lab);
}

/**
 * Pick brand colours from a feed's palette:
 *  - primary: the most-used clearly colourful swatch (chroma ≥ 18), darkened if white text on it
 *    would not be readable; a feed with no colour gets its darkest swatch;
 *  - secondary: the next colourful swatch that looks different (ΔE ≥ 20), else a deeper primary;
 *  - accent: the most colourful remaining swatch that differs from both, else a lighter primary;
 *  - dark / light: the darkest / lightest swatch when dark or light enough, else a near-black /
 *    near-white tinted towards the primary.
 */
export function paletteToBrand(palette: Swatch[]): BrandColors | null {
  if (!palette.length) return null;
  const labs = palette.map((s) => ({ ...s, lab: hexToLab(s.hex) }));
  // The brand colour is the one that stands out in the feed, not merely the most common colourful
  // one: a feed of muted beige with a strong red reads as "red". Score = √share × colourfulness,
  // ignoring specks (under 4% of the pixels).
  const standout = (s: { weight: number; lab: Lab }) => Math.sqrt(s.weight) * chroma(s.lab);
  const colourful = labs.filter((s) => chroma(s.lab) >= 18 && s.weight >= 0.04).sort((a, b) => standout(b) - standout(a));
  const byL = [...labs].sort((a, b) => a.lab[0] - b.lab[0]);

  const primaryLab = (colourful[0] ?? byL[0]).lab;
  const primary = readableWithWhite(labToHex(primaryLab));
  const pLab = hexToLab(primary);

  const second = colourful.find((s) => deltaE(s.lab, primaryLab) >= 20);
  const secondary = second ? labToHex(second.lab) : labToHex([Math.max(12, pLab[0] - 18), pLab[1], pLab[2]]);

  const accentPick = [...colourful]
    .sort((a, b) => chroma(b.lab) - chroma(a.lab))
    .find((s) => deltaE(s.lab, primaryLab) >= 25 && deltaE(s.lab, hexToLab(secondary)) >= 20);
  const accent = accentPick ? labToHex(accentPick.lab) : labToHex([Math.min(80, pLab[0] + 25), pLab[1], pLab[2]]);

  const tintOf = (L: number, share: number): string => labToHex([L, pLab[1] * share, pLab[2] * share]);
  const dark = byL[0].lab[0] <= 22 ? labToHex(byL[0].lab) : tintOf(12, 0.15);
  const top = byL[byL.length - 1].lab;
  const light = top[0] >= 92 && chroma(top) <= 12 ? labToHex(top) : tintOf(97, 0.04);

  return { primary, secondary, accent, dark, light };
}
