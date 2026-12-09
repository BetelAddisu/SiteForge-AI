'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft, Loader2, AlertCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import ElementorEditor, { ElementorData } from '@/components/editor/ElementorEditor';
import type { BrandTokens } from '@/lib/preview/render';
import type { EditorNode } from '@/lib/editor/tree';
import { PageBar } from '@/components/editor/PageBar';

interface ProjectData {
  elementorData: ElementorData;
  renderOptions?: { title?: string; brandTokens?: BrandTokens; globalKitPageSettings?: Record<string, unknown>; fontFiles?: { family: string; url: string; format?: string }[] };
  project: {
    id: string;
    businessName: string;
    status: string;
  };
  page: { slug: string; title: string };
  pages: { slug: string; title: string }[];
  hasSharedParts: boolean;
  frame: { before: EditorNode[]; after: EditorNode[] } | null;
  menu: { label: string; href: string; active?: boolean }[] | null;
}

export default function EditorPage() {
  const params = useParams();
  const router = useRouter();
  const projectId = params.id as string;
  
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [projectData, setProjectData] = useState<ProjectData | null>(null);
  const [slug, setSlug] = useState('');
  const dirtyRef = useRef(false);
  const onDirtyChange = useCallback((d: boolean) => { dirtyRef.current = d; }, []);

  useEffect(() => {
    loadProject();
  }, [projectId, slug]);

  const switchPage = (next: string) => {
    if (next === slug) return;
    if (dirtyRef.current && !window.confirm('You have unsaved changes on this page. Leave without saving?')) return;
    dirtyRef.current = false;
    setSlug(next);
  };

  const loadProject = async () => {
    setLoading(true);
    setError(null);
    
    try {
      const response = await fetch(`/api/projects/${projectId}/editor?page=${encodeURIComponent(slug)}`);
      const data = await response.json();
      
      if (!response.ok) {
        throw new Error(data.error || 'Failed to load project');
      }
      
      setProjectData(data);
    } catch (err) {
      console.error('Error loading project:', err);
      setError(err instanceof Error ? err.message : 'Failed to load project');
    } finally {
      setLoading(false);
    }
  };

  const handleSave = async (elementorData: ElementorData) => {
    const response = await fetch(`/api/projects/${projectId}/editor?page=${encodeURIComponent(slug)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ elementorData }),
    });
    
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      throw new Error(data.error || `Failed to save changes (${response.status})`);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <div className="text-center">
          <Loader2 className="h-8 w-8 animate-spin mx-auto mb-4 text-blue-500" />
          <p className="text-slate-500">Loading editor...</p>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <div className="text-center max-w-md">
          <AlertCircle className="h-8 w-8 text-red-500 mx-auto mb-4" />
          <h2 className="text-lg font-semibold mb-2">Failed to Load Project</h2>
          <p className="text-slate-500 mb-4">{error}</p>
          <div className="flex gap-2 justify-center">
            <Button variant="outline" onClick={() => loadProject()}>
              Try Again
            </Button>
            <Button variant="outline" asChild>
              <Link href="/projects">Back to Projects</Link>
            </Button>
          </div>
        </div>
      </div>
    );
  }

  if (!projectData) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <div className="text-center">
          <AlertCircle className="h-8 w-8 text-yellow-500 mx-auto mb-4" />
          <p className="text-slate-500">No project data found</p>
          <Button variant="outline" className="mt-4" asChild>
            <Link href="/projects">Back to Projects</Link>
          </Button>
        </div>
      </div>
    );
  }

  return (
    // Full window: the editor gets all the room (no app sidebar/header around it).
    <div className="fixed inset-0 z-50 flex flex-col bg-white" data-testid="editor-screen">
      <div className="flex flex-wrap items-center gap-2 border-b px-2 py-1">
        <Button variant="ghost" size="sm" asChild title="Back to the project">
          <Link href={`/projects/${projectId}`}><ArrowLeft className="mr-1 h-4 w-4" />Back</Link>
        </Button>
        <span className="max-w-[16rem] truncate text-sm font-semibold" title={projectData.project.businessName}>{projectData.project.businessName}</span>
        <div className="min-w-0 flex-1">
          <PageBar
            projectId={projectId}
            current={projectData.page}
            pages={projectData.pages}
            hasSharedParts={projectData.hasSharedParts}
            onSwitch={switchPage}
            canLeave={() => !dirtyRef.current || window.confirm('You have unsaved changes on this page. Continue without saving them?')}
            onChanged={(next) => { dirtyRef.current = false; if (next !== undefined && next !== slug) setSlug(next); else loadProject(); }}
          />
        </div>
      </div>

      {/* Editor (remounted per page so undo history belongs to one page) */}
      <div className="min-h-0 flex-1">
      <ElementorEditor
        key={projectData.page.slug}
        projectId={projectId}
        initialData={projectData.elementorData}
        renderOptions={projectData.renderOptions}
        frame={projectData.frame ?? undefined}
        menu={projectData.menu ?? undefined}
        onDirtyChange={onDirtyChange}
        isHome={projectData.page.slug === ''}
        onEditShared={(part) => switchPage(part === 'header' ? '__header' : '__footer')}
        onSave={handleSave}
      />
      </div>
    </div>
  );
}
