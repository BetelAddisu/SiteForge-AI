/**
 * Social import: platform-neutral shapes. Every source (Instagram export, photo upload, and later
 * the Instagram/TikTok/Facebook APIs) turns its data into these, so the look analysis, photo
 * placement and "use it" steps never need to know where a photo came from.
 * PRD: docs/prd/06-social-import.md
 */

export const SOCIAL_PLATFORMS = ['instagram', 'tiktok', 'linkedin', 'facebook', 'upload'] as const;
export type SocialPlatform = (typeof SOCIAL_PLATFORMS)[number];

export const SOCIAL_METHODS = ['export', 'manual', 'login', 'discovery', 'oembed', 'captions'] as const;
export type SocialMethod = (typeof SOCIAL_METHODS)[number];

export type SocialLinkPlatform = 'instagram' | 'tiktok' | 'linkedin' | 'facebook';

/** What a source tells us about the account. Every field is optional: sources differ. */
export interface ImportedProfile {
  name?: string;
  username?: string;
  bio?: string;
  website?: string;
  email?: string;
  phone?: string;
  /** What the business offers (from a pasted list, or read from captions). */
  services?: string[];
  /** Links to the business's social profiles. */
  links?: Partial<Record<SocialLinkPlatform, string>>;
}

/** One photo as a source describes it (before it is stored). */
export interface ImportedMediaMeta {
  caption?: string;
  takenAt?: string; // ISO date
  permalink?: string;
}

/** A colour and how much of the picture (or feed) it covers (0–1). */
export interface Swatch {
  hex: string;
  weight: number;
}

/** Measurements of one photo, in CIELAB terms (lightness 0–100, chroma ≈ 0–130). */
export interface PhotoStats {
  /** Mean lightness L* (0 black – 100 white). */
  lightness: number;
  /** Standard deviation of L*: how much light/dark contrast the photo has. */
  contrast: number;
  /** Mean chroma C*: how colourful it is. */
  colourfulness: number;
  /** Mean of b* + 0.3·a*: positive = warm (yellow, orange, red), negative = cool (blue). */
  warmth: number;
}

export interface PhotoAnalysis {
  colors: Swatch[];
  stats: PhotoStats;
}

export const MOODS = ['airy', 'moody', 'vibrant', 'earthy', 'soft', 'monochrome', 'balanced'] as const;
export type Mood = (typeof MOODS)[number];

/** The look of a whole feed. */
export interface Aesthetic {
  palette: Swatch[];
  stats: PhotoStats;
  tone: 'light' | 'dark' | 'mixed';
  temperature: 'warm' | 'cool' | 'neutral';
  vividness: 'vivid' | 'muted' | 'balanced';
  mood: Mood;
  moodLabel: string;
  photoCount: number;
}

/** Brand colour roles, as the brand guide stores them. */
export interface BrandColors {
  primary: string;
  secondary: string;
  accent: string;
  dark: string;
  light: string;
}

/** What "Undo colours" puts back: the site's brand colours and the brand guide's own colours, as they were. */
export interface ColorSnapshot {
  brandColors: Partial<Record<'primary' | 'secondary' | 'accent' | 'text', string>> | null;
  guideColors: Partial<BrandColors> | null;
}
