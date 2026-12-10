'use client';

/** Settings → Account: what this account used in the last 24 hours, against its daily limits. */
import { useEffect, useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import type { UsageRow } from '@/lib/usage/limits';

interface Usage { rows: UsageRow[]; unlimited: boolean; projects: number; maxProjects: number }

export function UsageCard() {
  const [usage, setUsage] = useState<Usage | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    fetch('/api/usage').then((r) => (r.ok ? r.json() : Promise.reject())).then(setUsage).catch(() => setError(true));
  }, []);

  return (
    <Card className="mt-6" data-testid="usage-card">
      <CardHeader>
        <CardTitle>Daily limits</CardTitle>
        <CardDescription>
          Costly actions count for 24 hours, so the AI and storage stay free for everyone.
          {usage?.unlimited && ' Your account is an admin account: no limits apply.'}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {error && <p className="text-sm text-muted-foreground">Usage could not be loaded.</p>}
        {!usage && !error && <p className="text-sm text-muted-foreground">Loading…</p>}
        {usage && (
          <ul className="grid gap-3 sm:grid-cols-2">
            {usage.rows.map((r) => {
              const pct = usage.unlimited || r.limit === 0 ? 0 : Math.min(100, Math.round((r.used / r.limit) * 100));
              return (
                <li key={r.kind} data-testid={`usage-${r.kind}`}>
                  <div className="flex justify-between text-sm">
                    <span className="first-letter:uppercase">{r.label}</span>
                    <span className="tabular-nums text-muted-foreground">{usage.unlimited ? `${r.used} used` : `${r.used} of ${r.limit}`}</span>
                  </div>
                  {!usage.unlimited && (
                    <div className="mt-1 h-1.5 rounded bg-muted" role="progressbar" aria-label={r.label} aria-valuenow={r.used} aria-valuemin={0} aria-valuemax={r.limit}>
                      <div className={`h-1.5 rounded ${pct >= 100 ? 'bg-red-500' : pct >= 80 ? 'bg-amber-500' : 'bg-primary'}`} style={{ width: `${pct}%` }} />
                    </div>
                  )}
                </li>
              );
            })}
            <li className="text-sm sm:col-span-2" data-testid="usage-projects">
              Projects: <span className="tabular-nums">{usage.unlimited ? usage.projects : `${usage.projects} of ${usage.maxProjects}`}</span>
            </li>
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
