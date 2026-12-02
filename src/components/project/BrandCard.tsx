'use client';

/** Logo + colours from the logo, for an existing project (applied without regenerating). */
import { useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { LogoPicker } from '@/components/brand/LogoPicker';
import type { LogoPalette } from '@/lib/brand/logo';

export function BrandCard({ projectId, logo, onDone }: { projectId: string; logo: string | null; onDone: () => void | Promise<void> }) {
  const [value, setValue] = useState<string | null>(logo);
  const [palette, setPalette] = useState<LogoPalette | null>(null);
  const [useColours, setUseColours] = useState(true);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const changed = value !== logo || Boolean(palette);

  const save = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch(`/api/projects/${projectId}/apply-brand`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ logo: value ?? null, ...(palette && useColours ? { colors: { primary: palette.primary, secondary: palette.secondary, accent: palette.accent, text: palette.text } } : {}) }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || `Error ${r.status}`);
      setMsg(`Saved.${j.logoApplied ? ' Your logo is now in the header.' : ''}${j.coloursApplied ? ` The site uses your logo colours${j.pagesRecoloured ? ` (also on ${j.pagesRecoloured} other page(s))` : ''}.` : ''} Check the Preview tab, then send the pages to WordPress again.`);
      setPalette(null);
      await onDone();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card data-testid="brand-card">
      <CardHeader>
        <CardTitle>Logo &amp; brand colours</CardTitle>
        <CardDescription>Upload your logo: it replaces the template&apos;s logo, and its colours can become your site&apos;s colours.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <LogoPicker value={value} palette={palette} onChange={(l) => { setValue(l?.dataUrl ?? null); setPalette(l?.palette ?? null); setMsg(null); }} />
        {palette && (
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={useColours} onChange={(e) => setUseColours(e.target.checked)} /> Use these colours for my site</label>
        )}
        {changed && <Button onClick={save} disabled={busy} data-testid="brand-save">{busy ? 'Saving…' : 'Apply to my site'}</Button>}
        {msg && <p className="text-sm text-muted-foreground" role="status">{msg}</p>}
      </CardContent>
    </Card>
  );
}
