import Link from 'next/link';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Mail } from 'lucide-react';

/**
 * SiteForge is invite-only for now (decision 1 Dec 2026). Admins invite people
 * from the Admin page; the invitation email leads to /set-password.
 */
export default function SignupPage() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-muted/50 px-4">
      <Card className="w-full max-w-md">
        <CardHeader className="space-y-1">
          <CardTitle className="text-2xl font-bold">Invite only</CardTitle>
          <CardDescription>SiteForge is currently open by invitation.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-sm text-muted-foreground">
          <p className="flex items-start gap-2">
            <Mail className="mt-0.5 h-4 w-4 shrink-0" />
            Ask the admin for an invitation. You&apos;ll get an email with a link to choose your password.
          </p>
        </CardContent>
        <CardFooter>
          <Button asChild className="w-full" variant="outline">
            <Link href="/login">I already have an account</Link>
          </Button>
        </CardFooter>
      </Card>
    </div>
  );
}
