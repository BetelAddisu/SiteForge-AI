'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/database/supabase';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Loader2, AlertCircle } from 'lucide-react';

/**
 * Landing page for invitation (and password-reset) links. Supabase puts the
 * session in the URL; the browser client picks it up automatically.
 */
export default function SetPasswordPage() {
  const router = useRouter();
  const [supabase] = useState(() => createClient());
  const [ready, setReady] = useState(false);
  const [hasSession, setHasSession] = useState(false);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const query = new URLSearchParams(window.location.search);
      const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''));
      let linkError: string | null = query.get('error_description') || hash.get('error_description');
      try {
        if (query.get('token_hash')) {
          // Recommended invite template: {{ .SiteURL }}/set-password?token_hash={{ .TokenHash }}&type=invite
          const type = (query.get('type') || 'invite') as 'invite' | 'recovery' | 'email';
          const { error } = await supabase.auth.verifyOtp({ token_hash: query.get('token_hash')!, type });
          if (error) linkError = error.message;
        } else if (query.get('code')) {
          const { error } = await supabase.auth.exchangeCodeForSession(query.get('code')!);
          if (error) linkError = error.message;
        } else if (hash.get('access_token') && hash.get('refresh_token')) {
          // Default Supabase invite link (implicit flow), which the PKCE browser client ignores.
          const { error } = await supabase.auth.setSession({
            access_token: hash.get('access_token')!,
            refresh_token: hash.get('refresh_token')!,
          });
          if (error) linkError = error.message;
        }
      } catch (err) {
        linkError = err instanceof Error ? err.message : 'Could not open the invitation link';
      }
      // Remove tokens from the address bar.
      if (window.location.search || window.location.hash) {
        window.history.replaceState(null, '', window.location.pathname);
      }
      const { data } = await supabase.auth.getSession();
      if (cancelled) return;
      setHasSession(Boolean(data.session));
      if (!data.session && linkError) setError(linkError);
      setReady(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [supabase]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (password.length < 10) return setError('Use at least 10 characters.');
    if (password !== confirm) return setError('The passwords do not match.');
    setSaving(true);
    const { error } = await supabase.auth.updateUser({ password });
    setSaving(false);
    if (error) return setError(error.message);
    router.push('/dashboard');
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-muted/50 px-4">
      <Card className="w-full max-w-md">
        <CardHeader className="space-y-1">
          <CardTitle className="text-2xl font-bold">Choose your password</CardTitle>
          <CardDescription>Finish setting up your SiteForge account.</CardDescription>
        </CardHeader>
        {!ready ? (
          <CardContent className="flex justify-center py-8">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </CardContent>
        ) : !hasSession ? (
          <CardContent>
            <p className="text-sm text-muted-foreground">
              This link is invalid or has expired. Ask the admin to send a new invitation.
            </p>
            {error && <p className="mt-2 text-xs text-muted-foreground">Details: {error}</p>}
          </CardContent>
        ) : (
          <form onSubmit={submit}>
            <CardContent className="space-y-4">
              {error && (
                <div className="flex items-center gap-2 rounded-lg bg-destructive/10 p-3 text-sm text-destructive">
                  <AlertCircle className="h-4 w-4" />
                  {error}
                </div>
              )}
              <div className="space-y-2">
                <Label htmlFor="password">New password</Label>
                <Input id="password" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
              </div>
              <div className="space-y-2">
                <Label htmlFor="confirm">Repeat password</Label>
                <Input id="confirm" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required />
              </div>
            </CardContent>
            <CardFooter>
              <Button type="submit" className="w-full" disabled={saving}>
                {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Save and continue
              </Button>
            </CardFooter>
          </form>
        )}
      </Card>
    </div>
  );
}
