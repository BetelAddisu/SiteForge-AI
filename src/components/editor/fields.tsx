'use client';

import { useEffect, useRef } from 'react';
import DOMPurify from 'dompurify';
import { AlignCenter, AlignJustify, AlignLeft, AlignRight, Bold, Italic, Link2, List } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Button } from '@/components/ui/button';
import type { FieldDef } from '@/lib/editor/widget-fields';

export interface FieldProps {
  field: FieldDef;
  value: unknown;
  unit?: unknown;
  /** Identifies the element; resets uncontrolled editors when selection changes. */
  elementId: string;
  onChange: (path: string, value: unknown) => void;
}

const asText = (v: unknown) => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');

export function Field({ field, value, unit, elementId, onChange }: FieldProps) {
  const id = `f-${elementId}-${field.path.replace(/\W/g, '-')}`;
  return (
    <div className="space-y-1.5" data-field={field.path}>
      <Label htmlFor={id} className="text-xs font-medium text-slate-600">
        {field.label}
      </Label>
      <FieldInput id={id} field={field} value={value} unit={unit} elementId={elementId} onChange={onChange} />
    </div>
  );
}

function FieldInput({ id, field, value, unit, elementId, onChange }: FieldProps & { id: string }) {
  switch (field.kind) {
    case 'textarea':
      return <Textarea id={id} rows={3} value={asText(value)} onChange={(e) => onChange(field.path, e.target.value)} />;
    case 'richtext':
      return <RichText id={id} key={`${elementId}:${field.path}`} value={asText(value)} onChange={(html) => onChange(field.path, html)} />;
    case 'url':
      return <Input id={id} type="url" placeholder="https://" value={asText(value)} onChange={(e) => onChange(field.path, e.target.value)} />;
    case 'image': {
      const url = asText(value);
      return (
        <div className="space-y-2">
          {url ? (
             
            <img src={url} alt="" className="h-24 w-full rounded border bg-slate-50 object-contain" />
          ) : (
            <div className="flex h-24 items-center justify-center rounded border border-dashed text-xs text-slate-400">No image</div>
          )}
          <Input id={id} type="url" placeholder="Image URL" value={url} onChange={(e) => onChange(field.path, e.target.value)} />
        </div>
      );
    }
    case 'number': {
      const n = typeof value === 'number' ? value : typeof value === 'string' && value !== '' ? Number(value) : '';
      return (
        <div className="flex items-center gap-2">
          <Input
            id={id}
            type="number"
            className="w-28"
            value={Number.isFinite(n as number) ? (n as number) : ''}
            onChange={(e) => onChange(field.path, e.target.value === '' ? '' : Number(e.target.value))}
          />
          {field.unitPath && <span className="text-xs text-slate-500">{asText(unit) || 'px'}</span>}
        </div>
      );
    }
    case 'color': {
      const v = asText(value);
      const hex = /^#[0-9a-f]{6}$/i.test(v) ? v : '#000000';
      return (
        <div className="flex gap-2">
          <Input
            type="color"
            aria-label={`${field.label} picker`}
            title={v ? v : "Using the kit's colour — pick one to override"}
            className={`h-9 w-12 p-1 ${v ? '' : 'opacity-30'}`}
            value={hex}
            onChange={(e) => onChange(field.path, e.target.value)}
          />
          <Input id={id} placeholder="Kit default" value={v} onChange={(e) => onChange(field.path, e.target.value)} />
          {v && (
            <Button type="button" variant="ghost" size="sm" onClick={() => onChange(field.path, '')} title="Use the kit's colour">
              Reset
            </Button>
          )}
        </div>
      );
    }
    case 'align': {
      const options = [
        ['left', AlignLeft],
        ['center', AlignCenter],
        ['right', AlignRight],
        ['justify', AlignJustify],
      ] as const;
      return (
        <div className="flex gap-1" role="group" id={id}>
          {options.map(([opt, Icon]) => (
            <Button
              key={opt}
              type="button"
              size="sm"
              variant={value === opt ? 'default' : 'outline'}
              className="flex-1"
              aria-pressed={value === opt}
              title={opt}
              onClick={() => onChange(field.path, value === opt ? '' : opt)}
            >
              <Icon className="h-4 w-4" />
            </Button>
          ))}
        </div>
      );
    }
    default:
      return <Input id={id} value={asText(value)} onChange={(e) => onChange(field.path, e.target.value)} />;
  }
}

const SANITIZE = {
  ALLOWED_TAGS: ['p', 'br', 'b', 'strong', 'i', 'em', 'u', 'a', 'ul', 'ol', 'li', 'span', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote'],
  ALLOWED_ATTR: ['href', 'target', 'rel', 'style', 'class'],
};

export function sanitizeRichText(html: string): string {
  return DOMPurify.sanitize(html, SANITIZE) as string;
}

/**
 * Minimal rich-text editor. Uncontrolled while typing (so the caret never
 * jumps); re-initialised when the selected element changes (via `key`).
 */
function RichText({ id, value, onChange }: { id: string; value: string; onChange: (html: string) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const lastEmitted = useRef<string>(value);

  useEffect(() => {
    if (ref.current && value !== lastEmitted.current) {
      ref.current.innerHTML = sanitizeRichText(value);
      lastEmitted.current = value;
    }
  }, [value]);

  useEffect(() => {
    if (ref.current) ref.current.innerHTML = sanitizeRichText(value);
    // initial only; later updates handled above
     
  }, []);

  const emit = () => {
    if (!ref.current) return;
    const html = sanitizeRichText(ref.current.innerHTML);
    lastEmitted.current = html;
    onChange(html);
  };

  const exec = (cmd: string, arg?: string) => {
    ref.current?.focus();
    document.execCommand(cmd, false, arg);
    emit();
  };

  return (
    <div className="rounded-md border">
      <div className="flex gap-1 border-b bg-slate-50 p-1">
        <Button type="button" variant="ghost" size="sm" className="h-7 w-7 p-0" title="Bold" onMouseDown={(e) => e.preventDefault()} onClick={() => exec('bold')}>
          <Bold className="h-3.5 w-3.5" />
        </Button>
        <Button type="button" variant="ghost" size="sm" className="h-7 w-7 p-0" title="Italic" onMouseDown={(e) => e.preventDefault()} onClick={() => exec('italic')}>
          <Italic className="h-3.5 w-3.5" />
        </Button>
        <Button type="button" variant="ghost" size="sm" className="h-7 w-7 p-0" title="Bullet list" onMouseDown={(e) => e.preventDefault()} onClick={() => exec('insertUnorderedList')}>
          <List className="h-3.5 w-3.5" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-7 w-7 p-0"
          title="Link"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            const url = window.prompt('Link address (https://…)');
            if (url && /^(https?:|mailto:|tel:|#|\/)/i.test(url.trim())) exec('createLink', url.trim());
          }}
        >
          <Link2 className="h-3.5 w-3.5" />
        </Button>
      </div>
      <div
        id={id}
        ref={ref}
        role="textbox"
        aria-multiline="true"
        contentEditable
        suppressContentEditableWarning
        className="prose prose-sm max-h-72 min-h-[96px] overflow-auto p-2 text-sm focus:outline-none"
        onInput={emit}
        onBlur={emit}
      />
    </div>
  );
}
