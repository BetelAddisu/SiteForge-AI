'use client';

/**
 * Brand tab: choose a template, upload the logo and fonts, pick colours and
 * write the texts (or let AI suggest them). Changes save automatically and
 * the slides update live. "Use for my website" sends logo, colours and fonts
 * to the site; the share link shows a read-only copy.
 */
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, Globe, Link2, Loader2, Sparkles, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { LogoPicker } from '@/components/brand/LogoPicker';
import { BrandDeck, ScaledSlide, useLogoVersions, type FontFile } from '@/components/brand/deck/BrandDeck';
import { COLOR_ROLES } from '@/components/brand/deck/Slides';
import { tokens } from '@/components/brand/deck/tokens';
import { isHex, TEMPLATE_IDS, TEMPLATES, type BrandGuide, type FontRef, type TemplateId } from '@/lib/brand/guide';
import type { LogoPalette } from '@/lib/brand/logo';

const GOOGLE_FONTS = [
  'Inter', 'Plus Jakarta Sans', 'Outfit', 'Manrope', 'DM Sans', 'Poppins', 'Montserrat', 'Raleway', 'Open Sans', 'Lato', 'Nunito', 'Work Sans', 'Karla', 'Jost', 'Archivo', 'IBM Plex Sans', 'Space Grotesk', 'Source Sans 3',
  'Playfair Display', 'Lora', 'Merriweather', 'Source Serif 4', 'Fraunces', 'Cormorant Garamond', 'EB Garamond', 'Libre Baskerville', 'Crimson Pro', 'Bodoni Moda',
  'Archivo Black', 'Bebas Neue', 'Oswald', 'Anton', 'Righteous', 'Fredoka', 'Baloo 2', 'Caveat', 'Pacifico', 'Dancing Script', 'JetBrains Mono', 'Noto Sans Ethiopic', 'Noto Serif Ethiopic',
];

/** The value, once it has stopped changing for `ms` (e.g. while dragging a colour picker). */
function useSettled<T>(value: T, ms = 350): T {
  const [v, setV] = useState(value);
  useEffect(() => { const id = setTimeout(() => setV(value), ms); return () => clearTimeout(id); }, [value, ms]);
  return v;
}

interface Payload { brand: BrandGuide; logo: string | null; fontFiles: FontFile[]; shareToken?: string | null; siteReady?: boolean }

function FontField({ label, value, projectId, onChange, testId }: { label: string; value: FontRef; projectId: string; onChange: (f: FontRef, files?: FontFile) => void; testId: string }) {
  const [text, setText] = useState(value.family);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => setText(value.family), [value.family]);
  const commit = () => { const f = text.replace(/[^\w\s-]/g, '').trim(); if (f && (f !== value.family || value.source !== 'google')) onChange({ family: f, source: 'google' }); };
  const upload = async (f?: File) => {
    if (!f) return;
    setBusy(true); setErr(null);
    try {
      const fd = new FormData();
      fd.append('file', f);
      fd.append('family', f.name.replace(/\.(woff2?|ttf|otf)$/i, '').replace(/[-_]+/g, ' ').replace(/[^\w\s]/g, '').trim().slice(0, 60) || 'Brand font');
      const r = await fetch(`/api/projects/${projectId}/brand/font`, { method: 'POST', body: fd });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || `Error ${r.status}`);
      onChange(j.font, { family: j.font.family, url: j.url, format: j.font.format });
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); if (file.current) file.current.value = ''; }
  };
  return (
    <div className="space-y-1.5">
      <Label>{label}</Label>
      <div className="flex gap-2">
        <Input list="sf-google-fonts" value={text} onChange={(e) => setText(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') commit(); }} data-testid={testId} />
        <Button type="button" variant="outline" size="icon" title="Upload a font file (WOFF2, WOFF, TTF, OTF)" onClick={() => file.current?.click()} disabled={busy}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}</Button>
        <input ref={file} type="file" accept=".woff2,.woff,.ttf,.otf" className="hidden" onChange={(e) => void upload(e.target.files?.[0])} data-testid={`${testId}-file`} />
      </div>
      <p className="text-xs text-muted-foreground">{value.source === 'upload' ? 'Uploaded font (used in the guideline; the website keeps a Google font).' : 'Google font. Or upload your own file.'}</p>
      {err && <p className="text-xs text-destructive">{err}</p>}
    </div>
  );
}

