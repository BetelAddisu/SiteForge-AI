'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth/context';
import { safeNextPath } from '@/lib/auth/redirect';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Loader2, LogIn, AlertCircle } from 'lucide-react';

export default function LoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const { signIn, signOut } = useAuth();
  const router = useRouter();

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('error') === 'invite-only') {
      setError('This account has no access yet. SiteForge is invite-only; ask the admin for an invitation.');
    }
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    const result = await signIn(email, password);
    
    if (result.error) {
      setError(result.error);
      setLoading(false);
      return;
    }
    // Signed in with Supabase — now check this account may use SiteForge
    // (otherwise the protected page would just bounce back here).
    try {
      const check = await fetch('/api/users', { method: 'POST' });
      if (!check.ok) {
        const data = await check.json().catch(() => ({}));
        await signOut();
        setError(check.status === 403
          ? (data.error || 'This account has no access yet. SiteForge is invite-only; ask the admin for an invitation.')
          : `Signed in, but SiteForge could not load your account (${data.error || check.status}). Try again.`);
        setLoading(false);
        return;
      }
    } catch {
      setError('Could not reach SiteForge. Check your connection and try again.');
      setLoading(false);
      return;
    }
    router.push(safeNextPath(window.location.search, window.location.origin));
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-muted/50 px-4">
      <Card className="w-full max-w-md">
        <CardHeader className="space-y-1">
          <CardTitle className="text-2xl font-bold">Sign in</CardTitle>
          <CardDescription>
            Enter your credentials to access your account
          </CardDescription>
        </CardHeader>
        <form onSubmit={handleSubmit}>
          <CardContent className="space-y-4">
            {error && (
              <div className="flex items-center gap-2 rounded-lg bg-destructive/10 p-3 text-sm text-destructive">
                <AlertCircle className="h-4 w-4" />
                {error}
              </div>
            )}
            
            <div className="space-y-2">
              <Label htmlFor="email">Email</Label>
              <Input
                id="email"
                type="email"
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>
            
            <div className="space-y-2">
              <Label htmlFor="password">Password</Label>
              <Input
                id="password"
                type="password"
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </div>
          </CardContent>
          <CardFooter className="flex flex-col space-y-4">
            <Button type="submit" className="w-full" disabled={loading}>
              {loading ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Signing in...
                </>
              ) : (
                <>
                  <LogIn className="mr-2 h-4 w-4" />
                  Sign in
                </>
              )}
            </Button>
            
            <p className="text-center text-sm text-muted-foreground">
              No account yet?{' '}
              <Link href="/signup" className="text-primary hover:underline">
                SiteForge is invite-only
              </Link>
            </p>
          </CardFooter>
        </form>
      </Card>
    </div>
  );
}
