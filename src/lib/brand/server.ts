/** Server helpers for brand guidelines: load a project's brand, signed font links. */
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Project } from '@prisma/client';
import { normalizeBrand, type BrandGuide } from './guide';

const secret = () => process.env.ENCRYPTION_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const sign = (key: string) => createHmac('sha256', `brand-font:${secret()}`).update(key).digest('base64url').slice(0, 32);

export function fontUrl(key: string): string {
  return `/api/brand-font?k=${encodeURIComponent(key)}&s=${sign(key)}`;
}

export function verifyFont(key: string, sig: string): boolean {
  if (!secret() || !sig) return false;
  const a = Buffer.from(sign(key)), b = Buffer.from(sig);
  return a.length === b.length && timingSafeEqual(a, b);
}

type BrandProject = Pick<Project, 'businessName' | 'brandColors' | 'description' | 'businessInfo' | 'brand'>;

export function brandOf(p: BrandProject): BrandGuide {
  const fonts = ((p.businessInfo as Record<string, unknown> | null)?.fonts ?? {}) as { heading?: string; body?: string };
  return normalizeBrand(p.brand, { businessName: p.businessName, brandColors: p.brandColors, description: p.description, fonts });
}

/** What the slides need: the brand, the logo, and links for uploaded fonts. */
export function brandPayload(p: BrandProject & { logo: string | null }) {
  const brand = brandOf(p);
  const fontFiles = [brand.fonts.heading, brand.fonts.body].filter((f) => f.source === 'upload' && f.key).map((f) => ({ family: f.family, url: fontUrl(f.key!), format: f.format }));
  return { brand, logo: p.logo, fontFiles };
}
