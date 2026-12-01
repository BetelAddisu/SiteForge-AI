import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth/server';
import { safeFetch, UnsafeUrlError } from '@/lib/security/safe-url';

export async function POST(request: Request) {
  try {
    const auth = await requireUser();
    if (auth instanceof NextResponse) return auth;

    const body = await request.json().catch(() => null);
    const { url, username, appPassword } = body ?? {};

    if (typeof url !== 'string' || typeof username !== 'string' || typeof appPassword !== 'string' || !url || !username || !appPassword) {
      return NextResponse.json({ error: 'Missing required fields' }, { status: 400 });
    }

    const base = url.trim().replace(/\/+$/, '');
    let response: Response;
    try {
      response = await safeFetch(`${base}/wp-json/wp/v2/users/me`, {
        headers: {
          Authorization: `Basic ${Buffer.from(`${username}:${appPassword}`).toString('base64')}`,
          'Content-Type': 'application/json',
        },
      });
    } catch (err) {
      if (err instanceof UnsafeUrlError) {
        return NextResponse.json({ error: `That site address can't be used: ${err.message}` }, { status: 400 });
      }
      throw err;
    }

    if (response.ok) {
      const data = await response.json().catch(() => ({}));
      return NextResponse.json({
        success: true,
        user: { name: data.name, email: data.email },
      });
    }
    return NextResponse.json(
      { error: 'Failed to connect to WordPress. Check your credentials.' },
      { status: 401 }
    );
  } catch (error) {
    console.error('WordPress connection test error:', error);
    return NextResponse.json({ error: 'Failed to connect to WordPress' }, { status: 500 });
  }
}
