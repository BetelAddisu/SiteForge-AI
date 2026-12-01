'use client';

import { useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Loader2, UserPlus } from 'lucide-react';

export function InviteUser() {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const invite = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch('/api/admin/invite', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setMessage({ ok: true, text: `Invitation sent to ${data.email}.` });
        setEmail('');
      } else {
        setMessage({ ok: false, text: data.error || 'Invite failed' });
      }
    } catch {
      setMessage({ ok: false, text: 'Invite failed' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <UserPlus className="h-4 w-4" /> Invite someone
        </CardTitle>
        <CardDescription>They get an email with a link to choose a password.</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={invite} className="flex gap-2">
          <Input
            type="email"
            placeholder="editor@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            aria-label="Email to invite"
          />
          <Button type="submit" disabled={busy}>
            {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Send invite
          </Button>
        </form>
        {message && (
          <p className={`mt-3 text-sm ${message.ok ? 'text-green-600' : 'text-destructive'}`} role="status">
            {message.text}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
