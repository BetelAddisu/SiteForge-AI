/** Public, read-only brand guideline (share link). No login needed. */
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { prisma } from '@/lib/prisma';
import { brandPayload } from '@/lib/brand/server';
import { SharedBrand } from './SharedBrand';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Brand guidelines', robots: { index: false, follow: false } };

export default async function SharedBrandPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!/^[\w-]{16,64}$/.test(token)) notFound();
  const p = await prisma.project.findUnique({ where: { brandShareToken: token }, select: { businessName: true, brandColors: true, description: true, businessInfo: true, brand: true, logo: true } });
  if (!p) notFound();
  return <SharedBrand data={brandPayload(p)} />;
}
