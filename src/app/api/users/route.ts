import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth/server';

/**
 * Ensure the signed-in user has a profile row. Identity and email come from
 * the verified session only; the request body is ignored for both.
 */
export async function POST() {
  try {
    const auth = await requireUser();
    if (auth instanceof NextResponse) return auth;
    return NextResponse.json({ user: auth.appUser, isAdmin: auth.isAdmin });
  } catch (error) {
    console.error('Error creating user:', error);
    return NextResponse.json({ error: 'Failed to create user' }, { status: 500 });
  }
}
