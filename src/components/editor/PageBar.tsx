'use client';

/** Page switcher for multi-page sites: pages, shared header/footer, add/rename/remove. */
import { useState } from 'react';
import { Button } from '@/components/ui/button';

const SUGGESTED = ['About', 'Services', 'Contact', 'Booking', 'Gallery', 'Pricing', 'FAQ', 'Team'];

export function PageBar({ projectId, current, pages, hasSharedParts, onSwitch, onChanged, canLeave = () => true }: {
  projectId: string;
  current: { slug: string; title: string };
  pages: { slug: string; title: string }[];
  hasSharedParts: boolean;
  onSwitch: (slug: string) => void;
  /** After add/rename/remove: the slug to show (undefined = reload current). */
  onChanged: (slug?: string) => void;
  /** False when the user keeps unsaved editor changes (asked first). */
  canLeave?: () => boolean;
}) {
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState('');
  const [start, setStart] = useState<'kit' | 'blank' | 'contact' | 'booking'>('kit');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const isPage = current.slug !== '__header' && current.slug !== '__footer';
  const taken = new Set(pages.map((p) => p.title.toLowerCase()));

  const call = async (method: string, body?: unknown, query = '') => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch(`/api/projects/${projectId}/pages${query}`, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || `Error ${r.status}`);
      return j;
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
      return null;
    } finally {
      setBusy(false);
    }
  };

  const add = async () => {
    if (!canLeave()) return;
    const j = await call('POST', { title, start });
    if (j?.page) { setAdding(false); setTitle(''); if (j.note) setMsg(j.note); onChanged(j.page.slug); }
  };
  const rename = async () => {
    if (!canLeave()) return;
    const t = window.prompt('New name for this page (shown in the menu):', current.title);
    if (t && t.trim()) { if (await call('PATCH', { slug: current.slug, title: t })) onChanged(); }
  };
  const remove = async () => {
    if (!canLeave()) return;
    if (!window.confirm(`Remove the page "${current.title}"? This cannot be undone.`)) return;
    if (await call('DELETE', undefined, `?slug=${encodeURIComponent(current.slug)}`)) onChanged('');
  };

  return (
    <div className="space-y-1" data-testid="page-bar">
      <div className="flex flex-wrap items-center gap-1">
        <span className="mr-1 text-xs font-medium uppercase tracking-wide text-slate-400">Pages</span>
        {pages.map((p) => (
          <Button key={p.slug || 'home'} size="sm" variant={p.slug === current.slug ? 'default' : 'ghost'} onClick={() => onSwitch(p.slug)} aria-pressed={p.slug === current.slug}>{p.title}</Button>
        ))}
        {hasSharedParts && (
          <>
            <span className="mx-1 h-5 w-px bg-slate-200" />
            <Button size="sm" variant={current.slug === '__header' ? 'default' : 'ghost'} onClick={() => onSwitch('__header')} aria-pressed={current.slug === '__header'}>Header</Button>
            <Button size="sm" variant={current.slug === '__footer' ? 'default' : 'ghost'} onClick={() => onSwitch('__footer')} aria-pressed={current.slug === '__footer'}>Footer</Button>
          </>
        )}
        <span className="mx-1 h-5 w-px bg-slate-200" />
        <Button size="sm" variant="outline" onClick={() => setAdding((a) => !a)} data-testid="add-page" disabled={busy}>+ Add page</Button>
        {isPage && current.slug !== '' && (
          <>
            <Button size="sm" variant="ghost" onClick={rename} disabled={busy}>Rename</Button>
            <Button size="sm" variant="ghost" className="text-red-600" onClick={remove} disabled={busy}>Remove page</Button>
          </>
        )}
        {!isPage && <span className="ml-2 text-xs text-amber-700">Changes here appear on every page.</span>}
      </div>
      {adding && (
        <div className="flex flex-wrap items-end gap-2 border-t pt-2" data-testid="add-page-form">
          <label className="text-sm">Page name
            <input className="ml-1 rounded-md border px-2 py-1 text-sm" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. About" list="sf-page-suggestions" autoFocus />
            <datalist id="sf-page-suggestions">{SUGGESTED.filter((s) => !taken.has(s.toLowerCase())).map((s) => <option key={s} value={s} />)}</datalist>
          </label>
          <label className="text-sm">Start from
            <select className="ml-1 rounded-md border px-2 py-1 text-sm" value={start} onChange={(e) => setStart(e.target.value as typeof start)}>
              <option value="kit">The matching page of my template kit</option>
              <option value="contact">A contact form</option>
              <option value="booking">A booking form</option>
              <option value="blank">An empty page</option>
            </select>
          </label>
          <Button size="sm" onClick={add} disabled={busy || !title.trim()}>{busy ? 'Adding…' : 'Add'}</Button>
          <p className="w-full text-xs text-slate-500">The first extra page moves the header and footer into a shared part that appears on every page; the menu lists your pages.</p>
        </div>
      )}
      {msg && <p className="text-sm text-slate-600" role="status">{msg}</p>}
    </div>
  );
}
