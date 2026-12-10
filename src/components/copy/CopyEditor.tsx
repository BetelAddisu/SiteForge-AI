'use client';

/**
 * Editor for "exact copy" pages: the copied page on the left (click a text or
 * image to select it), texts and images on the right. AI text and Unsplash
 * photos come as suggestions; nothing changes until you accept.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Check, ExternalLink, ImageIcon, Loader2, Save, Search, Send, Sparkles, Type, Undo2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface Txt { id: number; text: string; tag: string; kind: string }
interface Img { id: number; src: string; alt: string }
interface Edits { texts: Record<string, string>; images: Record<string, { src: string; alt?: string }> }
interface PageInfo { slug: string; title: string; sourceUrl: string }

async function readJson(r: Response): Promise<Record<string, unknown> & { error?: string }> {
  const t = await r.text();
  try { return JSON.parse(t); } catch { return { error: r.status === 504 ? 'The server took too long. Try again.' : `The server had a problem (${r.status}).` }; }
}

export function CopyEditor({ projectId, projectName }: { projectId: string; projectName: string }) {
  const [pages, setPages] = useState<PageInfo[]>([]);
  const [slug, setSlug] = useState('');
  const [keepScripts, setKeepScripts] = useState(false);
  const [texts, setTexts] = useState<Txt[]>([]);
  const [images, setImages] = useState<Img[]>([]);
  const [edits, setEdits] = useState<Edits>({ texts: {}, images: {} });
  const [saved, setSaved] = useState<Edits>({ texts: {}, images: {} });
  const [tab, setTab] = useState<'texts' | 'images'>('texts');
  const [selected, setSelected] = useState<{ kind: 't' | 'i'; id: number } | null>(null);
  const [filter, setFilter] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [aiText, setAiText] = useState<Record<string, string> | null>(null);
  const [aiPhotos, setAiPhotos] = useState<Record<string, { src: string; alt: string }> | null>(null);
  const [instruction, setInstruction] = useState('');
  const [picker, setPicker] = useState<number | null>(null);
  const [frameKey, setFrameKey] = useState(0);
  const iframe = useRef<HTMLIFrameElement>(null);
  const nonce = useMemo(() => Math.random().toString(36).slice(2, 12), [frameKey]);  
  const dirty = JSON.stringify(edits) !== JSON.stringify(saved);

  const loadPages = useCallback(async () => {
    const j = await readJson(await fetch(`/api/projects/${projectId}/copy`));
    setPages((j.pages as PageInfo[]) ?? []);
  }, [projectId]);
  const loadPage = useCallback(async (s: string) => {
    const j = await readJson(await fetch(`/api/projects/${projectId}/copy?page=${encodeURIComponent(s)}`));
    if (j.error) { setMsg({ ok: false, text: j.error }); return; }
    const p = j.page as { texts: Txt[]; images: Img[]; edits: Partial<Edits> };
    setTexts(p.texts ?? []);
    setImages(p.images ?? []);
    const e = { texts: p.edits?.texts ?? {}, images: p.edits?.images ?? {} };
    setEdits(e); setSaved(e); setAiText(null); setAiPhotos(null); setSelected(null);
    setFrameKey((k) => k + 1);
  }, [projectId]);
  useEffect(() => { void loadPages(); }, [loadPages]);
  useEffect(() => { void loadPage(slug); }, [slug, loadPage]);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } };
    addEventListener('beforeunload', warn);
    return () => removeEventListener('beforeunload', warn);
  }, [dirty]);

  const post = (m: Record<string, unknown>) => iframe.current?.contentWindow?.postMessage(m, '*');
  useEffect(() => {
    const on = (e: MessageEvent) => {
      if (e.source !== iframe.current?.contentWindow) return;
      const d = e.data as { type?: string; nonce?: string; kind?: 't' | 'i'; id?: number };
      if (d?.nonce !== nonce) return;
      if (d.type === 'sfs-ready') {
        // re-apply unsaved edits after a reload of the frame
        Object.entries(edits.texts).forEach(([id, text]) => post({ type: 'sfs-text', id: Number(id), text }));
        Object.entries(edits.images).forEach(([id, v]) => post({ type: 'sfs-img', id: Number(id), src: v.src }));
      } else if (d.type === 'sfs-select' && d.kind && d.id) {
        setSelected({ kind: d.kind, id: d.id });
        setTab(d.kind === 'i' ? 'images' : 'texts');
        setTimeout(() => document.getElementById(`sf-${d.kind}-${d.id}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 50);
      }
    };
    addEventListener('message', on);
    return () => removeEventListener('message', on);
  }, [nonce, edits]);

  const setText = (id: number, value: string) => {
    setEdits((e) => ({ ...e, texts: { ...e.texts, [id]: value } }));
    post({ type: 'sfs-text', id, text: value });
  };
  const setImage = (id: number, src: string, alt?: string) => {
    setEdits((e) => ({ ...e, images: { ...e.images, [id]: { src, ...(alt !== undefined ? { alt } : {}) } } }));
    post({ type: 'sfs-img', id, src });
  };
  const textOf = (t: Txt) => edits.texts[t.id] ?? t.text;
  const srcOf = (i: Img) => edits.images[i.id]?.src ?? i.src;

  const run = async (label: string, fn: () => Promise<void>) => {
    setBusy(label); setMsg(null);
    try { await fn(); } catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : String(e) }); } finally { setBusy(null); }
  };
  const save = () => run('Saving…', async () => {
    const j = await readJson(await fetch(`/api/projects/${projectId}/copy`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ page: slug, edits }) }));
    if (j.error) throw new Error(j.error);
    setSaved(edits);
    setMsg({ ok: true, text: 'Saved.' });
  });
  const suggestText = () => run('AI is writing your text…', async () => {
    const j = await readJson(await fetch(`/api/projects/${projectId}/copy/ai`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ page: slug, instruction }) }));
    if (j.error) throw new Error(j.error);
    setAiText(j.suggestions as Record<string, string>);
    setTab('texts');
  });
  const suggestPhotos = () => run('Finding photos…', async () => {
    const j = await readJson(await fetch(`/api/projects/${projectId}/copy/photos`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ page: slug }) }));
    if (j.error) throw new Error(j.error);
    setAiPhotos(j.suggestions as Record<string, { src: string; alt: string }>);
    setTab('images');
  });
  const acceptText = (ids?: string[]) => {
    if (!aiText) return;
    const take = Object.entries(aiText).filter(([id]) => !ids || ids.includes(id));
    take.forEach(([id, v]) => setText(Number(id), v));
    const rest = Object.fromEntries(Object.entries(aiText).filter(([id]) => !take.some(([t]) => t === id)));
    setAiText(Object.keys(rest).length ? rest : null);
  };
  const acceptPhotos = () => {
    if (!aiPhotos) return;
    Object.entries(aiPhotos).forEach(([id, v]) => setImage(Number(id), v.src, v.alt));
    setAiPhotos(null);
  };
  const publish = (status: 'draft' | 'publish') => run(status === 'publish' ? 'Publishing…' : 'Sending draft…', async () => {
    if (dirty) {
      const s = await readJson(await fetch(`/api/projects/${projectId}/copy`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ page: slug, edits }) }));
      if (s.error) throw new Error(s.error);
      setSaved(edits);
    }
    const links: string[] = [];
    for (const p of pages) {
      setBusy(`${status === 'publish' ? 'Publishing' : 'Sending'} ${p.title}…`);
      const j = await readJson(await fetch(`/api/projects/${projectId}/copy/publish`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ page: p.slug, status, keepScripts }) }));
      if (j.error) throw new Error(`${p.title}: ${j.error}`);
      if (p.slug === '') links.push((j.page as { link: string }).link);
    }
    setMsg({ ok: true, text: `${pages.length} page(s) sent to WordPress as ${status === 'publish' ? 'live pages' : 'drafts'}. ${links[0] ? `Home: ${links[0]}` : ''}` });
  });

  const shown = texts.filter((t) => !filter || textOf(t).toLowerCase().includes(filter.toLowerCase()));
  const switchPage = (s: string) => { if (dirty && !window.confirm('You have unsaved changes on this page. Leave without saving?')) return; setSlug(s); };

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-slate-50" data-testid="copy-editor">
      <header className="flex flex-wrap items-center gap-2 border-b bg-white px-3 py-2 shadow-sm">
        <Button variant="ghost" size="sm" asChild><Link href={`/projects/${projectId}`}><ArrowLeft className="mr-1 h-4 w-4" />Back</Link></Button>
        <div className="mr-2">
          <div className="text-sm font-semibold leading-tight">{projectName}</div>
          <div className="text-[11px] uppercase tracking-wide text-accent-foreground">Exact copy</div>
        </div>
        <nav className="flex flex-wrap gap-1" aria-label="Pages">
          {pages.map((p) => (
            <button key={p.slug || 'home'} onClick={() => switchPage(p.slug)} aria-pressed={p.slug === slug}
              className={`rounded-full px-3 py-1 text-sm transition ${p.slug === slug ? 'bg-primary text-white shadow' : 'text-slate-600 hover:bg-slate-100'}`}>{p.title}</button>
          ))}
        </nav>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {busy && <span className="flex items-center gap-1 text-sm text-slate-500"><Loader2 className="h-4 w-4 animate-spin" />{busy}</span>}
          <Button size="sm" variant="outline" onClick={() => window.open(`/api/projects/${projectId}/copy/render?page=${encodeURIComponent(slug)}`, '_blank')}><ExternalLink className="mr-1 h-4 w-4" />Preview</Button>
          <Button size="sm" variant={dirty ? 'default' : 'outline'} onClick={save} disabled={!dirty || !!busy} data-testid="copy-save"><Save className="mr-1 h-4 w-4" />{dirty ? 'Save' : 'Saved'}</Button>
          <label className="flex items-center gap-1 text-xs text-slate-600" title="Off: the published pages have no JavaScript from the original site (safer; sliders and mobile menus may not move). On: the original scripts run on your WordPress site, so only use it for a site you trust.">
            <input type="checkbox" checked={keepScripts} onChange={(e) => setKeepScripts(e.target.checked)} data-testid="copy-keep-scripts" />
            Keep the original site&apos;s scripts
          </label>
          <Button size="sm" variant="outline" onClick={() => publish('draft')} disabled={!!busy}><Send className="mr-1 h-4 w-4" />Send as draft</Button>
          <Button size="sm" onClick={() => { if (window.confirm('Publish all copied pages live on your WordPress site?')) publish('publish'); }} disabled={!!busy}>Publish live</Button>
        </div>
      </header>
      {msg && <div className={`border-b px-4 py-2 text-sm ${msg.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-700'}`} role="status">{msg.text}<button className="float-right" onClick={() => setMsg(null)} aria-label="Close"><X className="h-4 w-4" /></button></div>}

      <div className="flex min-h-0 flex-1">
        <main className="min-w-0 flex-1 p-3">
          <iframe key={frameKey} ref={iframe} title="Copied page" data-testid="copy-canvas" sandbox="allow-scripts allow-forms"
            src={`/api/projects/${projectId}/copy/render?page=${encodeURIComponent(slug)}&mode=edit&nonce=${nonce}`}
            className="h-full w-full rounded-xl border bg-white shadow-lg" />
        </main>

        <aside className="flex w-[400px] shrink-0 flex-col border-l bg-white">
          <div className="space-y-2 border-b p-3">
            <div className="flex gap-1 rounded-lg bg-slate-100 p-1">
              {(['texts', 'images'] as const).map((t) => (
                <button key={t} onClick={() => setTab(t)} className={`flex flex-1 items-center justify-center gap-1 rounded-md py-1.5 text-sm ${tab === t ? 'bg-white font-medium shadow' : 'text-slate-500'}`}>
                  {t === 'texts' ? <Type className="h-4 w-4" /> : <ImageIcon className="h-4 w-4" />}{t === 'texts' ? `Texts (${texts.length})` : `Images (${images.length})`}
                </button>
              ))}
            </div>
            {tab === 'texts' ? (
              <div className="space-y-2">
                <div className="flex gap-2">
                  <input className="min-w-0 flex-1 rounded-md border px-2 py-1 text-sm" value={instruction} onChange={(e) => setInstruction(e.target.value)} placeholder="Optional: tone, language… (e.g. warm, in Amharic)" />
                  <Button size="sm" onClick={suggestText} disabled={!!busy} data-testid="copy-ai"><Sparkles className="mr-1 h-4 w-4" />Rewrite all</Button>
                </div>
                <div className="relative"><Search className="absolute left-2 top-2 h-4 w-4 text-slate-400" /><input className="w-full rounded-md border py-1 pl-7 pr-2 text-sm" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Find a text" /></div>
              </div>
            ) : (
              <Button size="sm" className="w-full" onClick={suggestPhotos} disabled={!!busy} data-testid="copy-photos"><Sparkles className="mr-1 h-4 w-4" />Photos for my business (Unsplash)</Button>
            )}
          </div>

          {tab === 'texts' && aiText && (
            <div className="flex items-center gap-2 border-b bg-accent px-3 py-2 text-sm" data-testid="copy-ai-bar">
              <span className="flex-1 text-accent-foreground">AI suggested {Object.keys(aiText).length} new texts (shown in blue).</span>
              <Button size="sm" onClick={() => acceptText()} data-testid="copy-ai-accept"><Check className="mr-1 h-4 w-4" />Use all</Button>
              <Button size="sm" variant="ghost" onClick={() => setAiText(null)}>Discard</Button>
            </div>
          )}
          {tab === 'images' && aiPhotos && (
            <div className="flex items-center gap-2 border-b bg-accent px-3 py-2 text-sm">
              <span className="flex-1 text-accent-foreground">{Object.keys(aiPhotos).length} photos suggested.</span>
              <Button size="sm" onClick={acceptPhotos} data-testid="copy-photos-accept"><Check className="mr-1 h-4 w-4" />Use all</Button>
              <Button size="sm" variant="ghost" onClick={() => setAiPhotos(null)}>Discard</Button>
            </div>
          )}

          <div className="min-h-0 flex-1 overflow-auto p-3">
            {tab === 'texts' ? (
              <ul className="space-y-2">
                {shown.map((t) => {
                  const sug = aiText?.[String(t.id)];
                  const on = selected?.kind === 't' && selected.id === t.id;
                  return (
                    <li key={t.id} id={`sf-t-${t.id}`} className={`rounded-lg border p-2 transition ${on ? 'border-primary ring-2 ring-primary/30' : 'hover:border-slate-300'}`} onFocus={() => post({ type: 'sfs-focus', kind: 't', id: t.id })}>
                      <div className="mb-1 flex items-center justify-between text-[11px] uppercase tracking-wide text-slate-400">
                        <span>{t.kind} · {t.tag}</span>
                        {edits.texts[t.id] !== undefined && <button className="flex items-center gap-1 normal-case text-slate-500 hover:text-slate-800" onClick={() => { setEdits((e) => { const n = { ...e.texts }; delete n[t.id]; return { ...e, texts: n }; }); post({ type: 'sfs-text', id: t.id, text: t.text }); }}><Undo2 className="h-3 w-3" />original</button>}
                      </div>
                      <textarea className={`w-full resize-y rounded border-0 bg-slate-50 p-1.5 text-sm focus:bg-white focus:outline-none focus:ring-2 focus:ring-primary/30 ${t.kind === 'heading' ? 'font-semibold' : ''}`}
                        rows={Math.min(6, Math.max(1, Math.ceil(textOf(t).length / 45)))} value={textOf(t)} onChange={(e) => setText(t.id, e.target.value)} />
                      {sug !== undefined && sug !== textOf(t) && (
                        <div className="mt-1 flex items-start gap-2 rounded bg-accent p-1.5 text-sm text-accent-foreground">
                          <span className="flex-1">{sug}</span>
                          <button className="text-accent-foreground hover:text-accent-foreground" onClick={() => acceptText([String(t.id)])} aria-label="Use this"><Check className="h-4 w-4" /></button>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                {images.map((i) => {
                  const sug = aiPhotos?.[String(i.id)];
                  const on = selected?.kind === 'i' && selected.id === i.id;
                  return (
                    <div key={i.id} id={`sf-i-${i.id}`} className={`overflow-hidden rounded-lg border ${on ? 'border-primary ring-2 ring-primary/30' : ''}`}>
                      { }
                      <img src={sug?.src ?? srcOf(i)} alt={i.alt} className={`h-24 w-full object-cover ${sug ? 'opacity-90 ring-2 ring-inset ring-primary/30' : ''}`} onClick={() => post({ type: 'sfs-focus', kind: 'i', id: i.id })} />
                      <div className="flex gap-1 p-1">
                        <button className="flex-1 rounded bg-slate-100 py-1 text-xs hover:bg-slate-200" onClick={() => setPicker(i.id)}>Replace</button>
                        {edits.images[i.id] && <button className="rounded bg-slate-100 px-2 py-1 text-xs hover:bg-slate-200" onClick={() => { setEdits((e) => { const n = { ...e.images }; delete n[i.id]; return { ...e, images: n }; }); post({ type: 'sfs-img', id: i.id, src: i.src }); }} title="Back to the original"><Undo2 className="h-3 w-3" /></button>}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </aside>
      </div>
      {picker !== null && <PhotoPicker onClose={() => setPicker(null)} onPick={(src, alt) => { setImage(picker, src, alt); setPicker(null); }} />}
    </div>
  );
}

function PhotoPicker({ onClose, onPick }: { onClose: () => void; onPick: (src: string, alt: string) => void }) {
  const [q, setQ] = useState('');
  const [url, setUrl] = useState('');
  const [photos, setPhotos] = useState<{ url: string; thumb: string; credit: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const search = async () => {
    if (!q.trim()) return;
    setBusy(true); setErr(null);
    const r = await fetch(`/api/photos?q=${encodeURIComponent(q)}`);
    const j = await readJson(r);
    setBusy(false);
    if (j.error) setErr(j.error); else setPhotos((j.photos as typeof photos) ?? []);
  };
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div className="max-h-[85vh] w-full max-w-3xl overflow-auto rounded-2xl bg-white p-4 shadow-2xl" onClick={(e) => e.stopPropagation()} data-testid="photo-picker">
        <div className="mb-3 flex items-center justify-between"><h3 className="font-semibold">Replace image</h3><button onClick={onClose} aria-label="Close"><X className="h-5 w-5" /></button></div>
        <div className="flex gap-2">
          <input className="flex-1 rounded-md border px-3 py-2 text-sm" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && search()} placeholder="Search free photos (e.g. wedding cake, office team)" autoFocus />
          <Button onClick={search} disabled={busy}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Search'}</Button>
        </div>
        {err && <p className="mt-2 text-sm text-red-600">{err}</p>}
        <div className="mt-3 grid grid-cols-3 gap-2">
          {photos.map((p) => (
             
            <button key={p.url} onClick={() => onPick(p.url, p.credit)} className="group overflow-hidden rounded-lg"><img src={p.thumb} alt={p.credit} className="h-32 w-full object-cover transition group-hover:scale-105" /></button>
          ))}
        </div>
        <div className="mt-4 flex gap-2 border-t pt-3">
          <input className="flex-1 rounded-md border px-3 py-2 text-sm" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="…or paste an image address (https://…)" />
          <Button variant="outline" onClick={() => /^https:\/\//.test(url) && onPick(url, '')} disabled={!/^https:\/\//.test(url)}>Use</Button>
        </div>
        <p className="mt-2 text-xs text-slate-400">Photos from Unsplash are free to use; the photographer is credited in the image description.</p>
      </div>
    </div>
  );
}
