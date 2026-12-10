'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth/context';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { 
  User, 
  Key, 
  Globe, 
  Shield, 
  Check,
  AlertCircle,
  Save,
  Loader2
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { UsageCard } from '@/components/settings/UsageCard';

export default function SettingsPage() {
  const { user, loading: authLoading, updateProfile } = useAuth();
  const router = useRouter();
  
  // Profile state
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileSaved, setProfileSaved] = useState(false);
  
  // WordPress state
  const [wordpressUrl, setWordpressUrl] = useState('');
  const [wordpressUsername, setWordpressUsername] = useState('');
  const [wordpressAppPassword, setWordpressAppPassword] = useState('');
  const [wpConnected, setWpConnected] = useState(false);
  const [testingWp, setTestingWp] = useState(false);
  const [wpMessage, setWpMessage] = useState<{ ok: boolean; lines: string[] } | null>(null);
  const [savingWp, setSavingWp] = useState(false);
  
  // API Keys state
  const [geminiKey, setGeminiKey] = useState(false);
  const [unsplashKey, setUnsplashKey] = useState(false);
  const [aiProviders, setAiProviders] = useState<{ id: string; label: string; configured: boolean; missing?: string }[]>([]);
  const [aiCheck, setAiCheck] = useState<{ id: string; ok: boolean; ms: number; error?: string }[] | null>(null);
  const [checkingAi, setCheckingAi] = useState(false);
  const runAiCheck = async () => {
    setCheckingAi(true);
    setAiCheck(null);
    try {
      const r = await fetch('/api/admin/ai-check', { method: 'POST' });
      const j = await r.json();
      setAiCheck(r.ok ? j.results : [{ id: 'all', ok: false, ms: 0, error: j.error || `Error ${r.status}` }]);
    } catch (e) {
      setAiCheck([{ id: 'all', ok: false, ms: 0, error: String(e) }]);
    } finally {
      setCheckingAi(false);
    }
  };

  useEffect(() => {
    if (!authLoading && !user) {
      router.push('/login');
      return;
    }
    
    if (user) {
      setName(user.name || '');
      setEmail(user.email);
      
      // Load saved settings
      loadSettings();
    }
  }, [user, authLoading, router]);

  const loadSettings = async () => {
    try {
      const response = await fetch('/api/settings');
      if (response.ok) {
        const data = await response.json();
        if (data.settings) {
          setWordpressUrl(data.settings.wordpressUrl || '');
          setWpConnected(!!data.settings.wordpressConnected);
        }
        if (data.apiKeys) {
          // API keys are server-side env vars; only surface whether they are set
          setGeminiKey(!!data.apiKeys.gemini);
          setUnsplashKey(!!data.apiKeys.unsplash);
          if (Array.isArray(data.apiKeys.aiProviders)) setAiProviders(data.apiKeys.aiProviders);
        }
      }
    } catch (err) {
      console.error('Failed to load settings:', err);
    }
  };

  const handleSaveProfile = async () => {
    setSavingProfile(true);
    const result = await updateProfile({ name, email });
    setSavingProfile(false);
    
    if (!result.error) {
      setProfileSaved(true);
      setTimeout(() => setProfileSaved(false), 3000);
    }
  };

  const testWordPressConnection = async () => {
    setTestingWp(true);
    try {
      const response = await fetch('/api/integrations/wordpress/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: wordpressUrl, username: wordpressUsername, appPassword: wordpressAppPassword }),
      });
      
      const data = await response.json().catch(() => ({}));
      if (response.ok) {
        setWpConnected(true);
        // Save the connection
        const saved = await fetch('/api/settings/wordpress', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: wordpressUrl, username: wordpressUsername, appPassword: wordpressAppPassword }),
        });
        const savedData = await saved.json().catch(() => ({}));
        setWpMessage({
          ok: saved.ok && !(data.warnings?.length),
          lines: [
            `Connected as ${data.user?.name || data.user?.username}.`,
            data.connector ? `SiteForge Connector ${data.connector.version} is active${data.connector.elementorPro ? ' (Elementor Pro found)' : ''}.` : '',
            ...(data.warnings ?? []),
            saved.ok ? '' : `Could not save the connection: ${savedData.error || saved.status}`,
          ].filter(Boolean),
        });
      } else {
        setWpConnected(false);
        setWpMessage({ ok: false, lines: [data.error || `Connection failed (${response.status})`] });
      }
    } catch (err) {
      console.error('WordPress test failed:', err);
      setWpMessage({ ok: false, lines: ['Could not reach SiteForge. Check your internet connection and try again.'] });
    } finally {
      setTestingWp(false);
    }
  };

  if (authLoading) {
    return (
      <div className="flex h-96 items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
      </div>
    );
  }

  if (!user) {
    return null;
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Settings</h1>
        <p className="text-muted-foreground">
          Configure your SiteForge AI account and integrations
        </p>
      </div>

      <Tabs defaultValue="account" className="space-y-4">
        <TabsList>
          <TabsTrigger value="account" className="gap-2">
            <User className="h-4 w-4" />
            Account
          </TabsTrigger>
          <TabsTrigger value="wordpress" className="gap-2">
            <Globe className="h-4 w-4" />
            WordPress
          </TabsTrigger>
          <TabsTrigger value="api" className="gap-2">
            <Key className="h-4 w-4" />
            API Keys
          </TabsTrigger>
        </TabsList>

        {/* Account Settings */}
        <TabsContent value="account">
          <Card>
            <CardHeader>
              <CardTitle>Account Information</CardTitle>
              <CardDescription>
                Manage your account details and preferences.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="name">Name</Label>
                <Input 
                  id="name" 
                  placeholder="Your name" 
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="email">Email</Label>
                <Input 
                  id="email" 
                  type="email" 
                  placeholder="your@email.com" 
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  disabled
                />
                <p className="text-xs text-muted-foreground">
                  Email cannot be changed. Contact support if you need to update it.
                </p>
              </div>
              <div className="flex items-center gap-4">
                <Button onClick={handleSaveProfile} disabled={savingProfile}>
                  {savingProfile ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      Saving...
                    </>
                  ) : profileSaved ? (
                    <>
                      <Check className="mr-2 h-4 w-4" />
                      Saved!
                    </>
                  ) : (
                    <>
                      <Save className="mr-2 h-4 w-4" />
                      Save Changes
                    </>
                  )}
                </Button>
              </div>
            </CardContent>
          </Card>
          <UsageCard />
        </TabsContent>

        {/* WordPress Connection */}
        <TabsContent value="wordpress">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Globe className="h-5 w-5" />
                WordPress Connection
              </CardTitle>
              <CardDescription>
                Connect your WordPress site to publish generated websites with Elementor.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="rounded-lg border bg-muted/40 p-4 text-sm" data-testid="wp-setup-steps">
                <p className="font-medium">Set up (once)</p>
                <ol className="mt-2 list-decimal space-y-1 pl-5 text-muted-foreground">
                  <li>
                    <a className="text-primary underline" href="/downloads/siteforge-connector.zip" download>Download the SiteForge Connector plugin</a>{' '}
                    and install it: WordPress → Plugins → Add New → Upload Plugin → Activate.
                  </li>
                  <li>Create a WordPress user for SiteForge with the <b>Editor</b> role.</li>
                  <li>As that user: Users → Profile → Application Passwords → add one named &quot;SiteForge&quot;, copy it.</li>
                  <li>Enter the site address, username and that Application Password below, then Test connection.</li>
                </ol>
              </div>
              {wpMessage && (
                <div role="status" className={cn('rounded-lg border p-3 text-sm', wpMessage.ok ? 'border-green-500 bg-green-50 text-green-800' : 'border-amber-500 bg-amber-50 text-amber-900')}>
                  {wpMessage.lines.map((l, i) => <p key={i}>{l}</p>)}
                </div>
              )}
              {/* Connection Status */}
              <div className={cn(
                'flex items-center gap-3 rounded-lg border p-4',
                wpConnected ? 'border-green-500 bg-green-50' : 'border-yellow-500 bg-yellow-50'
              )}>
                {wpConnected ? (
                  <>
                    <Check className="h-5 w-5 text-green-600" />
                    <div>
                      <p className="font-medium text-green-800">Connected to WordPress</p>
                      <p className="text-sm text-green-600">{wordpressUrl}</p>
                    </div>
                  </>
                ) : (
                  <>
                    <AlertCircle className="h-5 w-5 text-yellow-600" />
                    <div>
                      <p className="font-medium text-yellow-800">Not Connected</p>
                      <p className="text-sm text-yellow-600">Add your WordPress details below</p>
                    </div>
                  </>
                )}
              </div>

              {/* WordPress URL */}
              <div className="space-y-2">
                <Label htmlFor="wp-url">WordPress URL</Label>
                <Input 
                  id="wp-url" 
                  placeholder="https://yourwebsite.com"
                  value={wordpressUrl}
                  onChange={(e) => setWordpressUrl(e.target.value)}
                />
                <p className="text-xs text-muted-foreground">
                  The URL where your WordPress site is hosted.
                </p>
              </div>

              {/* Username */}
              <div className="space-y-2">
                <Label htmlFor="wp-user">WordPress Username</Label>
                <Input 
                  id="wp-user" 
                  placeholder="admin"
                  value={wordpressUsername}
                  onChange={(e) => setWordpressUsername(e.target.value)}
                />
              </div>

              {/* Application Password */}
              <div className="space-y-2">
                <Label htmlFor="wp-pass">Application Password</Label>
                <Input 
                  id="wp-pass" 
                  type="password"
                  placeholder="xxxx xxxx xxxx xxxx"
                  value={wordpressAppPassword}
                  onChange={(e) => setWordpressAppPassword(e.target.value)}
                />
                <p className="text-xs text-muted-foreground">
                  Create an Application Password in WordPress → Users → Profile → Application Passwords.
                </p>
              </div>

              {/* Test Connection */}
              <Button 
                onClick={testWordPressConnection} 
                disabled={testingWp || !wordpressUrl || !wordpressUsername || !wordpressAppPassword}
              >
                {testingWp ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Testing...
                  </>
                ) : (
                  <>
                    <Globe className="mr-2 h-4 w-4" />
                    Test Connection
                  </>
                )}
              </Button>

              {/* Help */}
              <div className="rounded-lg border bg-muted/50 p-4">
                <h4 className="font-medium">How to get an Application Password:</h4>
                <ol className="mt-2 space-y-1 text-sm text-muted-foreground list-decimal list-inside">
                  <li>Log into your WordPress admin dashboard</li>
                  <li>Go to Users → Profile (or Personal Settings)</li>
                  <li>Scroll to Application Passwords</li>
                  <li>Enter a name (e.g., "SiteForge AI") and click Generate</li>
                  <li>Copy the password and paste it above</li>
                </ol>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* API Keys */}
        <TabsContent value="api">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Key className="h-5 w-5" />
                API Configuration
              </CardTitle>
              <CardDescription>
                Configure your AI and external service API keys.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="gemini">Google Gemini API Key</Label>
                <Input 
                  id="gemini" 
                  type="text"
                  readOnly
                  value={geminiKey ? 'Configured' : 'Not configured'}
                />
                <p className="text-xs text-muted-foreground">
                  Set <code className="rounded bg-muted px-1">GEMINI_API_KEY</code> in your{' '}
                  <a href="https://makersuite.google.com/app/apikey" target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">
                    Google AI Studio
                  </a>{' '}
                  and add it to your hosting environment (e.g. Vercel project settings).
                </p>
              </div>

              <div className="space-y-2" data-testid="ai-providers">
                <Label>AI providers (tried in this order; the next one takes over when one reaches its free daily limit)</Label>
                <ul className="space-y-1 text-sm">
                  {aiProviders.map((p) => {
                    const check = aiCheck?.find((c) => c.id === p.id);
                    return (
                      <li key={p.id} className="flex flex-wrap items-center gap-2">
                        <span className={`inline-block h-2 w-2 rounded-full ${p.configured ? 'bg-green-500' : 'bg-slate-300'}`} />
                        <span className="font-medium">{p.label}</span>
                        <span className="text-muted-foreground">{p.configured ? 'key set' : `not set (${p.missing})`}</span>
                        {check && <span className={check.ok ? 'text-green-700' : 'text-red-700'}>{check.ok ? `answered in ${(check.ms / 1000).toFixed(1)} s` : check.error}</span>}
                      </li>
                    );
                  })}
                </ul>
                {aiCheck?.find((c) => c.id === 'all') && <p className="text-sm text-red-700">{aiCheck.find((c) => c.id === 'all')?.error}</p>}
                <Button type="button" variant="outline" size="sm" onClick={runAiCheck} disabled={checkingAi}>
                  {checkingAi ? 'Testing…' : 'Test AI providers (admin, uses 1 request each)'}
                </Button>
              </div>

              <div className="space-y-2">
                <Label htmlFor="unsplash">Unsplash API Key</Label>
                <Input 
                  id="unsplash" 
                  type="text"
                  readOnly
                  value={unsplashKey ? 'Configured' : 'Not configured'}
                />
                <p className="text-xs text-muted-foreground">
                  Set <code className="rounded bg-muted px-1">UNSPLASH_ACCESS_KEY</code> from{' '}
                  <a href="https://unsplash.com/developers" target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">
                    Unsplash Developers
                  </a>{' '}
                  to enable stock image search.
                </p>
              </div>

              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <Shield className="h-4 w-4" />
                API keys are read from server environment variables and never stored in the database.
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
