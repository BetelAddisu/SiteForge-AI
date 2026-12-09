/**
 * Who may use SiteForge (pure functions, safe in middleware / edge runtime).
 *
 * The app is invite-only:
 * - Admins are listed by email in the ADMIN_EMAILS environment variable
 *   (comma separated). Set it in Vercel, never in code.
 * - Everyone else needs an invitation sent by an admin. Supabase marks invited
 *   accounts with `invited_at`; self-registered accounts don't have it.
 * - In every case the email must be confirmed (email_confirmed_at).
 * - ALLOWED_EMAILS (optional, comma separated) lets extra people in without an
 *   invitation email, e.g. the automated test account.
 */

export interface AccessUser {
  email?: string | null;
  invited_at?: string | null;
  /** Set by Supabase once the person proved they own the address. */
  email_confirmed_at?: string | null;
}

export function parseEmailList(value: string | undefined | null): string[] {
  if (!value) return [];
  return value
    .split(/[,;\s]+/)
    .map((e) => e.trim().toLowerCase())
    .filter((e) => e.length > 0);
}

function normalize(email: string | null | undefined): string {
  return (email ?? '').trim().toLowerCase();
}

export function isAdminEmail(
  email: string | null | undefined,
  adminList: string | undefined = process.env.ADMIN_EMAILS
): boolean {
  const e = normalize(email);
  return e.length > 0 && parseEmailList(adminList).includes(e);
}

export function hasAppAccess(
  user: AccessUser | null | undefined,
  env: { ADMIN_EMAILS?: string; ALLOWED_EMAILS?: string } = {
    ADMIN_EMAILS: process.env.ADMIN_EMAILS,
    ALLOWED_EMAILS: process.env.ALLOWED_EMAILS,
  }
): boolean {
  if (!user) return false;
  const e = normalize(user.email);
  if (!e) return false;
  // Lists match on the email text, so the address must be proven first;
  // otherwise anyone could register an admin's address and get in.
  if (!user.email_confirmed_at) return false;
  if (isAdminEmail(e, env.ADMIN_EMAILS)) return true;
  if (parseEmailList(env.ALLOWED_EMAILS).includes(e)) return true;
  return Boolean(user.invited_at);
}

/** Paths anyone may open without signing in. */
const PUBLIC_PAGES = ['/', '/login', '/signup', '/set-password'];

export function isPublicPath(pathname: string): boolean {
  if (PUBLIC_PAGES.includes(pathname)) return true;
  // Fonts/stylesheets for exact-copy previews: only URLs signed by the server work there.
  if (pathname === '/api/asset') return true;
  // Brand guideline share links (read-only, by secret token) and their uploaded fonts (signed URLs).
  if (pathname === '/api/brand-font' || /^\/(api\/)?share\/brand\/[\w-]{16,64}$/.test(pathname)) return true;
  return false;
}
