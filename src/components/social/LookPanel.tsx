'use client';

/** The look of the ticked photos: palette, mood, and the brand colours it suggests. */
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { textOn } from '@/lib/brand/guide';
import type { Aesthetic, BrandColors } from '@/lib/social/types';

const ROLE_LABEL: Record<keyof BrandColors, string> = { primary: 'Main', secondary: 'Second', accent: 'Accent', dark: 'Dark', light: 'Light' };
const TONE: Record<Aesthetic['tone'], string> = { light: 'Mostly light', dark: 'Mostly dark', mixed: 'Light and dark' };
const TEMP: Record<Aesthetic['temperature'], string> = { warm: 'Warm', cool: 'Cool', neutral: 'Neutral' };
const VIVID: Record<Aesthetic['vividness'], string> = { vivid: 'Vivid colours', muted: 'Muted colours', balanced: 'Balanced colours' };

export function LookPanel({ look, brand, busy, onUseColors, canUndo, onUndo }: {
  look: Aesthetic;
  brand: BrandColors | null;
  busy: boolean;
  onUseColors: () => void;
  canUndo: boolean;
  onUndo: () => void;
}) {
  return (
    <div className="space-y-4" data-testid="social-look">
      <div>
        <p className="text-lg font-semibold" data-testid="social-mood">{look.moodLabel}</p>
        <div className="mt-1 flex flex-wrap gap-1.5 text-xs">
          {[TONE[look.tone], TEMP[look.temperature], VIVID[look.vividness], `${look.photoCount} photo${look.photoCount === 1 ? '' : 's'}`].map((t) => (
            <span key={t} className="rounded-full border px-2 py-0.5 text-muted-foreground">{t}</span>
          ))}
        </div>
      </div>
      <div>
        <p className="mb-1 text-sm font-medium">Colours in the photos</p>
        <div className="flex h-12 overflow-hidden rounded-md border" data-testid="social-palette">
          {look.palette.map((s) => (
            <div key={s.hex} className="flex items-end justify-start p-1 text-[10px] font-medium" style={{ background: s.hex, color: textOn(s.hex), flexGrow: Math.max(0.06, s.weight) }} title={`${s.hex} · ${Math.round(s.weight * 100)} %`}>
              {s.hex}
            </div>
          ))}
        </div>
      </div>
      {brand && (
        <div>
          <p className="mb-1 text-sm font-medium">Suggested brand colours</p>
          <div className="grid grid-cols-5 gap-2">
            {(Object.keys(ROLE_LABEL) as (keyof BrandColors)[]).map((k) => (
              <div key={k} className="overflow-hidden rounded-md border text-center text-xs">
                <div className="flex h-12 items-center justify-center font-semibold" style={{ background: brand[k], color: textOn(brand[k]) }}>Aa</div>
                <div className="px-1 py-1"><div className="font-medium">{ROLE_LABEL[k]}</div><div className="text-muted-foreground">{brand[k]}</div></div>
              </div>
            ))}
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button onClick={onUseColors} disabled={busy} data-testid="social-use-colors">{busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}Use these colours</Button>
            {canUndo && <Button variant="outline" onClick={onUndo} disabled={busy} data-testid="social-undo-colors">Undo colours</Button>}
          </div>
          <p className="mt-1 text-xs text-muted-foreground">They go into the Brand guide and, when the site is built, onto every page (the main colour is darkened if needed so white text on it stays readable).</p>
        </div>
      )}
    </div>
  );
}
