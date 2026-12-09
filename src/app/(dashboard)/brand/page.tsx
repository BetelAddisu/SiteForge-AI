'use client';

/** Brand guidelines: one per project. Opens the project's Brand guide tab. */
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Palette, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';

interface Row { projectId: string; name: string; template: string; colors: Record<'primary' | 'secondary' | 'accent' | 'dark' | 'light', string>; headingFont: string; saved: boolean; shared: boolean }

export default function BrandPage() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    fetch('/api/brand').then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.error || `Error ${r.status}`); setRows(j.brands); }).catch((e) => setError(String(e instanceof Error ? e.message : e)));
  }, []);
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold md:text-3xl">Brand guidelines</h1>
          <p className="text-muted-foreground">Every project has its own brand guide: logo versions, colours, fonts and mock-ups, as slides and a share link.</p>
        </div>
        <Button asChild><Link href="/projects/new"><Plus className="mr-1.5 h-4 w-4" />New project</Link></Button>
      </div>
      {error && <p className="text-sm text-destructive">{error}</p>}
      {!rows && !error && <p className="text-sm text-muted-foreground">Loading…</p>}
      {rows && !rows.length && <p className="text-sm text-muted-foreground">No projects yet. Create a project first, then open its Brand guide tab.</p>}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" data-testid="brand-list">
        {rows?.map((r) => (
          <Link key={r.projectId} href={`/projects/${r.projectId}?tab=brand`} className="group">
            <Card className="h-full overflow-hidden transition group-hover:shadow-md">
              <div className="flex h-20">{(['primary', 'secondary', 'accent', 'dark', 'light'] as const).map((k) => <div key={k} className="flex-1" style={{ background: r.colors[k] }} />)}</div>
              <CardContent className="space-y-2 p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate font-semibold">{r.name}</span>
                  <Palette className="h-4 w-4 shrink-0 text-muted-foreground" />
                </div>
                <div className="flex flex-wrap gap-1.5 text-xs">
                  <Badge variant="secondary">{r.template}</Badge>
                  <Badge variant="outline">{r.headingFont}</Badge>
                  {!r.saved && <Badge variant="outline">Not started</Badge>}
                  {r.shared && <Badge>Shared</Badge>}
                </div>
              </CardContent>
            </Card>
          </Link>
        ))}
      </div>
    </div>
  );
}
