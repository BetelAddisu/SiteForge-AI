import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireUser } from '@/lib/auth/server';
import { saveWordPressConnection, EncryptionKeyMissingError } from '@/lib/wordpress';
import { UnsafeUrlError } from '@/lib/security/safe-url';

export async function POST(request: Request) {
  try {
    const auth = await requireUser();
    if (auth instanceof NextResponse) return auth;
    const appUser = auth.appUser;

    const body = await request.json();
    const { url, username, appPassword } = body;

    if (!url || !username || !appPassword) {
      return NextResponse.json({ error: 'Missing required fields' }, { status: 400 });
    }

    // Save using the same helper the publish path reads from, keyed by the
    // Prisma user id (the settings GET and publish route both look it up that way)
    await saveWordPressConnection(appUser.id, url, username, appPassword);

    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof UnsafeUrlError) {
      return NextResponse.json({ error: `That site address can't be used: ${error.message}` }, { status: 400 });
    }
    if (error instanceof EncryptionKeyMissingError) {
      console.error(error.message);
      return NextResponse.json({ error: 'Server is missing its encryption key; ask the admin to set ENCRYPTION_KEY.' }, { status: 503 });
    }
    console.error('Error saving WordPress connection:', error);
    return NextResponse.json({ error: 'Failed to save settings' }, { status: 500 });
  }
}
