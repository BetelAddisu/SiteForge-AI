'use client';

/** Form messages (contact, booking, newsletter) from the published WordPress pages. */
import { useCallback, useEffect, useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';

interface Message {
  id: number;
  type: string;
  date: string;
  page: { id: number; title: string };
  fields: Record<string, string>;
  mailed: boolean;
}

const TYPE_LABEL: Record<string, string> = { contact: 'Message', booking: 'Booking request', newsletter: 'Newsletter sign-up' };

export function MessagesPanel({ projectId }: { projectId: string }) {
  const [messages, setMessages] = useState<Message[] | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [site, setSite] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const r = await fetch(`/api/projects/${projectId}/messages`);
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || `Error ${r.status}`);
      setMessages(j.messages ?? []);
      setNote(j.note ?? null);
      setSite(j.site ?? null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => { void load(); }, [load]);

  return (
    <Card data-testid="messages-panel">
      <CardHeader>
        <CardTitle>Messages &amp; bookings</CardTitle>
        <CardDescription>
          What visitors sent through the forms on your published pages. They are saved on your WordPress site (wp-admin → SiteForge messages) and emailed to the business email from the project details.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex items-center gap-2">
          <Button type="button" size="sm" variant="outline" onClick={load} disabled={loading}>{loading ? 'Loading…' : 'Refresh'}</Button>
          {site && <a className="text-sm text-primary underline" href={`${site.replace(/\/$/, '')}/wp-admin/edit.php?post_type=siteforge_entry`} target="_blank" rel="noreferrer">Open in WordPress</a>}
        </div>
        {error && <p className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        {note && <p className="text-sm text-muted-foreground">{note}</p>}
        {messages && messages.length === 0 && !note && !error && <p className="text-sm text-muted-foreground">No messages yet.</p>}
        <ul className="space-y-2">
          {messages?.map((m) => (
            <li key={m.id} className="rounded-md border p-3 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium">{TYPE_LABEL[m.type] ?? m.type}{m.fields.name ? ` from ${m.fields.name}` : ''}</span>
                <span className="text-xs text-muted-foreground">{new Date(m.date).toLocaleString()} · {m.page.title}{m.mailed ? '' : ' · email not sent'}</span>
              </div>
              <dl className="mt-2 grid grid-cols-[max-content_1fr] gap-x-3 gap-y-1">
                {Object.entries(m.fields).filter(([k]) => k !== 'name').map(([k, v]) => (
                  <div key={k} className="contents">
                    <dt className="text-muted-foreground capitalize">{k}</dt>
                    <dd className="whitespace-pre-wrap break-words">{k === 'email' ? <a className="underline" href={`mailto:${v}`}>{v}</a> : v}</dd>
                  </div>
                ))}
              </dl>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
