import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth/server';
import { UnsafeUrlError } from '@/lib/security/safe-url';
import { WordPressClient, WordPressError } from '@/lib/wordpress';

/**
 * POST /api/integrations/wordpress/test { url, username, appPassword }
 * Checks the login, the user's rights and whether the SiteForge Connector
 * plugin is active, and explains what to fix in plain language.
 */
export async function POST(request: Request) {
  const auth = await requireUser();
  if (auth instanceof NextResponse) return auth;

  const body = await request.json().catch(() => null);
  const { url, username, appPassword } = body ?? {};
  if (typeof url !== 'string' || typeof username !== 'string' || typeof appPassword !== 'string' || !url || !username || !appPassword) {
    return NextResponse.json({ error: 'Missing required fields' }, { status: 400 });
  }

  try {
    const client = new WordPressClient({ siteUrl: url, username, appPassword });
    const me = await client.me();
    const connector = await client.connectorStatus();
    const warnings: string[] = [];
    if (!me.canEditPages) warnings.push('This user cannot edit pages. Give it the Editor role.');
    if (!connector) warnings.push('The SiteForge Connector plugin is not active yet. Download it from this page and install it to publish.');
    else if (!connector.elementor) warnings.push('Elementor is not active on this site.');
    return NextResponse.json({
      success: true,
      user: { name: me.name, username: me.username },
      connector: connector ? { version: connector.version, elementor: connector.elementor, elementorPro: connector.elementorPro } : null,
      warnings,
    });
  } catch (err) {
    if (err instanceof UnsafeUrlError) return NextResponse.json({ error: `That site address can't be used: ${err.message}` }, { status: 400 });
    if (err instanceof WordPressError) return NextResponse.json({ error: err.message, code: err.code }, { status: err.status === 404 ? 404 : 401 });
    console.error('WordPress connection test error:', err);
    return NextResponse.json({ error: 'Failed to connect to WordPress' }, { status: 500 });
  }
}
