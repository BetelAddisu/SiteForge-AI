'use client';

/** Admin: fill the photo library used for new websites (free Unsplash photos, saved as links). */
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';

type Count = { topic: string; count: number };

export function PhotoLibrary() {
  const [topics, setTopics] = useState<Count[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => { fetch('/api/admin/photos').then((r) => r.json()).then((j) => setTopics(j.topics ?? null)).catch(() => {}); }, []);
  const total = topics?.reduce((n, t) => n + t.count, 0) ?? 0;
  const empty = topics?.filter((t) => !t.count).length ?? 0;

  const collect = async (refresh = false) => {
    setBusy(true); setMsg(null);
    try {
      const r = await fetch('/api/admin/photos', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(refresh ? { topics: topics?.map((t) => t.topic).slice(0, 10) } : {}) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || `Error ${r.status}`);
      setTopics(j.topics);
      const added = (j.done as { added: number }[]).reduce((n, d) => n + d.added, 0);
      setMsg(`${added} photos saved from ${j.done.length} topic(s).${j.error ? ` Stopped: ${j.error}` : ''}`);
    } catch (e) { setMsg(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  };

  return (
    <div className="space-y-2 rounded-lg border p-4" data-testid="photo-library">
      <h3 className="font-medium">Photo library</h3>
      <p className="text-sm text-muted-foreground">Popular, colourful Unsplash photos by topic (coffee, beauty, education, Ethiopia…). New websites use them instead of the kits&apos; demo pictures; you can still change any photo in the editor. Only links are saved (free; Unsplash asks apps to link to their photos). Unsplash allows about 50 searches an hour, so each click collects 10 topics.</p>
      <p className="text-sm">{topics === null ? 'Checking…' : `${total.toLocaleString()} photos in ${topics.length - empty} of ${topics.length} topics.`}</p>
      {topics && <div className="flex flex-wrap gap-1.5 text-xs">{topics.map((t) => <span key={t.topic} className={`rounded px-1.5 py-0.5 ${t.count ? 'bg-muted' : 'border border-dashed text-muted-foreground'}`}>{t.topic} {t.count || ''}</span>)}</div>}
      <div className="flex gap-2">
        <Button size="sm" onClick={() => collect()} disabled={busy || empty === 0} data-testid="photos-collect">{busy ? 'Collecting…' : empty ? 'Collect photos' : 'All topics have photos'}</Button>
      </div>
      {msg && <p className="text-sm text-muted-foreground">{msg}</p>}
    </div>
  );
}
