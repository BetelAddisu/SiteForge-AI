/**
 * Server-side Supabase client factory.
 *
 * Uses @supabase/ssr with cookie storage so API routes and server components
 * can authenticate the current user from their session cookies.
 * Single source of truth — routes should import this instead of re-implementing
 * the cookie wiring locally.
 *
 * Usage:
 *   import { createServerSupabaseClient } from '@/lib/database/server-supabase';
 *   const supabase = await createServerSupabaseClient();
 *   const { data: { user }, error } = await supabase.auth.getUser();
 */

import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { cookies } from 'next/headers';

/**
 * Thrown when the server-side Supabase configuration is incomplete.
 * The message names the missing variables but never exposes their values,
 * so callers can surface a useful configuration error instead of an opaque
 * failure from createServerClient(undefined, undefined).
 */
export class SupabaseConfigError extends Error {
  constructor(missing: string[]) {
    super(
      `Supabase server configuration is missing. Required environment variables: ${missing.join(', ')}`
    );
    this.name = 'SupabaseConfigError';
  }
}

export async function createServerSupabaseClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!supabaseUrl || !supabaseAnonKey) {
    const missing: string[] = [];
    if (!supabaseUrl) missing.push('NEXT_PUBLIC_SUPABASE_URL');
    if (!supabaseAnonKey) missing.push('NEXT_PUBLIC_SUPABASE_ANON_KEY');
    throw new SupabaseConfigError(missing);
  }

  const cookieStore = await cookies();

  return createServerClient(
    supabaseUrl,
    supabaseAnonKey,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet: { name: string; value: string; options: CookieOptions }[]) {
          cookiesToSet.forEach(({ name, value, options }) => {
            try {
              cookieStore.set(name, value, options);
            } catch {
              // Ignore errors in read-only context
            }
          });
        },
      },
    }
  );
}
