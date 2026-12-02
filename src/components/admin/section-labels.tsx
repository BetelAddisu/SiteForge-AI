'use client';

/** Admin: add the extra labels (layout, tone, form, slider, plugins) to existing library sections. */
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';

export function SectionLabels() {
  const [remaining, setRemaining] = useState<number | null>(null);
  const [running, setRunning] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const stop = useRef(false);

  useEffect(() => { fetch('/api/admin/library/features').then((r) => r.json()).then((j) => setRemaining(j.remaining ?? null)).catch(() => {}); }, []);

  const run = async () => {
    setRunning(true);
    setMsg(null);
    stop.current = false;
    try {
      for (let i = 0; i < 200 && !stop.current; i++) {
        const r = await fetch('/api/admin/library/features', { method: 'POST' });
        const j = await r.json().catch(() => ({ error: `Error ${r.status}` }));
        if (!r.ok) throw new Error(j.error || `Error ${r.status}`);
        setRemaining(j.remaining);
        if (!j.remaining) { setMsg('All sections have their labels.'); break; }
      }
    } catch (e) {
      setMsg(`Stopped: ${e instanceof Error ? e.message : String(e)}. Click again to continue where it stopped.`);
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="space-y-2 rounded-lg border p-4" data-testid="section-labels">
      <h3 className="font-medium">Section labels</h3>
      <p className="text-sm text-muted-foreground">Adds layout, background (light/dark), cards, form, slider and plugin labels to sections imported earlier. New imports get them automatically. Free (no AI).</p>
      <p className="text-sm">{remaining === null ? 'Checking…' : remaining === 0 ? 'All sections are labelled.' : `${remaining.toLocaleString()} sections without labels.`}</p>
      <div className="flex gap-2">
        <Button size="sm" onClick={run} disabled={running || remaining === 0}>{running ? 'Labelling…' : 'Add labels'}</Button>
        {running && <Button size="sm" variant="outline" onClick={() => { stop.current = true; }}>Stop</Button>}
      </div>
      {msg && <p className="text-sm text-muted-foreground" role="status">{msg}</p>}
    </div>
  );
}
