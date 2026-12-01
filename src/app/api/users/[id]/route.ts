import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireUser } from '@/lib/auth/server';

/** Users may only read and update their own profile. */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const auth = await requireUser();
    if (auth instanceof NextResponse) return auth;
    if (id !== auth.authUser.id) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }
    return NextResponse.json({ user: auth.appUser, isAdmin: auth.isAdmin });
  } catch (error) {
    console.error('Error fetching user:', error);
    return NextResponse.json({ error: 'Failed to fetch user' }, { status: 500 });
  }
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const auth = await requireUser();
    if (auth instanceof NextResponse) return auth;
    if (id !== auth.authUser.id) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }

    const body = await request.json().catch(() => null);
    const name = body?.name;
    if (name !== undefined && (typeof name !== 'string' || name.length > 200)) {
      return NextResponse.json({ error: 'Invalid name' }, { status: 400 });
    }
    // Email changes go through Supabase Auth (verified), not this endpoint.

    const user = await prisma.user.update({
      where: { supabaseId: id },
      data: { ...(name !== undefined && { name }) },
    });

    return NextResponse.json({ user });
  } catch (error) {
    console.error('Error updating user:', error);
    return NextResponse.json({ error: 'Failed to update user' }, { status: 500 });
  }
}
