import { listProviders } from '@/lib/ai/router';
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireUser } from '@/lib/auth/server';

export async function GET() {
  try {
    const auth = await requireUser();
    if (auth instanceof NextResponse) return auth;
    const appUser = auth.appUser;

    // Get WordPress connection
    const wpConnection = await prisma.wordPressConnection.findUnique({
      where: { userId: appUser.id },
    });

    return NextResponse.json({
      settings: {
        wordpressUrl: wpConnection?.siteUrl || '',
        wordpressConnected: !!wpConnection,
      },
      apiKeys: {
        gemini: !!process.env.GEMINI_API_KEY,
          aiProviders: aiProviderSummary(),
        unsplash: !!process.env.UNSPLASH_ACCESS_KEY,
      },
    });
  } catch (error) {
    console.error('Error fetching settings:', error);
    return NextResponse.json({ error: 'Failed to fetch settings' }, { status: 500 });
  }
}

function aiProviderSummary() {
  return listProviders().map(({ id, label, configured, missing }) => ({ id, label, configured, missing }));
}
