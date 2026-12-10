'use client';

/**
 * Social tab (PRD 06, step 14a): bring in a client's photos (Instagram export or plain upload),
 * see the look of the feed, and use the photos, colours and profile texts on the website and in
 * the brand guide. Each action is separate and explicit; nothing is applied automatically.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { ImagePlus, Instagram, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { openInstagramExport, ExportError, type OpenedExport } from '@/lib/social/sources/instagram-export';
import { uploadPhotos, type UploadItem, type UploadOutcome } from '@/lib/social/browser-upload';
import type { ColorSnapshot } from '@/lib/social/types';
import type { ValueChange } from '@/lib/social/undo';
import type { DetailChange } from '@/lib/social/apply';
import { SOCIAL_LIMITS } from '@/lib/social/limits';
import { ExportPicker } from './ExportPicker';
import { PhotoGrid } from './PhotoGrid';
import { LookPanel } from './LookPanel';
import { DetailsPanel } from './DetailsPanel';
import { PastePanel } from './PastePanel';
import type { ImportedProfile, SocialLinkPlatform } from '@/lib/social/types';
import { api, json, type SocialOverview } from './types';

const MAX_UPLOAD_AT_ONCE = SOCIAL_LIMITS.maxPhotosPerSource;

function summary(results: UploadOutcome[]): string {
  const added = results.filter((r) => r.ok && !r.duplicate).length;
  const dup = results.filter((r) => r.duplicate).length;
  const failed = results.filter((r) => !r.ok);
  const parts = [`${added} photo${added === 1 ? '' : 's'} added`];
  if (dup) parts.push(`${dup} already there`);
  if (failed.length) parts.push(`${failed.length} not added (${[...new Set(failed.map((f) => f.error))].slice(0, 2).join('; ')})`);
  return `${parts.join(', ')}.`;
}

export function SocialStudio({ projectId, onSiteChanged }: { projectId: string; onSiteChanged?: () => void | Promise<void> }) {
  const [data, setData] = useState<SocialOverview | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [rights, setRights] = useState(false);
  const [opened, setOpened] = useState<OpenedExport | null>(null);
  /** New key per opened export, so the picker starts fresh (its ticks belong to one export). */
  const [openedKey, setOpenedKey] = useState(0);
  const [replaceOwn, setReplaceOwn] = useState(false);
  const [busy, setBusy] = useState<null | 'open' | 'upload' | 'photos' | 'colors' | 'texts' | 'grid' | 'captions'>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [msg, setMsg] = useState<{ text: string; error?: boolean } | null>(null);
  const [previousColors, setPreviousColors] = useState<ColorSnapshot | null>(null);
  /** What each "Use photos" / "Save details" changed, newest last: Undo takes back the newest one. */
  const [photoChanges, setPhotoChanges] = useState<ValueChange[][]>([]);
  const [detailChanges, setDetailChanges] = useState<DetailChange[][]>([]);
  const zipInput = useRef<HTMLInputElement>(null);
  const photoInput = useRef<HTMLInputElement>(null);
  const base = `/api/projects/${projectId}/social`;

  // Only the newest load() may set the data (a slow older response must not undo a newer one).
  const loadSeq = useRef(0);
  const load = useCallback(async () => {
    const seq = ++loadSeq.current;
    try {
      const fresh = await api<SocialOverview>(base);
      if (seq !== loadSeq.current) return;
      setData(fresh);
      setLoadError(null);
    } catch (e) {
      if (seq === loadSeq.current) setLoadError(e instanceof Error ? e.message : String(e));
    }
  }, [base]);
  useEffect(() => { void load(); }, [load]);

  const run = async (kind: NonNullable<typeof busy>, fn: () => Promise<string | void>) => {
    setBusy(kind);
    setMsg(null);
    try {
      const text = await fn();
      if (text) setMsg({ text });
    } catch (e) {
      setMsg({ text: e instanceof Error ? e.message : String(e), error: true });
    } finally {
      setBusy(null);
      setProgress(null);
    }
  };

  const importItems = async (source: { platform: string; method: string; handle?: string; profile?: OpenedExport['profile'] }, items: UploadItem[]) => {
    const { source: created } = await api<{ source: { id: string } }>(`${base}/sources`, json('POST', { ...source, rightsConfirmed: true }));
    setProgress({ done: 0, total: items.length });
    const results = await uploadPhotos(projectId, created.id, items, (done, total) => setProgress({ done, total }));
    // Nothing new (all already there, or all failed): don't keep an empty import in the list.
    if (!results.some((r) => r.ok && !r.duplicate)) await api(`${base}/sources/${created.id}`, { method: 'DELETE' }).catch(() => undefined);
    await load();
    return summary(results);
  };

  const openZip = (files: FileList | null) => {
    const list = Array.from(files ?? []);
    if (!list.length) return;
    void run('open', async () => {
      try {
        setOpened(await openInstagramExport(list));
        setOpenedKey((k) => k + 1);
      } catch (e) {
        throw e instanceof ExportError ? e : new Error('This ZIP could not be read.');
      } finally {
        if (zipInput.current) zipInput.current.value = '';
      }
    });
  };

  const importExport = (photos: OpenedExport['photos']) => {
    if (!opened) return;
    const profile = Object.fromEntries(Object.entries(opened.profile).filter(([, v]) => v));
    void run('upload', async () => {
      const text = await importItems(
        { platform: 'instagram', method: 'export', ...(opened.profile.username && /^[\w.]{1,40}$/.test(opened.profile.username) ? { handle: opened.profile.username } : {}), profile },
        photos.map((p) => ({ name: p.path.split('/').pop() ?? 'photo', meta: p.meta, load: p.load })),
      );
      setOpened(null);
      return text;
    });
  };

  const uploadFiles = (files: FileList | null) => {
    const list = Array.from(files ?? []).slice(0, MAX_UPLOAD_AT_ONCE);
    if (photoInput.current) photoInput.current.value = '';
    if (!list.length) return;
    void run('upload', () => importItems({ platform: 'upload', method: 'manual' }, list.map((f) => ({ name: f.name, meta: {}, load: async () => f }))));
  };

  /** Pasted profile text → an import without photos; its details appear under "Business details". */
  const addPasted = async (platform: SocialLinkPlatform, profile: ImportedProfile): Promise<boolean> => {
    let ok = false;
    await run('texts', async () => {
      await api(`${base}/sources`, json('POST', { platform, method: 'manual', profile, rightsConfirmed: true }));
      await load();
      ok = true;
      return 'Text read. Tick the details to use under “Business details from the profile”.';
    });
    return ok;
  };

  const setSelected = (changes: Record<string, boolean>) => {
    if (!data) return;
    // Show the change at once; the look is recomputed by the server.
    setData({ ...data, photos: data.photos.map((p) => (p.id in changes ? { ...p, selected: changes[p.id] } : p)) });
    void run('grid', async () => { await api(`${base}/photos`, json('PATCH', { selected: changes })); await load(); });
  };

  const deleteSource = (id: string) => {
    if (!window.confirm('Delete this import and its photos? Photos already placed on the site will show as grey boxes until you use other photos.')) return;
    void run('grid', async () => { await api(`${base}/sources/${id}`, { method: 'DELETE' }); await load(); return 'Import deleted.'; });
  };

  const readCaptions = () => run('captions', async () => {
    const r = await api<{ services: number; about: boolean }>(`${base}/captions`, json('POST', {}));
    await load();
    const found = [r.services ? `${r.services} service${r.services === 1 ? '' : 's'}` : '', r.about ? 'a short about text' : ''].filter(Boolean).join(' and ');
    return `Found ${found}. Tick what to use under “Business details from the profile”.`;
  });

  const removeText = (id: string) => void run('texts', async () => { await api(`${base}/sources/${id}`, { method: 'DELETE' }); await load(); return 'Removed (details already saved stay).'; });

  const applyPhotos = () => run('photos', async () => {
    const r = await api<{ replaced: number; photos: number; changes: ValueChange[] }>(`${base}/apply`, json('POST', { what: 'photos', replaceOwn }));
    if (r.changes?.length) setPhotoChanges((stack) => [...stack, r.changes]);
    await onSiteChanged?.();
    return r.replaced
      ? `${r.replaced} picture${r.replaced === 1 ? '' : 's'} on the site now show the client's photos (best photos first; logos, icons, header and footer unchanged). Check the Preview tab; any photo can be changed in the editor.`
      : replaceOwn
        ? 'No pictures were found to replace. Photos can still be set one by one in the editor.'
        : 'No template demo or stock pictures were found to replace. Tick "Also replace pictures I added myself" to replace those too, or set photos one by one in the editor.';
  });

  const applyColors = () => run('colors', async () => {
    const r = await api<{ siteUpdated: boolean; previous: ColorSnapshot }>(`${base}/apply`, json('POST', { what: 'colors' }));
    setPreviousColors(r.previous);
    await onSiteChanged?.();
    return r.siteUpdated ? 'The brand guide and the website now use the colours from the photos.' : 'The brand guide now uses the colours from the photos (the website will use them once it is built).';
  });

  const undoPhotos = () => photoChanges.length > 0 && run('photos', async () => {
    const last = photoChanges[photoChanges.length - 1];
    const r = await api<{ undone: number; skipped: number }>(`${base}/apply`, json('POST', { what: 'restore-photos', changes: last }));
    setPhotoChanges((stack) => stack.slice(0, -1));
    await onSiteChanged?.();
    const what = photoChanges.length > 1 ? 'as they were before the last “Use these photos”' : 'as they were';
    return r.skipped ? `${r.undone} picture${r.undone === 1 ? '' : 's'} put back ${what}. ${r.skipped} changed since ${r.skipped === 1 ? 'was' : 'were'} kept.` : `Pictures put back ${what}.`;
  });

  const undoColors = () => previousColors && run('colors', async () => {
    await api(`${base}/apply`, json('POST', { what: 'restore-colors', previous: previousColors }));
    setPreviousColors(null);
    await onSiteChanged?.();
    return 'Colours restored.';
  });

  const saveDetails = (accepted: { field: string; value: string }[]) => run('texts', async () => {
    const r = await api<{ changes: DetailChange[] }>(`${base}/apply`, json('POST', { what: 'texts', accepted }));
    if (r.changes?.length) setDetailChanges((stack) => [...stack, r.changes]);
    await load();
    await onSiteChanged?.();
    return 'Business details saved.';
  });

  const undoDetails = () => detailChanges.length > 0 && run('texts', async () => {
    const r = await api<{ restored: number; skipped: number }>(`${base}/apply`, json('POST', { what: 'restore-texts', changes: detailChanges[detailChanges.length - 1] }));
    setDetailChanges((stack) => stack.slice(0, -1));
    await load();
    await onSiteChanged?.();
    return r.skipped ? `Details put back. ${r.skipped} edited since ${r.skipped === 1 ? 'was' : 'were'} kept.` : 'Business details put back as they were.';
  });

  if (loadError) return <Card><CardContent className="py-6 text-sm text-destructive">{loadError}</CardContent></Card>;
  if (!data) return <Card><CardContent className="flex items-center gap-2 py-6 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Loading…</CardContent></Card>;

  const working = busy === 'open' || busy === 'upload';
  /** Imports made from pasted text (no photos): listed with the details so they can be removed. */
  const textOnly = data.sources.filter((src) => (src.method === 'manual' || src.method === 'captions') && src.platform !== 'upload' && src.photoCount === 0);
  return (
    <div className="space-y-4" data-testid="social-studio">
      <Card>
        <CardHeader>
          <CardTitle>Bring in the client&apos;s social media</CardTitle>
          <CardDescription>Their own photos replace the template&apos;s demo pictures, the colours of their feed can become the brand colours, and their bio and contact details fill the business details.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-1" checked={rights} onChange={(e) => setRights(e.target.checked)} data-testid="social-rights" />
            <span>The client agreed that their photos and texts are used for their website.</span>
          </label>
          <div className="grid gap-3 md:grid-cols-2">
            <div className="space-y-2 rounded-lg border p-3">
              <div className="flex items-center gap-2 font-medium"><Instagram className="h-4 w-4" /> Instagram export or a ZIP of photos</div>
              <p className="text-xs text-muted-foreground">
                Fastest: any ZIP of the client&apos;s photos, for example from a bulk downloader. Most complete (also captions and profile details): the client opens Instagram → Accounts Center → Your information and permissions → Download your information, chooses JSON, and sends you the ZIP (big accounts get several ZIPs: choose them all together). It is opened here in your browser: private messages are never uploaded.
              </p>
              <Button variant="outline" disabled={!rights || working} onClick={() => zipInput.current?.click()} data-testid="social-zip-button">
                {busy === 'open' ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}Choose the ZIP
              </Button>
              <input ref={zipInput} type="file" accept=".zip,application/zip" multiple className="hidden" onChange={(e) => openZip(e.target.files)} data-testid="social-zip" />
            </div>
            <div className="space-y-2 rounded-lg border p-3">
              <div className="flex items-center gap-2 font-medium"><ImagePlus className="h-4 w-4" /> Photos</div>
              <p className="text-xs text-muted-foreground">Any photos from the client: downloaded from Instagram, TikTok covers, LinkedIn or Facebook pictures, or straight from their phone (JPG, PNG or WebP; up to {MAX_UPLOAD_AT_ONCE} at once).</p>
              <Button variant="outline" disabled={!rights || working} onClick={() => photoInput.current?.click()} data-testid="social-photos-button">
                {busy === 'upload' && !opened ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                {busy === 'upload' && !opened && progress ? `Uploading ${progress.done} of ${progress.total}…` : 'Choose photos'}
              </Button>
              <input ref={photoInput} type="file" accept="image/jpeg,image/png,image/webp" multiple className="hidden" onChange={(e) => uploadFiles(e.target.files)} data-testid="social-files" />
            </div>
          </div>
          <PastePanel disabled={!rights || busy !== null} onAdd={addPasted} />
          {!rights && <p className="text-xs text-muted-foreground">Tick the box above to import.</p>}
          <p className="text-xs text-muted-foreground">Coming later: connect a client&apos;s Instagram business account directly, or type an @handle.</p>
          {opened && <ExportPicker key={openedKey} opened={opened} busy={busy === 'upload'} progress={progress} onImport={importExport} onCancel={() => setOpened(null)} />}
          {msg && <p className={`text-sm ${msg.error ? 'text-destructive' : 'text-muted-foreground'}`} role="status" data-testid="social-message">{msg.text}</p>}
        </CardContent>
      </Card>

      {data.photos.length > 0 && (
        <>
          <Card>
            <CardHeader>
              <CardTitle>Client photos</CardTitle>
              <CardDescription>Ticked photos are used on the website and for the look below. Click a photo to tick or untick it.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <PhotoGrid
                projectId={projectId}
                sources={data.sources}
                photos={data.photos}
                busy={busy !== null}
                onToggle={(id, selected) => setSelected({ [id]: selected })}
                onSetAll={(selected) => setSelected(Object.fromEntries(data.photos.map((p) => [p.id, selected])))}
                onDeleteSource={deleteSource}
              />
              <div className="flex flex-wrap items-center gap-2 border-t pt-4">
                <Button onClick={() => void applyPhotos()} disabled={busy !== null || !data.siteReady || !data.photos.some((p) => p.selected)} data-testid="social-use-photos">
                  {busy === 'photos' ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}Use these photos on my site
                </Button>
                {photoChanges.length > 0 && <Button variant="outline" onClick={() => void undoPhotos()} disabled={busy !== null} data-testid="social-undo-photos">Undo</Button>}
                {data.siteReady && (
                  <label className="flex items-center gap-2 text-xs text-muted-foreground">
                    <input type="checkbox" checked={replaceOwn} onChange={(e) => setReplaceOwn(e.target.checked)} data-testid="social-replace-own" />
                    Also replace pictures I added myself or copied from a website
                  </label>
                )}
                {!data.siteReady && <span className="text-xs text-muted-foreground">Build the website first (Overview → Plan my website). New sites use the ticked photos automatically.</span>}
              </div>
              {data.photos.some((p) => p.selected && p.caption) && (
                <div className="flex flex-wrap items-center gap-2">
                  <Button variant="outline" onClick={() => void readCaptions()} disabled={busy !== null} data-testid="social-read-captions">
                    {busy === 'captions' ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}Read the captions with AI
                  </Button>
                  <span className="text-xs text-muted-foreground">Finds what the business offers from the ticked photos&apos; captions. Sends the captions (not the photos) to the AI; uses one AI request.</span>
                </div>
              )}
            </CardContent>
          </Card>

          {data.look && (
            <Card>
              <CardHeader>
                <CardTitle>The look of the feed</CardTitle>
                <CardDescription>Worked out from the ticked photos: light, colour and mood.</CardDescription>
              </CardHeader>
              <CardContent>
                <LookPanel
                  look={data.look}
                  brand={data.brand}
                  busy={busy !== null}
                  onUseColors={() => void applyColors()}
                  canUndo={Boolean(previousColors)}
                  onUndo={() => void undoColors()}
                />
              </CardContent>
            </Card>
          )}
        </>
      )}

      {(data.suggestions.length > 0 || detailChanges.length > 0 || textOnly.length > 0) && (
        <Card>
          <CardHeader>
            <CardTitle>Business details from the profile</CardTitle>
            <CardDescription>Tick what to save. Details you already have are shown but not ticked.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {data.suggestions.length > 0
              ? <DetailsPanel suggestions={data.suggestions} busy={busy !== null} onSave={(a) => void saveDetails(a)} />
              : <p className="text-sm text-muted-foreground">All details from the profile are saved.</p>}
            {detailChanges.length > 0 && <Button variant="outline" onClick={() => void undoDetails()} disabled={busy !== null} data-testid="social-undo-details">Undo saved details</Button>}
            {textOnly.length > 0 && (
              <ul className="space-y-1 border-t pt-3 text-xs text-muted-foreground">
                {textOnly.map((src) => (
                  <li key={src.id} className="flex items-center gap-2">
                    <span>{src.method === 'captions' ? 'Read from the captions' : `Pasted ${src.platform === 'linkedin' ? 'LinkedIn' : src.platform === 'tiktok' ? 'TikTok' : src.platform === 'facebook' ? 'Facebook' : 'Instagram'} text`}, {new Date(src.createdAt).toLocaleDateString()}</span>
                    <button type="button" className="underline disabled:opacity-50" disabled={busy !== null} onClick={() => removeText(src.id)} data-testid="social-remove-text">Remove</button>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
