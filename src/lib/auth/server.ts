/**
 * Route-handler helpers: resolve the signed-in user and enforce access.
 *
 *   const auth = await requireUser();
 *   if (auth instanceof NextResponse) return auth;
 *   // auth.appUser, auth.authUser, auth.isAdmin
 */
import { NextResponse } from 'next/server';
import type { User as AppUser } from '@prisma/client';
import type { User as AuthUser } from '@supabase/supabase-js';
import { prisma } from '@/lib/prisma';
import { createServerSupabaseClient } from '@/lib/database/server-supabase';
import { hasAppAccess, isAdminEmail } from './access';

export interface AuthContext {
  authUser: AuthUser;
  appUser: AppUser;
  isAdmin: boolean;
}

export async function requireUser(): Promise<AuthContext | NextResponse> {
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.auth.getUser();
  const authUser = data?.user;
  if (error || !authUser) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (!hasAppAccess(authUser)) {
    return NextResponse.json(
      { error: 'SiteForge is invite-only. Ask an admin for an invitation.' },
      { status: 403 }
    );
  }

  // The email always comes from the verified session, never from a request body.
  const email = authUser.email ?? '';
  const appUser = await prisma.user.upsert({
    where: { supabaseId: authUser.id },
    update: {},
    create: {
      supabaseId: authUser.id,
      email,
      name: (authUser.user_metadata?.full_name as string | undefined) ?? null,
    },
  });

  return { authUser, appUser, isAdmin: isAdminEmail(email) };
}

export async function requireAdmin(): Promise<AuthContext | NextResponse> {
  const auth = await requireUser();
  if (auth instanceof NextResponse) return auth;
  if (!auth.isAdmin) {
    return NextResponse.json({ error: 'Admins only' }, { status: 403 });
  }
  return auth;
}
