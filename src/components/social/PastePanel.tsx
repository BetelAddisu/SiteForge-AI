'use client';

/**
 * Text from LinkedIn, TikTok or Facebook, pasted by hand (their APIs are not open to us, PRD 06 §2).
 * The text is read here in the browser; only the picked-out details are sent, as an import whose
 * details then show under "Business details from the profile", to tick and save like any other.
 */
import { useMemo, useState } from 'react';
import { ClipboardPaste } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { profileFromPastedText } from '@/lib/social/sources/pasted-text';
import type { ImportedProfile, SocialLinkPlatform } from '@/lib/social/types';

const PLATFORMS: { id: SocialLinkPlatform; label: string }[] = [
  { id: 'linkedin', label: 'LinkedIn' },
  { id: 'tiktok', label: 'TikTok' },
  { id: 'facebook', label: 'Facebook' },
  { id: 'instagram', label: 'Instagram' },
];

export function PastePanel({ disabled, onAdd }: { disabled: boolean; onAdd: (platform: SocialLinkPlatform, profile: ImportedProfile) => Promise<boolean> }) {
  const [platform, setPlatform] = useState<SocialLinkPlatform>('linkedin');
  const [text, setText] = useState('');
  const [url, setUrl] = useState('');
  const found = useMemo(() => profileFromPastedText({ text, profileUrl: url, platform }), [text, url, platform]);
  const parts = [
    found.bio && 'about text',
    found.services?.length && `${found.services.length} service${found.services.length === 1 ? '' : 's'}`,
    found.email && 'email',
    found.phone && 'phone',
    found.website && 'website',
    ...Object.keys(found.links ?? {}).map((k) => `${PLATFORMS.find((p) => p.id === k)?.label ?? k} link`),
  ].filter(Boolean);

  const add = async () => {
    if (await onAdd(platform, found)) { setText(''); setUrl(''); }
  };

  return (
    <div className="space-y-2 rounded-lg border p-3" data-testid="social-paste">
      <div className="flex items-center gap-2 font-medium"><ClipboardPaste className="h-4 w-4" /> Text from LinkedIn, TikTok or Facebook</div>
      <p className="text-xs text-muted-foreground">Copy the client&apos;s “About” or bio text and paste it here. A list with dashes or bullets is read as their services; email, phone and links are picked out. Nothing is saved until you tick it below.</p>
      <div className="flex flex-wrap gap-2">
        <select className="h-9 rounded-md border bg-background px-2 text-sm" value={platform} onChange={(e) => setPlatform(e.target.value as SocialLinkPlatform)} aria-label="Platform" data-testid="social-paste-platform">
          {PLATFORMS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
        </select>
        <input className="h-9 min-w-0 flex-1 rounded-md border bg-background px-2 text-sm" placeholder="Profile link (optional)" value={url} onChange={(e) => setUrl(e.target.value)} maxLength={300} data-testid="social-paste-url" />
      </div>
      <textarea className="min-h-[96px] w-full rounded-md border bg-background p-2 text-sm" placeholder="Paste the about / bio text…" value={text} onChange={(e) => setText(e.target.value)} maxLength={5000} data-testid="social-paste-text" />
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" disabled={disabled || !parts.length} onClick={() => void add()} data-testid="social-paste-add">Read the text</Button>
        <span className="text-xs text-muted-foreground">{parts.length ? `Found: ${parts.join(', ')}.` : text || url ? 'Nothing found yet.' : ''}</span>
      </div>
    </div>
  );
}
