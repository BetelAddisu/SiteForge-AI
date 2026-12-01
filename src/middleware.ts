/**
 * Global gate: every page and API route needs a signed-in user with access
 * (admin, invited, or allow-listed). Route handlers still check ownership and
 * admin rights themselves; this is the first line of defence.
 */
import { NextResponse, type NextRequest } from 'next/server';
import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { hasAppAccess, isPublicPath } from '@/lib/auth/access';

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const isApi = pathname.startsWith('/api/');

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) {
    // Misconfigured deployment: fail closed for anything non-public.
    if (isPublicPath(pathname)) return NextResponse.next();
    return isApi
      ? NextResponse.json({ error: 'Server is not configured' }, { status: 503 })
      : new NextResponse('Server is not configured', { status: 503 });
  }

  let response = NextResponse.next({ request });
  const supabase = createServerClient(url, key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet: { name: string; value: string; options: CookieOptions }[]) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });

  // Refreshes the session cookie when needed.
  const { data } = await supabase.auth.getUser();
  const user = data?.user ?? null;

  if (isPublicPath(pathname)) return response;

  // Keep any refreshed session cookies on the responses we build ourselves.
  const withCookies = (res: NextResponse) => {
    response.cookies.getAll().forEach((c) => res.cookies.set(c));
    return res;
  };

  if (!user) {
    if (isApi) return withCookies(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }));
    const login = request.nextUrl.clone();
    login.pathname = '/login';
    login.search = `?next=${encodeURIComponent(pathname + new URL(request.url).search)}`;
    return withCookies(NextResponse.redirect(login));
  }

  if (!hasAppAccess(user)) {
    if (isApi) {
      return withCookies(
        NextResponse.json({ error: 'SiteForge is invite-only. Ask an admin for an invitation.' }, { status: 403 })
      );
    }
    const login = request.nextUrl.clone();
    login.pathname = '/login';
    login.search = '?error=invite-only';
    return withCookies(NextResponse.redirect(login));
  }

  return response;
}

export const config = {
  // Every API route (whatever it ends in), plus every page except Next.js
  // internals and static files.
  matcher: [
    '/api/:path*',
    '/((?!api/|_next/static|_next/image|favicon.ico|.*\\.(?:png|jpg|jpeg|gif|svg|webp|ico|css|js|woff2?)$).*)',
  ],
};
