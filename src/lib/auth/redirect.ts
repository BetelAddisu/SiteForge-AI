/** Only follow ?next= when it resolves to this same site (no open redirect). */
export function safeNextPath(search: string, origin: string): string {
  const next = new URLSearchParams(search).get('next');
  if (!next) return '/dashboard';
  try {
    const u = new URL(next, origin);
    if (u.origin !== origin) return '/dashboard';
    return u.pathname + u.search + u.hash;
  } catch {
    return '/dashboard';
  }
}
