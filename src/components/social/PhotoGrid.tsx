'use client';

/** The imported photos: tick which ones the website and the look use; delete an import. */
import { Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { thumbUrl, type SocialPhotoView, type SocialSourceView } from './types';

const SOURCE_LABEL: Record<string, string> = { instagram: 'Instagram export', upload: 'Uploaded photos', tiktok: 'TikTok', linkedin: 'LinkedIn', facebook: 'Facebook' };

export function PhotoGrid({ projectId, sources, photos, onToggle, onSetAll, onDeleteSource, busy }: {
  projectId: string;
  sources: SocialSourceView[];
  photos: SocialPhotoView[];
  onToggle: (id: string, selected: boolean) => void;
  onSetAll: (selected: boolean) => void;
  onDeleteSource: (id: string) => void;
  busy: boolean;
}) {
  const ticked = photos.filter((p) => p.selected).length;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-medium" data-testid="social-count">{ticked} of {photos.length} photos used</span>
        <Button variant="ghost" size="sm" onClick={() => onSetAll(true)} disabled={busy}>Tick all</Button>
        <Button variant="ghost" size="sm" onClick={() => onSetAll(false)} disabled={busy}>Untick all</Button>
      </div>
      <div className="grid grid-cols-4 gap-2 sm:grid-cols-6 lg:grid-cols-8">
        {photos.map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => onToggle(p.id, !p.selected)}
            aria-pressed={p.selected}
            title={p.caption ?? ''}
            className={`relative aspect-square overflow-hidden rounded-md border-2 bg-muted ${p.selected ? 'border-primary' : 'border-transparent opacity-50 grayscale'}`}
            data-testid="social-photo"
          >
            <img src={thumbUrl(projectId, p.id)} alt={p.caption ?? ''} loading="lazy" className="h-full w-full object-cover" />
            <span className={`absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-bold ${p.selected ? 'bg-primary text-primary-foreground' : 'bg-background/80 text-transparent'}`}>✓</span>
          </button>
        ))}
      </div>
      <ul className="space-y-1 text-sm">
        {/* Imports without photos (pasted text, captions) are listed with the business details instead. */}
        {sources.filter((s) => s.photoCount > 0).map((s) => (
          <li key={s.id} className="flex items-center gap-2 text-muted-foreground">
            <span>{SOURCE_LABEL[s.platform] ?? s.platform}{s.handle ? ` (@${s.handle})` : ''}: {s.photoCount} photo{s.photoCount === 1 ? '' : 's'}, {new Date(s.createdAt).toLocaleDateString()}</span>
            <Button variant="ghost" size="icon" className="h-7 w-7" title="Delete this import and its photos" aria-label="Delete import" onClick={() => onDeleteSource(s.id)} disabled={busy}><Trash2 className="h-4 w-4" /></Button>
          </li>
        ))}
      </ul>
    </div>
  );
}
