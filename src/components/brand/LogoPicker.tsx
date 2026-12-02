'use client';

/**
 * Choose a logo: shown right away, resized in the browser (max 400 px, PNG),
 * and its main colours extracted into a palette. SVG is turned into PNG.
 */
import { useRef, useState } from 'react';
import { Upload, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { extractLogoColors, type LogoPalette } from '@/lib/brand/logo';

const MAX_BYTES = 5 * 1024 * 1024;

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { resolve(img); URL.revokeObjectURL(url); };
    img.onerror = () => { reject(new Error('This file could not be read as an image.')); URL.revokeObjectURL(url); };
    img.src = url;
  });
}

export async function processLogo(file: File): Promise<{ dataUrl: string; palette: LogoPalette }> {
  if (!/^image\/(png|jpeg|webp|svg\+xml|gif)$/.test(file.type)) throw new Error('Please choose a PNG, JPG, WebP or SVG file.');
  if (file.size > MAX_BYTES) throw new Error('The file is larger than 5 MB.');
  const img = await loadImage(file);
  const w0 = img.naturalWidth || 400, h0 = img.naturalHeight || 200;
  const scale = Math.min(1, 400 / Math.max(w0, h0));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w0 * scale));
  canvas.height = Math.max(1, Math.round(h0 * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Your browser could not process the image.');
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const palette = extractLogoColors(ctx.getImageData(0, 0, canvas.width, canvas.height).data);
  const dataUrl = canvas.toDataURL('image/png');
  if (dataUrl.length > 650_000) throw new Error('The logo is too detailed to store. Try a simpler PNG or SVG.');
  return { dataUrl, palette };
}

export function LogoPicker({ value, onChange, palette }: { value?: string | null; onChange: (logo: { dataUrl: string; palette: LogoPalette } | null) => void; palette?: LogoPalette | null }) {
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const pick = async (file?: File) => {
    if (!file) return;
    setBusy(true);
    setError(null);
    try { onChange(await processLogo(file)); } catch (e) { setError(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  };
  return (
    <div className="space-y-3" data-testid="logo-picker">
      <div
        className="rounded-lg border-2 border-dashed p-6 text-center"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => { e.preventDefault(); void pick(e.dataTransfer.files?.[0]); }}
      >
        {value ? (
          <div className="flex flex-col items-center gap-3">
            <img src={value} alt="Your logo" className="max-h-24 max-w-[16rem] object-contain" />
            <div className="flex gap-2">
              <Button type="button" size="sm" variant="secondary" onClick={() => input.current?.click()}>Change logo</Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => onChange(null)}><X className="mr-1 h-4 w-4" />Remove</Button>
            </div>
          </div>
        ) : (
          <>
            <Upload className="mx-auto h-10 w-10 text-muted-foreground" />
            <p className="mt-2 text-sm font-medium">Upload your logo</p>
            <p className="text-xs text-muted-foreground">PNG, JPG, WebP or SVG, up to 5 MB. Drop it here or choose a file.</p>
            <Button type="button" className="mt-3" variant="secondary" onClick={() => input.current?.click()} disabled={busy}>{busy ? 'Reading…' : 'Choose file'}</Button>
          </>
        )}
        <input ref={input} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" className="hidden" data-testid="logo-input" onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ''; }} />
      </div>
      {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
      {palette && value && (
        <div className="text-sm">
          <p className="mb-1 font-medium">Colours from your logo</p>
          <div className="flex gap-2">
            {(['primary', 'secondary', 'accent', 'text'] as const).map((k) => (
              <div key={k} className="text-center text-xs">
                <div className="h-8 w-12 rounded border" style={{ background: palette[k] }} title={palette[k]} />
                <span className="text-muted-foreground">{k === 'text' ? 'Text' : k[0].toUpperCase() + k.slice(1)}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
