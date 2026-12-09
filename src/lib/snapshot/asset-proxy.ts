/**
 * Exact-copy previews run in an isolated frame, where browsers refuse fonts
 * from other sites. Stylesheets and fonts are passed through /api/asset, but
 * only URLs signed by this server (so the route is not an open proxy).
 */
import { createHmac, timingSafeEqual } from 'node:crypto';

const secret = () => process.env.ENCRYPTION_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '';

export function signAsset(url: string): string {
  return createHmac('sha256', `asset:${secret()}`).update(url).digest('base64url').slice(0, 32);
}

export function verifyAsset(url: string, sig: string): boolean {
  if (!secret() || !sig) return false;
  const a = Buffer.from(signAsset(url));
  const b = Buffer.from(sig);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function assetUrl(url: string, origin = ''): string {
  return `${origin}/api/asset?u=${encodeURIComponent(url)}&s=${signAsset(url)}`;
}

export const FONT_OR_CSS = /\.(css|woff2?|ttf|otf|eot)(\?|#|$)/i;
