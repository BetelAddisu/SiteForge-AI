'use client';

import { BrandDeck, type FontFile } from '@/components/brand/deck/BrandDeck';
import type { BrandGuide } from '@/lib/brand/guide';

export function SharedBrand({ data }: { data: { brand: BrandGuide; logo: string | null; fontFiles: FontFile[] } }) {
  return (
    <main className="min-h-screen bg-slate-100 px-4 py-8">
      <div className="mx-auto max-w-5xl">
        <h1 className="mb-1 text-2xl font-bold text-slate-900">{data.brand.name}: brand guidelines</h1>
        <p className="mb-6 text-sm text-slate-600">Click a slide or press Present to view full screen.</p>
        <BrandDeck brand={data.brand} logo={data.logo} fontFiles={data.fontFiles} />
      </div>
    </main>
  );
}
