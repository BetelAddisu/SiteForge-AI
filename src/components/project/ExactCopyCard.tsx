'use client';

/** Shown on projects that hold an exact copy of a website: link to its editor. */
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Copy } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';

export function ExactCopyCard({ projectId }: { projectId: string }) {
  const [pages, setPages] = useState<{ slug: string; title: string; sourceUrl: string }[]>([]);
  useEffect(() => { fetch(`/api/projects/${projectId}/copy`).then((r) => r.json()).then((j) => setPages(j.pages ?? [])).catch(() => {}); }, [projectId]);
  if (!pages.length) return null;
  let host = '';
  try { host = new URL(pages[0].sourceUrl).hostname; } catch { /* ignore */ }
  return (
    <Card className="border-violet-200 bg-gradient-to-br from-violet-50 to-white" data-testid="exact-copy-card">
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><Copy className="h-5 w-5 text-violet-600" /> Exact copy of {host}</CardTitle>
        <CardDescription>{pages.length} page{pages.length === 1 ? '' : 's'}: {pages.map((p) => p.title).join(', ')}. Change texts, images and forms, then publish to WordPress.</CardDescription>
      </CardHeader>
      <CardContent><Button asChild><Link href={`/projects/${projectId}/copy`}>Open the exact-copy editor</Link></Button></CardContent>
    </Card>
  );
}
