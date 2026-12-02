'use client';

/**
 * Section library panel (PRD 03, Phase 4): browse sections from every kit
 * by role, see a live mini-preview, insert into the page. By default a
 * section keeps its own kit's colours and fonts ("own look"); optionally it
 * adopts the site's kit styles.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, Plus, Search, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { EditorNode } from '@/lib/editor/tree';

interface SectionRow {
  id: string;
  role: string;
  title: string | null;
  kitId: string | null;
  kitName: string | null;
  page: string;
  summary: string;
  widgets: number;
}

const ROLE_LABELS: Record<string, string> = {
  header: 'Header', hero: 'Hero', about: 'About', services: 'Services', features: 'Features', stats: 'Numbers', team: 'Team',
  testimonials: 'Testimonials', pricing: 'Pricing', faq: 'FAQ', cta: 'Call to action', contact: 'Contact', gallery: 'Gallery',
  blog: 'Blog', footer: 'Footer', other: 'Other',
};

export function SectionLibrary({
  onInsert,
  onDragRow,
  onClose,
  insertHint,
  projectId,
}: {
  onInsert: (content: EditorNode, meta: { title: string; kitName: string }, target?: { id: string; position: 'before' | 'after' | 'inside' } | null) => void;
  /** Drag a card onto the canvas: receives a function that inserts at the drop target (null = drag ended). */
  onDragRow?: (insertAt: ((target: { id: string; position: 'before' | 'after' | 'inside' } | null) => void) | null) => void;
  onClose: () => void;
  insertHint: string;
  /** When given, inserted sections are rewritten for this project's business. */
  projectId?: string;
}) {
  const [role, setRole] = useState('hero');
  const [kit, setKit] = useState('');
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const [ownLook, setOwnLook] = useState(true);
  const [fillContent, setFillContent] = useState(true);
  const [useAI, setUseAI] = useState(false);
  const [rows, setRows] = useState<SectionRow[]>([]);
  const [kits, setKits] = useState<{ id: string; name: string }[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(false);
  const [inserting, setInserting] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setQuery(q), 300);
    return () => clearTimeout(t);
  }, [q]);

  const load = useCallback(
    async (nextPage: number) => {
      setLoading(true);
      setError(null);
      const params = new URLSearchParams({ page: String(nextPage) });
      if (role) params.set('role', role);
      if (kit) params.set('kit', kit);
      if (query) params.set('q', query);
      try {
        const res = await fetch(`/api/library/sections?${params}`);
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Could not load sections');
        setRows((prev) => (nextPage === 0 ? data.sections : [...prev, ...data.sections]));
        setTotal(data.total);
        setPage(nextPage);
        if (data.kits) setKits(data.kits);
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Could not load sections');
      } finally {
        setLoading(false);
      }
    },
    [role, kit, query]
  );

  useEffect(() => {
    load(0);
  }, [load]);

  const insert = async (row: SectionRow, target?: { id: string; position: 'before' | 'after' | 'inside' } | null) => {
    setInserting(row.id);
    setError(null);
    try {
      const res = await fetch(`/api/library/sections/${row.id}?style=${ownLook ? 'own' : 'site'}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not load this section');
      let content = data.content as EditorNode;
      if (projectId && fillContent) {
        const filled = await fetch(`/api/projects/${projectId}/fill-section`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ section: content, role: row.role, useAI }),
        });
        const f = await filled.json().catch(() => ({}));
        if (filled.ok && f.section) content = f.section as EditorNode;
        else setError("Inserted with the template's text (couldn't write your content). You can edit it.");
      }
      onInsert(content, { title: row.title ?? ROLE_LABELS[row.role] ?? 'Section', kitName: row.kitName ?? '' }, target);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Insert failed');
    } finally {
      setInserting(null);
    }
  };

  return (
    <div className="flex h-full flex-col" data-testid="section-library">
      <div className="flex items-center justify-between border-b bg-slate-50 px-3 py-2">
        <span className="text-sm font-medium">Add a section</span>
        <Button variant="ghost" size="sm" onClick={onClose} aria-label="Close library"><X className="h-4 w-4" /></Button>
      </div>
      <div className="space-y-2 border-b p-2">
        <div className="flex flex-wrap gap-1" role="group" aria-label="Section type">
          {Object.entries(ROLE_LABELS).map(([r, label]) => (
            <button
              key={r}
              type="button"
              onClick={() => setRole(role === r ? '' : r)}
              className={`rounded-full border px-2 py-0.5 text-xs ${role === r ? 'border-blue-600 bg-blue-600 text-white' : 'hover:bg-slate-100'}`}
              aria-pressed={role === r}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="relative">
          <Search className="absolute left-2 top-2.5 h-3.5 w-3.5 text-slate-400" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search titles or kits" className="h-8 pl-7 text-xs" aria-label="Search sections" />
        </div>
        <select value={kit} onChange={(e) => setKit(e.target.value)} className="h-8 w-full rounded-md border bg-white px-2 text-xs" aria-label="Kit">
          <option value="">All kits</option>
          {kits.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}
        </select>
        <label className="flex items-start gap-2 text-xs text-slate-600">
          <input type="checkbox" className="mt-0.5" checked={ownLook} onChange={(e) => setOwnLook(e.target.checked)} />
          <span>Keep the section&apos;s own colours and fonts <span className="text-slate-400">(off: use this site&apos;s)</span></span>
        </label>
        {projectId && (
          <label className="flex items-start gap-2 text-xs text-slate-600">
            <input type="checkbox" className="mt-0.5" checked={fillContent} onChange={(e) => setFillContent(e.target.checked)} />
            <span>Write the text for my business</span>
          </label>
        )}
        {projectId && fillContent && (
          <label className="flex items-start gap-2 pl-5 text-xs text-slate-600">
            <input type="checkbox" className="mt-0.5" checked={useAI} onChange={(e) => setUseAI(e.target.checked)} />
            <span>Use AI for this <span className="text-slate-400">(better text; uses the daily AI allowance)</span></span>
          </label>
        )}
        <p className="text-[11px] text-slate-400">{insertHint}</p>
      </div>
      <div className="flex-1 space-y-2 overflow-auto p-2">
        {error && <p className="text-xs text-red-600" role="alert">{error}</p>}
        {!loading && rows.length === 0 && !error && <p className="p-4 text-center text-xs text-slate-500">No sections match. Try another type or kit.</p>}
        {rows.map((row) => (
          <div
            key={row.id}
            className="cursor-grab overflow-hidden rounded border bg-white active:cursor-grabbing"
            data-testid="library-card"
            draggable={inserting === null}
            title="Drag onto the page, or click Insert"
            onDragStart={(e) => { e.dataTransfer.setData('text/plain', row.id); e.dataTransfer.effectAllowed = 'copy'; onDragRow?.((target) => { void insert(row, target); }); }}
            onDragEnd={() => setTimeout(() => onDragRow?.(null), 0)}
          >
            <LazyPreview id={row.id} />
            <div className="flex items-start gap-2 p-2">
              <div className="min-w-0 flex-1">
                <div className="truncate text-xs font-medium" title={row.title ?? ''}>{row.title || ROLE_LABELS[row.role]}</div>
                <div className="truncate text-[11px] text-slate-500" title={`${row.kitName} · ${row.page}`}>{row.kitName} · {row.page}</div>
              </div>
              <Button size="sm" className="h-7 px-2" onClick={() => insert(row)} disabled={inserting !== null} aria-label={`Insert ${row.title ?? row.role}`}>
                {inserting === row.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
              </Button>
            </div>
          </div>
        ))}
        {loading && <div className="flex justify-center p-3"><Loader2 className="h-4 w-4 animate-spin text-slate-400" /></div>}
        {!loading && rows.length < total && (
          <Button variant="outline" size="sm" className="w-full" onClick={() => load(page + 1)}>Load more ({total - rows.length} more)</Button>
        )}
      </div>
    </div>
  );
}

/** Scaled-down live render of a section, loaded only when scrolled into view. */
function LazyPreview({ id }: { id: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        setVisible(true);
        io.disconnect();
      }
    }, { rootMargin: '200px' });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <div ref={ref} className="relative h-[120px] overflow-hidden bg-slate-100">
      {visible && (
        <iframe
          title="Section preview"
          src={`/api/library/sections/${id}?preview=1`}
          sandbox=""
          loading="lazy"
          tabIndex={-1}
          className="pointer-events-none absolute left-0 top-0 origin-top-left border-0"
          style={{ width: 1280, height: 640, transform: 'scale(0.1875)' }}
        />
      )}
    </div>
  );
}
