'use client';

import { useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Library, Loader2 } from 'lucide-react';

interface ZipRow { zip: string; imported: boolean; status: string | null; pages: number }

/** Admin card: import every kit ZIP from storage into the section library, one at a time. */
export function LibraryImport() {
  const [rows, setRows] = useState<ZipRow[] | null>(null);
  const [running, setRunning] = useState(false);
  const [log, setLog] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setError(null);
    const res = await fetch('/api/admin/library');
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return setError(data.error || 'Could not list kits');
    setRows(data.zips);
    return data.zips as ZipRow[];
  };

  const run = async (onlyNew: boolean) => {
    setRunning(true);
    setLog([]);
    const list = rows ?? (await load()) ?? [];
    const todo = list.filter((r) => !onlyNew || !r.imported);
    let ok = 0;
    let skipped = 0;
    for (const [i, r] of todo.entries()) {
      const res = await fetch('/api/admin/library', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ zip: r.zip }) });
      const d = await res.json().catch(() => ({}));
      if (res.ok) ok++;
      // ZIPs without a kit manifest are themes, plugins or HTML templates: not an error, just not a kit.
      const notKit = !res.ok && /No manifest/i.test(String(d.error ?? ''));
      if (notKit) skipped++;
      setLog((l) => [`${i + 1}/${todo.length} ${res.ok ? '✓' : notKit ? '–' : '✗'} ${d.kit || r.zip}${res.ok ? ` — ${d.pages} pages, ${d.sections} sections` : notKit ? ' — not a template kit (theme, plugin or HTML file); you can delete it from storage' : ` — ${d.error || res.status}`}`, ...l].slice(0, 200));
    }
    setLog((l) => [`Done: ${ok} kits imported${skipped ? `, ${skipped} files are not template kits` : ''}${todo.length - ok - skipped ? `, ${todo.length - ok - skipped} failed` : ''}.`, ...l]);
    await load();
    setRunning(false);
  };

  const imported = rows?.filter((r) => r.imported).length ?? 0;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base"><Library className="h-4 w-4" /> Template library</CardTitle>
        <CardDescription>Import the kits from storage so their sections can be browsed, mixed and used for generation.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={load} disabled={running}>Check storage</Button>
          <Button size="sm" onClick={() => run(true)} disabled={running}>
            {running && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Import new kits
          </Button>
          <Button variant="ghost" size="sm" onClick={() => run(false)} disabled={running}>Re-import all</Button>
          {rows && <span className="text-sm text-muted-foreground">{imported}/{rows.length} kits imported</span>}
        </div>
        {error && <p className="text-sm text-destructive">{error}</p>}
        {log.length > 0 && (
          <pre className="max-h-48 overflow-auto rounded bg-muted p-2 text-xs" data-testid="library-log">{log.join('\n')}</pre>
        )}
      </CardContent>
    </Card>
  );
}
