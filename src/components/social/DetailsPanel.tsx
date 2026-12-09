'use client';

/** Profile texts (bio, website, phone…) → the project's business details, only the ticked ones. */
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import type { TextSuggestion } from '@/lib/social/apply';

export function DetailsPanel({ suggestions, busy, onSave }: { suggestions: TextSuggestion[]; busy: boolean; onSave: (accepted: { field: TextSuggestion['field']; value: string }[]) => void }) {
  // Empty fields are ticked; fields that already have a value are not (nothing is overwritten unasked).
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  useEffect(() => setTicked(new Set(suggestions.filter((s) => !s.current).map((s) => s.field))), [suggestions]);
  const chosen = suggestions.filter((s) => ticked.has(s.field));
  return (
    <div className="space-y-3" data-testid="social-details">
      <ul className="space-y-2">
        {suggestions.map((s) => (
          <li key={s.field} className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              className="mt-1"
              checked={ticked.has(s.field)}
              onChange={(e) => setTicked((t) => { const n = new Set(t); if (e.target.checked) n.add(s.field); else n.delete(s.field); return n; })}
              aria-label={s.label}
            />
            <div className="min-w-0">
              <div className="font-medium">{s.label}</div>
              <div className="whitespace-pre-line break-words">{s.value}</div>
              {s.current && <div className="text-xs text-muted-foreground">Now: {s.current.length > 120 ? `${s.current.slice(0, 117)}…` : s.current}</div>}
            </div>
          </li>
        ))}
      </ul>
      <Button onClick={() => onSave(chosen.map((s) => ({ field: s.field, value: s.value })))} disabled={busy || !chosen.length} data-testid="social-save-details">Save {chosen.length} detail{chosen.length === 1 ? '' : 's'}</Button>
      <p className="text-xs text-muted-foreground">Saved details are used when AI writes the page texts and in contact sections.</p>
    </div>
  );
}