export function BrandStudio({ projectId }: { projectId: string }) {
  const [data, setData] = useState<Payload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [palette, setPalette] = useState<LogoPalette | null>(null);
  const [valuesText, setValuesText] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiMsg, setAiMsg] = useState<string | null>(null);
  const [applyBusy, setApplyBusy] = useState(false);
  const [applyMsg, setApplyMsg] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const dirty = useRef(false);

  useEffect(() => {
    fetch(`/api/projects/${projectId}/brand`).then(async (r) => {
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || `Error ${r.status}`);
      setData(j);
      setValuesText(j.brand.texts.values.join(', '));
    }).catch((e) => setError(e instanceof Error ? e.message : String(e)));
  }, [projectId]);

  const brand = data?.brand;
  // Autosave a moment after the last change.
  useEffect(() => {
    if (!brand || !dirty.current) return;
    setSaveState('saving');
    const id = setTimeout(async () => {
      try {
        const r = await fetch(`/api/projects/${projectId}/brand`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ brand }) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error || `Error ${r.status}`);
        dirty.current = false;
        setData((d) => (d ? { ...d, fontFiles: j.fontFiles } : d));
        setSaveState('saved');
      } catch { setSaveState('error'); }
    }, 700);
    return () => clearTimeout(id);
  }, [brand, projectId]);

  const update = useCallback((fn: (b: BrandGuide) => BrandGuide) => {
    dirty.current = true;
    setData((d) => (d ? { ...d, brand: fn(d.brand) } : d));
  }, []);

  const setLogo = async (logo: string | null) => {
    setData((d) => (d ? { ...d, logo } : d));
    try {
      const r = await fetch(`/api/projects/${projectId}/brand`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ logo }) });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `Error ${r.status}`);
      setSaveState('saved');
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };

  const versions = useLogoVersions(data?.logo ?? null, useSettled(brand?.colors.primary ?? '#6d28d9'));
  // Slides and thumbnails redraw after typing, without slowing the inputs down.
  const shown = useDeferredValue(brand);

  const pickTemplate = (id: TemplateId) => update((b) => {
    const old = TEMPLATES[b.template].defaultFonts, next = TEMPLATES[id].defaultFonts;
    // Fonts follow the template unless the user chose their own.
    const keep = (f: FontRef, def: string, nd: string): FontRef => (f.source === 'google' && f.family === def ? { family: nd, source: 'google' } : f);
    return { ...b, template: id, fonts: { heading: keep(b.fonts.heading, old.heading, next.heading), body: keep(b.fonts.body, old.body, next.body) } };
  });

  const writeWithAi = async () => {
    setAiBusy(true); setAiMsg(null);
    try {
      const r = await fetch(`/api/projects/${projectId}/brand/ai`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({}) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || `Error ${r.status}`);
      update((b) => ({ ...b, tagline: j.tagline || b.tagline, texts: { ...b.texts, mission: j.mission || b.texts.mission, values: j.values?.length ? j.values : b.texts.values, tone: j.tone || b.texts.tone } }));
      if (j.values?.length) setValuesText(j.values.join(', '));
      setAiMsg('Suggestions added. Change anything you like.');
    } catch (e) { setAiMsg(e instanceof Error ? e.message : String(e)); } finally { setAiBusy(false); }
  };

  const useForWebsite = async () => {
    if (!brand) return;
    setApplyBusy(true); setApplyMsg(null);
    try {
      const fonts = Object.fromEntries((['heading', 'body'] as const).map((k) => [k, brand.fonts[k].family]));
      const r = await fetch(`/api/projects/${projectId}/apply-brand`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ...(data?.logo ? { logo: data.logo } : {}), colors: { primary: brand.colors.primary, secondary: brand.colors.secondary, accent: brand.colors.accent, text: brand.colors.dark }, fonts }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || `Error ${r.status}`);
      const uploaded = (['heading', 'body'] as const).some((k) => brand.fonts[k].source === 'upload');
      setApplyMsg(`Done. ${data?.siteReady ? 'Your site now uses this logo, these colours and fonts. Check the Preview tab, then send the pages to WordPress again.' : 'They will be used when you build the site.'}${uploaded ? ' Uploaded fonts are used too: the preview loads them, and WordPress gets the font files when you send the pages (needs SiteForge Connector 1.5).' : ''}`);
    } catch (e) { setApplyMsg(e instanceof Error ? e.message : String(e)); } finally { setApplyBusy(false); }
  };

  const setShare = async (enabled: boolean) => {
    const r = await fetch(`/api/projects/${projectId}/brand/share`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ enabled }) });
    const j = await r.json().catch(() => ({}));
    if (r.ok) setData((d) => (d ? { ...d, shareToken: j.shareToken ?? null } : d));
  };
  const shareUrl = data?.shareToken && typeof window !== 'undefined' ? `${window.location.origin}/share/brand/${data.shareToken}` : null;

  const thumbs = useMemo(() => (shown ? TEMPLATE_IDS.map((id) => {
    const b2 = { ...shown, template: id };
    return { id, ctx: { b: b2, t: tokens(b2), logos: versions.logos, icons: versions.icons } };
  }) : []), [shown, versions]);

  if (error && !data) return <p className="text-sm text-destructive">{error}</p>;
  if (!data || !brand) return <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Loading brand…</div>;

  return (
    <div className="grid gap-6 lg:grid-cols-[380px_minmax(0,1fr)]" data-testid="brand-studio">
      <datalist id="sf-google-fonts">{GOOGLE_FONTS.map((f) => <option key={f} value={f} />)}</datalist>
      <div className="space-y-4">
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span>Changes save automatically.</span>
          <span data-testid="brand-save-state">{saveState === 'saving' ? 'Saving…' : saveState === 'saved' ? 'Saved' : saveState === 'error' ? 'Not saved: check your connection' : ''}</span>
        </div>

        <Card>
          <CardHeader className="pb-3"><CardTitle className="text-base">1. Template</CardTitle><CardDescription>{TEMPLATES[brand.template].description}</CardDescription></CardHeader>
          <CardContent>
            <div className="grid grid-cols-2 gap-2.5" data-testid="brand-templates">
              {thumbs.map(({ id, ctx }) => (
                <button key={id} type="button" onClick={() => pickTemplate(id)} data-testid={`brand-template-${id}`} aria-pressed={brand.template === id}
                  className={`overflow-hidden rounded-md text-left ring-offset-2 transition ${brand.template === id ? 'ring-2 ring-primary' : 'ring-1 ring-black/10 hover:ring-primary/50'}`}>
                  <ScaledSlide ctx={ctx} index={0} width={162} />
                  <div className="flex items-center justify-between bg-background px-2 py-1 text-xs font-medium">{TEMPLATES[id].name}{brand.template === id && <Check className="h-3.5 w-3.5 text-primary" />}</div>
                </button>
              ))}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3"><CardTitle className="text-base">2. Logo</CardTitle><CardDescription>We make the white, black and one-colour versions, icons and mock-ups for you.</CardDescription></CardHeader>
          <CardContent className="space-y-3">
            <LogoPicker value={data.logo} palette={palette} onChange={(l) => { setPalette(l?.palette ?? null); void setLogo(l?.dataUrl ?? null); }} />
            {palette && (
              <Button type="button" variant="outline" size="sm" onClick={() => { update((b) => ({ ...b, colors: { ...b.colors, primary: palette.primary, secondary: palette.secondary, accent: palette.accent, dark: isHex(palette.text) ? palette.text : b.colors.dark } })); setPalette(null); }} data-testid="brand-use-logo-colours">Use the logo&apos;s colours</Button>
            )}
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={brand.logoOnDark === 'white'} onChange={(e) => update((b) => ({ ...b, logoOnDark: e.target.checked ? 'white' : 'original' }))} />
              Use a white logo on dark backgrounds
            </label>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3"><CardTitle className="text-base">3. Name &amp; colours</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            <div className="space-y-1.5"><Label htmlFor="bn">Brand name</Label><Input id="bn" value={brand.name} onChange={(e) => update((b) => ({ ...b, name: e.target.value }))} data-testid="brand-name" /></div>
            <div className="space-y-1.5"><Label htmlFor="bt">Tagline</Label><Input id="bt" value={brand.tagline} onChange={(e) => update((b) => ({ ...b, tagline: e.target.value }))} data-testid="brand-tagline" /></div>
            <div className="grid grid-cols-1 gap-2">
              {COLOR_ROLES.map(({ k, name }) => (
                <div key={k} className="flex items-center gap-2">
                  <input type="color" value={brand.colors[k]} onChange={(e) => update((b) => ({ ...b, colors: { ...b.colors, [k]: e.target.value } }))} className="h-9 w-11 cursor-pointer rounded border bg-transparent p-0.5" aria-label={`${name} colour`} data-testid={`brand-colour-${k}`} />
                  <span className="w-20 text-sm">{name}</span>
                  <Input className="h-9 font-mono text-xs" defaultValue={brand.colors[k]} key={brand.colors[k]} onBlur={(e) => { const v = e.target.value.trim(); const hex = v.startsWith('#') ? v : `#${v}`; if (isHex(hex)) update((b) => ({ ...b, colors: { ...b.colors, [k]: hex.toLowerCase() } })); }} />
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3"><CardTitle className="text-base">4. Fonts</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            <FontField label="Headings" testId="brand-font-heading" value={brand.fonts.heading} projectId={projectId} onChange={(f, file) => { if (file) setData((d) => (d ? { ...d, fontFiles: [...d.fontFiles, file] } : d)); update((b) => ({ ...b, fonts: { ...b.fonts, heading: f } })); }} />
            <FontField label="Body text" testId="brand-font-body" value={brand.fonts.body} projectId={projectId} onChange={(f, file) => { if (file) setData((d) => (d ? { ...d, fontFiles: [...d.fontFiles, file] } : d)); update((b) => ({ ...b, fonts: { ...b.fonts, body: f } })); }} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3"><CardTitle className="text-base">5. Words</CardTitle><CardDescription>Write them yourself or let AI suggest them.</CardDescription></CardHeader>
          <CardContent className="space-y-3">
            <Button type="button" variant="outline" size="sm" onClick={writeWithAi} disabled={aiBusy} data-testid="brand-ai">{aiBusy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Sparkles className="mr-1.5 h-4 w-4" />}Write with AI</Button>
            {aiMsg && <p className="text-xs text-muted-foreground">{aiMsg}</p>}
            <div className="space-y-1.5"><Label htmlFor="bm">Mission</Label><Textarea id="bm" rows={3} value={brand.texts.mission} onChange={(e) => update((b) => ({ ...b, texts: { ...b.texts, mission: e.target.value } }))} /></div>
            <div className="space-y-1.5"><Label htmlFor="bv">Values (separate with commas)</Label><Input id="bv" value={valuesText} onChange={(e) => { setValuesText(e.target.value); const vals = e.target.value.split(',').map((v) => v.trim()).filter(Boolean).slice(0, 6); update((b) => ({ ...b, texts: { ...b.texts, values: vals } })); }} /></div>
            <div className="space-y-1.5"><Label htmlFor="bto">Tone of voice</Label><Textarea id="bto" rows={2} value={brand.texts.tone} onChange={(e) => update((b) => ({ ...b, texts: { ...b.texts, tone: e.target.value } }))} /></div>
            <div className="space-y-1.5"><Label htmlFor="bc">Contact line</Label><Input id="bc" value={brand.texts.contact} onChange={(e) => update((b) => ({ ...b, texts: { ...b.texts, contact: e.target.value } }))} placeholder="hello@yourbrand.com · +251 …" /></div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3"><CardTitle className="text-base">6. Use &amp; share</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            <Button type="button" onClick={useForWebsite} disabled={applyBusy} className="w-full" data-testid="brand-apply">{applyBusy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Globe className="mr-1.5 h-4 w-4" />}Use for my website</Button>
            {applyMsg && <p className="text-xs text-muted-foreground" role="status">{applyMsg}</p>}
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={Boolean(data.shareToken)} onChange={(e) => void setShare(e.target.checked)} data-testid="brand-share" />
              <Link2 className="h-4 w-4" /> Share a read-only link
            </label>
            {shareUrl && (
              <div className="space-y-1.5">
                <div className="flex gap-2">
                  <Input readOnly value={shareUrl} className="h-9 text-xs" data-testid="brand-share-url" onFocus={(e) => e.target.select()} />
                  <Button type="button" variant="outline" size="icon" onClick={() => { void navigator.clipboard?.writeText(shareUrl); setCopied(true); setTimeout(() => setCopied(false), 1500); }} title="Copy link">{copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}</Button>
                </div>
                <p className="text-xs text-muted-foreground">Anyone with the link can view the slides. Untick to stop sharing. Note: while the app runs on a vercel.app address with Vercel login, people outside your team can&apos;t open it yet.</p>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="min-w-0">
        <BrandDeck brand={shown ?? brand} logo={data.logo} fontFiles={data.fontFiles} versions={versions} />
      </div>
    </div>
  );
}
