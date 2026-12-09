'use client';

/**
 * After an Instagram export is opened (in the browser): show the photos found, let the user tick
 * which to import (the 30 newest posts are ticked), then upload only those.
 */
import { useEffect, useMemo, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { OpenedExport, ExportFolder } from '@/lib/social/sources/instagram-export';
import { SOCIAL_LIMITS } from '@/lib/social/limits';

const PAGE = 48;
const DEFAULT_TICKED = 30;
const MAX_TICKED = SOCIAL_LIMITS.maxPhotosPerSource;
const FOLDER_LABEL: Record<ExportFolder, string> = { posts: 'Post', profile: 'Profile', reels: 'Reel cover', stories: 'Story', other: 'Other' };

type Photo = OpenedExport['photos'][number];

function Thumb({ photo, ticked, onToggle }: { photo: Photo; ticked: boolean; onToggle: () => void }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let url: string | null = null;
    let live = true;
    photo.load().then((b) => { if (live) { url = URL.createObjectURL(b); setSrc(url); } }).catch(() => undefined);
    return () => { live = false; if (url) URL.revokeObjectURL(url); };
  }, [photo]);
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={ticked}
      title={photo.meta.caption || FOLDER_LABEL[photo.folder]}
      className={`group relative aspect-square overflow-hidden rounded-md border-2 bg-muted ${ticked ? 'border-primary' : 'border-transparent opacity-60'}`}
      data-testid="export-photo"
    >
      {src ? <img src={src} alt="" className="h-full w-full object-cover" /> : <span className="absolute inset-0 animate-pulse bg-muted" />}
      <span className={`absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-bold ${ticked ? 'bg-primary text-primary-foreground' : 'bg-background/80 text-transparent'}`}>✓</span>
      {photo.folder !== 'posts' && <span className="absolute bottom-1 left-1 rounded bg-background/85 px-1 text-[10px]">{FOLDER_LABEL[photo.folder]}</span>}
    </button>
  );
}

export function ExportPicker({ opened, busy, progress, onImport, onCancel }: {
  opened: OpenedExport;
  busy: boolean;
  progress: { done: number; total: number } | null;
  onImport: (photos: Photo[]) => void;
  onCancel: () => void;
}) {
  const [showAll, setShowAll] = useState(false);
  const [limit, setLimit] = useState(PAGE);
  const list = useMemo(() => (showAll ? opened.photos : opened.photos.filter((p) => p.folder === 'posts' || p.folder === 'profile')), [opened, showAll]);
  const [ticked, setTicked] = useState<Set<string>>(() => new Set(opened.photos.filter((p) => p.folder === 'posts').slice(0, DEFAULT_TICKED).map((p) => p.path)));
  const toggle = (path: string) => setTicked((t) => {
    const n = new Set(t);
    if (n.has(path)) n.delete(path);
    else if (n.size < MAX_TICKED) n.add(path);
    return n;
  });
  const chosen = opened.photos.filter((p) => ticked.has(p.path));
  const others = opened.photos.length - opened.photos.filter((p) => p.folder === 'posts' || p.folder === 'profile').length;
  const { profile } = opened;

  return (
    <div className="space-y-3 rounded-lg border p-3" data-testid="export-picker">
      <div className="text-sm">
        <p className="font-medium">
          Found {opened.photos.length} photo{opened.photos.length === 1 ? '' : 's'}
          {profile.username ? <> from <span className="font-semibold">@{profile.username}</span></> : null}
          {profile.name ? <> ({profile.name})</> : null}.
        </p>
        <p className="text-muted-foreground">
          Tick the photos to bring in (up to {MAX_TICKED} at once). Only ticked photos leave this computer.
          {opened.skippedPrivate ? ` ${opened.skippedPrivate} photo(s) from private messages were skipped.` : ''}
        </p>
      </div>
      <div className="grid grid-cols-4 gap-2 sm:grid-cols-6 lg:grid-cols-8">
        {list.slice(0, limit).map((p) => <Thumb key={p.path} photo={p} ticked={ticked.has(p.path)} onToggle={() => toggle(p.path)} />)}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {list.length > limit && <Button variant="outline" size="sm" onClick={() => setLimit((l) => l + PAGE)}>Show more ({list.length - limit})</Button>}
        {others > 0 && <Button variant="ghost" size="sm" onClick={() => setShowAll((v) => !v)}>{showAll ? 'Only posts and profile' : `Also show stories and other photos (${others})`}</Button>}
        <Button variant="ghost" size="sm" onClick={() => setTicked(new Set())}>Untick all</Button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={() => onImport(chosen)} disabled={busy || !chosen.length} data-testid="export-import">
          {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
          {busy && progress ? `Importing ${progress.done} of ${progress.total}…` : `Import ${chosen.length} photo${chosen.length === 1 ? '' : 's'}`}
        </Button>
        <Button variant="outline" onClick={onCancel} disabled={busy}>Cancel</Button>
      </div>
    </div>
  );
}
