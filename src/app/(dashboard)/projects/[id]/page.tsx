'use client';

import { useState, useEffect } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { MessagesPanel } from '@/components/project/MessagesPanel';
import { PlanCard } from '@/components/project/PlanCard';
import { ExactCopyCard } from '@/components/project/ExactCopyCard';
import { BrandCard } from '@/components/project/BrandCard';
import { SocialStudio } from '@/components/social/SocialStudio';
import { BrandStudio } from '@/components/brand/BrandStudio';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { 
  ArrowLeft, 
  Edit, 
  Sparkles, 
  Eye, 
  Send, 
  Loader2, 
  CheckCircle,
  AlertCircle,
  RefreshCw,
  ExternalLink,
  Settings,
  FileText
} from 'lucide-react';

interface Project {
  id: string;
  businessName: string;
  industry: string | null;
  description: string | null;
  stylePreset: string | null;
  status: string;
  previewImage: string | null;
  createdAt: string;
  templateId: string | null;
  generatedContent: {
    homepage?: {
      hero?: { heading?: string; subheading?: string; ctaText?: string };
      about?: { heading?: string; paragraphs?: string[] };
      services?: Array<{ title?: string; description?: string }>;
    };
  } | null;
  elementorData: unknown | null;
}

interface GenerationProgress {
  step: string;
  progress: number;
  status: string;
}

const STEPS = [
  'Initializing',
  'Analyzing Business',
  'Selecting Templates',
  'Generating Content',
  'Applying Brand',
  'Modifying JSON',
  'Validating',
  'Generating Preview',
  'Ready',
];

interface ContentFormState {
  heroHeading: string;
  heroSubheading: string;
  heroCta: string;
  aboutHeading: string;
  aboutParagraphs: string;
  services: Array<{ title: string; description: string }>;
}

const emptyContentForm: ContentFormState = {
  heroHeading: '',
  heroSubheading: '',
  heroCta: '',
  aboutHeading: '',
  aboutParagraphs: '',
  services: [],
};

function CopyLayoutCard({ projectId, onDone }: { projectId: string; onDone: () => void | Promise<void> }) {
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const run = async () => {
    if (!window.confirm('Copying a layout replaces the current page of this project. Continue?')) return;
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch(`/api/projects/${projectId}/import-url`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Copy failed');
      setMessage({ ok: true, text: `Copied ${data.sections?.length ?? 0} sections (${(data.sections ?? []).join(', ')}) and the site's colours/fonts. Your text was written for your business; images are placeholders to replace.` });
      await onDone();
    } catch (e) {
      setMessage({ ok: false, text: e instanceof Error ? e.message : 'Copy failed' });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card data-testid="copy-layout">
      <CardHeader>
        <CardTitle>Copy the layout of a website</CardTitle>
        <CardDescription>Paste a page you like. SiteForge copies its structure, colours and fonts; the text is written for your business and images become placeholders. Your current page is replaced.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex gap-2">
          <Input placeholder="https://example.com" value={url} onChange={(e) => setUrl(e.target.value)} aria-label="Website address" />
          <Button onClick={run} disabled={busy || !url.trim()}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Copy layout'}</Button>
        </div>
        {message && <p role="status" className={`text-sm ${message.ok ? 'text-green-700' : 'text-red-600'}`}>{message.text}</p>}
        <p className="text-xs text-muted-foreground">Only copy layouts you are allowed to reuse. Text and images are never copied.</p>
      </CardContent>
    </Card>
  );
}

export default function ProjectDetailPage() {
  const params = useParams();
  const router = useRouter();
  const projectId = params.id as string;
  
  const [project, setProject] = useState<Project | null>(null);
  const [tab, setTab] = useState('overview');
  // Deep link to a tab, e.g. /projects/:id?tab=brand (from the sidebar's Brand guidelines page).
  useEffect(() => { const t = new URLSearchParams(window.location.search).get('tab'); if (t) setTab(t); }, []);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [progress, setProgress] = useState<GenerationProgress | null>(null);
  const [isEditing, setIsEditing] = useState(false);
  const [editData, setEditData] = useState({
    businessName: '',
    industry: '',
    description: '',
  });
  const [contentForm, setContentForm] = useState<ContentFormState>(emptyContentForm);
  const [savingContent, setSavingContent] = useState(false);
  const [contentSaveMessage, setContentSaveMessage] = useState<string | null>(null);
  const [regeneratingPreview, setRegeneratingPreview] = useState(false);
  const [previewRefreshKey, setPreviewRefreshKey] = useState(0);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [publishing, setPublishing] = useState(false);
  // Which pages to send (Publish tab): unfinished pages can stay unsent, finished ones aren't re-sent.
  const [sendPages, setSendPages] = useState<{ slug: string; title: string; lastSent: string | null; editedSinceSent: boolean }[]>([]);
  const [selectedSend, setSelectedSend] = useState<Set<string>>(new Set());
  const loadSendPages = async () => {
    const j = await fetch(`/api/projects/${projectId}/pages`).then((r) => r.json()).catch(() => null);
    if (!j?.pages) return;
    setSendPages(j.pages);
    setSelectedSend(new Set(j.pages.filter((p: { editedSinceSent: boolean }) => p.editedSinceSent).map((p: { slug: string }) => p.slug)));
  };
  useEffect(() => { void loadSendPages(); }, [projectId]);
  const [publishError, setPublishError] = useState<string | null>(null);
  const [publishSuccess, setPublishSuccess] = useState<string | null>(null);

  useEffect(() => {
    loadProject();
  }, [projectId]);

  const loadProject = async () => {
    try {
      const response = await fetch(`/api/projects/${projectId}`);
      if (response.ok) {
        const data = await response.json();
        setProject(data.project);
        setEditData({
          businessName: data.project.businessName || '',
          industry: data.project.industry || '',
          description: data.project.description || '',
        });

        const homepage = data.project.generatedContent?.homepage;
        if (homepage) {
          setContentForm({
            heroHeading: homepage.hero?.heading || '',
            heroSubheading: homepage.hero?.subheading || '',
            heroCta: homepage.hero?.ctaText || '',
            aboutHeading: homepage.about?.heading || '',
            aboutParagraphs: (homepage.about?.paragraphs || []).join('\n\n'),
            services: (homepage.services || []).map((s: { title?: string; description?: string }) => ({
              title: s.title || '',
              description: s.description || '',
            })),
          });
        }
      } else {
        router.push('/projects');
      }
    } catch (err) {
      console.error('Failed to load project:', err);
      router.push('/projects');
    } finally {
      setLoading(false);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const response = await fetch(`/api/projects/${projectId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          businessName: editData.businessName,
          industry: editData.industry,
          description: editData.description,
        }),
      });
      
      if (response.ok) {
        const data = await response.json();
        setProject(data.project);
        setIsEditing(false);
      }
    } catch (err) {
      console.error('Failed to save project:', err);
    } finally {
      setSaving(false);
    }
  };

  const handleGenerate = async () => {
    if (!project) return;
    
    setGenerating(true);
    setProgress({ step: 'Starting...', progress: 0, status: 'Initializing' });
    
    try {
      const response = await fetch('/api/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId: project.id,
          businessName: project.businessName,
          industry: project.industry,
          description: project.description,
          stylePreset: project.stylePreset,
          selectedTemplates: project.templateId ? [project.templateId] : undefined,
        }),
      });

      const data = await response.json();
      
      if (!response.ok) {
        throw new Error(data.error || 'Generation failed');
      }

      if (data.success) {
        setProgress({ step: 'Complete', progress: 100, status: 'READY_FOR_PUBLISH' });
        await loadProject();
      } else if (data.error) {
        throw new Error(data.error);
      }
    } catch (err) {
      console.error('Generation error:', err);
      setProgress({
        step: 'Error',
        progress: 0,
        status: err instanceof Error ? err.message : 'Generation failed',
      });
    } finally {
      setGenerating(false);
    }
  };

  const handleSaveContent = async () => {
    if (!project) return;
    
    setSavingContent(true);
    setContentSaveMessage(null);
    
    try {
      // Convert form fields back to generatedContent structure
      const paragraphs = contentForm.aboutParagraphs.split('\n\n').filter(p => p.trim());
      const generatedContent = {
        homepage: {
          hero: {
            heading: contentForm.heroHeading,
            subheading: contentForm.heroSubheading,
            ctaText: contentForm.heroCta,
          },
          about: {
            heading: contentForm.aboutHeading,
            paragraphs,
          },
        },
        services: contentForm.services.map(s => ({
          title: s.title,
          description: s.description,
        })),
      };
      
      const response = await fetch(`/api/projects/${project.id}/apply-content`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ generatedContent }),
      });

      const data = await response.json();
      
      if (!response.ok) {
        throw new Error(data.error || 'Failed to save content');
      }
      
      setContentSaveMessage('Content saved and applied to your website!');
      await loadProject();
    } catch (err) {
      console.error('Save content error:', err);
      setContentSaveMessage(err instanceof Error ? err.message : 'Failed to save content');
    } finally {
      setSavingContent(false);
    }
  };

  const handleRegeneratePreview = async () => {
    if (!project) return;
    
    setRegeneratingPreview(true);
    setPreviewError(null);
    
    try {
      const response = await fetch(`/api/projects/${project.id}/preview`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });

      const data = await response.json();
      
      if (!response.ok) {
        throw new Error(data.error || 'Failed to regenerate preview');
      }
      
      await loadProject();
    } catch (err) {
      console.error('Regenerate preview error:', err);
      setPreviewError(err instanceof Error ? err.message : 'Failed to regenerate preview');
    } finally {
      setRegeneratingPreview(false);
    }
  };

  const [publishLinks, setPublishLinks] = useState<{ link: string; editLink: string } | null>(null);
  const handlePublish = async (mode: 'draft' | 'publish' = 'draft') => {
    if (!project) return;
    
    setPublishing(true);
    setPublishError(null);
    setPublishSuccess(null);
    setPublishLinks(null);
    
    try {
      // One request per page (each may copy images; this keeps every request short).
      const pages = sendPages.length ? sendPages.filter((p) => selectedSend.has(p.slug)) : [{ slug: '', title: 'Home' }];
      if (!pages.length) throw new Error('Tick at least one page to send.');
      let images = 0;
      let failedImages = 0;
      let home: { link: string; editLink: string } | null = null;
      let lastStatus = '';
      let fontsNeedUpdate = false;
      for (const [i, pg] of pages.entries()) {
        if (pages.length > 1) setPublishSuccess(`Sending page ${i + 1} of ${pages.length}: ${pg.title}…`);
        const response = await fetch(`/api/projects/${project.id}/publish`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status: mode, importImages: true, page: pg.slug }),
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(`${pages.length > 1 ? `${pg.title}: ` : ''}${data.error || 'Failed to publish'}`);
        images += data.page?.images?.imported ?? 0;
        failedImages += data.page?.images?.failed ?? 0;
        lastStatus = data.page?.status ?? lastStatus;
        if (data.connector?.fontsNeedUpdate) fontsNeedUpdate = true;
        if (pg.slug === '' && data.page?.link) home = { link: data.page.link, editLink: data.page.editLink };
      }
      let menuNote = '';
      if (sendPages.length > 1) {
        const m = await fetch(`/api/projects/${project.id}/publish-menu`, { method: 'POST' });
        const mj = await m.json().catch(() => ({}));
        menuNote = m.ok ? ` Menu updated with ${mj.menu?.count ?? pages.length} pages.` : ` Menu not updated: ${mj.error || m.status}.`;
      }
      setPublishSuccess(
        `${lastStatus === 'publish' ? 'Published' : 'Saved as drafts'} on WordPress${pages.length > 1 ? ` (${pages.length} pages)` : ''}.` +
        (images || failedImages ? ` Images copied to your Media Library: ${images}${failedImages ? ` (${failedImages} could not be copied)` : ''}.` : '') + menuNote +
        (fontsNeedUpdate ? ' Your uploaded fonts or the Amharic font were not sent: update the SiteForge Connector plugin to 1.5 (Settings → WordPress → download, then Plugins → Add New → Upload → Replace) and send again.' : '')
      );
      if (home) setPublishLinks(home);
      void loadSendPages();
      await loadProject();
    } catch (err) {
      console.error('Publish error:', err);
      setPublishError(err instanceof Error ? err.message : 'Failed to publish');
    } finally {
      setPublishing(false);
    }
  };

  const getStatusBadge = (status: string | null) => {
    switch (status) {
      case 'DRAFT':
        return <Badge variant="secondary">Draft</Badge>;
      case 'GENERATING':
        return <Badge variant="default" className="bg-blue-500">Generating</Badge>;
      case 'PREVIEW':
        return <Badge variant="default" className="bg-green-500">Preview Ready</Badge>;
      case 'PUBLISHED':
        return <Badge variant="default" className="bg-primary">Published</Badge>;
      case 'FAILED':
        return <Badge variant="destructive">Failed</Badge>;
      default:
        return <Badge variant="secondary">Draft</Badge>;
    }
  };

  if (loading) {
    return (
      <div className="flex h-96 items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!project) {
    return (
      <div className="flex h-96 flex-col items-center justify-center gap-4">
        <h2 className="text-2xl font-bold">Project not found</h2>
        <Button asChild><Link href="/projects">Back to Projects</Link></Button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 items-center gap-4">
          <Button variant="ghost" size="icon" asChild>
            <Link href="/projects">
              <ArrowLeft className="h-4 w-4" />
            </Link>
          </Button>
          <div>
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="text-2xl font-bold tracking-tight md:text-3xl">{project.businessName}</h1>
              {getStatusBadge(project.status)}
            </div>
            <p className="text-muted-foreground capitalize">
              {project.industry} • Created {new Date(project.createdAt).toLocaleDateString()}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => setIsEditing(!isEditing)}>
            <Edit className="mr-2 h-4 w-4" />
            {isEditing ? 'Cancel Edit' : 'Edit'}
          </Button>
          <Button onClick={handleGenerate} disabled={generating || project.status === 'GENERATING'}>
            {generating ? (
              <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Generating...</>
            ) : (
              <><Sparkles className="mr-2 h-4 w-4" />Generate Website</>
            )}
          </Button>
          {(project.elementorData as object | null) && (
            <Button variant="default" asChild>
              <Link href={`/projects/${project.id}/editor`}>
                <Edit className="mr-2 h-4 w-4" />
                Open Visual Editor
              </Link>
            </Button>
          )}
        </div>
      </div>

      {/* Generation Progress */}
      {generating && progress && (
        <Card className="border-blue-200 bg-blue-50">
          <CardContent className="py-4">
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium">{progress.step}</span>
                <span className="text-sm text-muted-foreground">{progress.progress}%</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-blue-200">
                <div 
                  className="h-full rounded-full bg-blue-600 transition-all duration-500"
                  style={{ width: `${progress.progress}%` }}
                />
              </div>
              <div className="space-y-1">
                {STEPS.map((step, i) => {
                  const stepProgress = Math.round((i / STEPS.length) * 100);
                  const isComplete = progress.progress >= stepProgress;
                  const isCurrent = progress.progress >= stepProgress - 10 && progress.progress < stepProgress + 10;
                  return (
                    <div key={step} className="flex items-center gap-2 text-sm">
                      {isComplete ? (
                        <CheckCircle className="h-4 w-4 text-green-600" />
                      ) : isCurrent ? (
                        <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
                      ) : (
                        <div className="h-4 w-4 rounded-full border-2 border-muted" />
                      )}
                      <span className={isComplete ? 'text-foreground' : 'text-muted-foreground'}>{step}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Generation Error */}
      {progress?.status === 'Error' && (
        <Card className="border-red-200 bg-red-50">
          <CardContent className="flex items-center gap-3 py-4">
            <AlertCircle className="h-5 w-5 text-red-600" />
            <p className="text-red-700">{progress.step}</p>
            <Button variant="outline" size="sm" className="ml-auto" onClick={() => setProgress(null)}>
              Dismiss
            </Button>
          </CardContent>
        </Card>
      )}

      {/* Tabs */}
      <Tabs value={tab} onValueChange={setTab} className="space-y-4">
        <TabsList className="h-auto max-w-full flex-wrap justify-start">
          <TabsTrigger value="overview" data-testid="tab-overview">Overview</TabsTrigger>
          <TabsTrigger value="content">Content</TabsTrigger>
          <TabsTrigger value="preview">Preview</TabsTrigger>
          <TabsTrigger value="publish">Publish</TabsTrigger>
          <TabsTrigger value="social" data-testid="tab-social">Social</TabsTrigger>
          <TabsTrigger value="brand" data-testid="tab-brand">Brand guide</TabsTrigger>
          <TabsTrigger value="messages">Messages</TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="space-y-4">
          <ExactCopyCard projectId={projectId} />
          <PlanCard projectId={projectId} hasSite={Boolean(project.elementorData)} onDone={loadProject} onShowPreview={() => { setPreviewRefreshKey((k) => k + 1); setTab('preview'); }} language={((project as { businessInfo?: { contentPreferences?: { language?: string } } | null }).businessInfo?.contentPreferences?.language) ?? undefined} />
          <BrandCard projectId={projectId} logo={(project as { logo?: string | null }).logo ?? null} onDone={loadProject} />
          <Card>
            <CardHeader>
              <CardTitle>Project Details</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {isEditing ? (
                <div className="space-y-4">
                  <div className="space-y-2">
                    <Label>Business Name</Label>
                    <Input 
                      value={editData.businessName}
                      onChange={(e) => setEditData({ ...editData, businessName: e.target.value })}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label>Industry</Label>
                    <Input 
                      value={editData.industry}
                      onChange={(e) => setEditData({ ...editData, industry: e.target.value })}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label>Description</Label>
                    <Textarea 
                      rows={4}
                      value={editData.description}
                      onChange={(e) => setEditData({ ...editData, description: e.target.value })}
                    />
                  </div>
                  <div className="flex gap-2">
                    <Button onClick={handleSave} disabled={saving}>
                      {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                      Save Changes
                    </Button>
                    <Button variant="outline" onClick={() => setIsEditing(false)}>
                      Cancel
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  <div>
                    <h4 className="text-sm font-medium text-muted-foreground">Business Name</h4>
                    <p>{project.businessName}</p>
                  </div>
                  <div>
                    <h4 className="text-sm font-medium text-muted-foreground">Industry</h4>
                    <p className="capitalize">{project.industry || 'Not specified'}</p>
                  </div>
                  <div>
                    <h4 className="text-sm font-medium text-muted-foreground">Description</h4>
                    <p className="text-muted-foreground">{project.description || 'No description'}</p>
                  </div>
                  <div>
                    <h4 className="text-sm font-medium text-muted-foreground">Style</h4>
                    <p className="capitalize">{project.stylePreset || 'modern'}</p>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="content">
          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Edit your text</CardTitle>
                <CardDescription>All text, images and sections are edited in the Visual Editor: click anything on the page to change it.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {project.elementorData ? (
                  <Button asChild>
                    <Link href={`/projects/${project.id}/editor`}>Open the Visual Editor</Link>
                  </Button>
                ) : (
                  <Button onClick={handleGenerate} disabled={generating}>
                    <Sparkles className="mr-2 h-4 w-4" />
                    Generate the website first
                  </Button>
                )}
                <p className="text-xs text-muted-foreground">To start over with fresh text, use Generate Website again (your current page is replaced).</p>
              </CardContent>
            </Card>
            <CopyLayoutCard projectId={project.id} onDone={loadProject} />
          </div>
        </TabsContent>
        <TabsContent value="preview">
          <Card>
            <CardHeader>
              <CardTitle>Website Preview</CardTitle>
              <CardDescription>Live rendering of your generated website</CardDescription>
            </CardHeader>
            <CardContent>
              {previewError && (
                <div className="mb-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">
                  {previewError}
                </div>
              )}
              {project.elementorData ? (
                <div className="space-y-4">
                  <div className="rounded-lg border bg-muted overflow-hidden" style={{ height: '600px' }}>
                    <iframe
                      key={previewRefreshKey}
                      src={`/api/projects/${projectId}/render`}
                      title="Website Preview"
                      className="w-full h-full border-0"
                      // Scripts on (animations, carousels, menus between pages); no same-origin, so the page can't reach the app.
                      sandbox="allow-scripts allow-forms"
                    />
                  </div>
                  <p className="text-xs text-muted-foreground">
                    This renders your actual generated Elementor content directly - not a screenshot. Widget
                    types not yet supported by the preview renderer show as a labeled placeholder instead of
                    being silently skipped.
                  </p>
                  <div className="flex gap-2">
                    <Button
                      variant="outline"
                      onClick={() => window.open(`/api/projects/${projectId}/render`, '_blank')}
                    >
                      <Eye className="mr-2 h-4 w-4" />
                      Open Full Size
                    </Button>
                    <Button
                      variant="outline"
                      onClick={() => setPreviewRefreshKey((k) => k + 1)}
                    >
                      <RefreshCw className="mr-2 h-4 w-4" />
                      Refresh Preview
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center py-12 text-center">
                  <Eye className="h-12 w-12 text-muted-foreground mb-4" />
                  <h3 className="text-lg font-medium">Preview Not Available</h3>
                  <p className="text-muted-foreground mt-2 max-w-md">
                    Generate your website first to see the preview.
                  </p>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="social">
          <SocialStudio projectId={projectId} onSiteChanged={loadProject} />
        </TabsContent>

        <TabsContent value="brand">
          <BrandStudio projectId={projectId} />
        </TabsContent>

        <TabsContent value="messages">
          <MessagesPanel projectId={projectId} />
        </TabsContent>

        <TabsContent value="publish">
          <Card>
            <CardHeader>
              <CardTitle>Publish to WordPress</CardTitle>
              <CardDescription>Deploy your website to your WordPress site</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {publishError && (
                <div className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">
                  {publishError}
                </div>
              )}
              {publishLinks && (
                <p className="text-sm">
                  <a className="text-primary underline" href={publishLinks.link} target="_blank" rel="noreferrer">Open the page</a>
                  {' · '}
                  <a className="text-primary underline" href={publishLinks.editLink} target="_blank" rel="noreferrer">Edit in Elementor</a>
                </p>
              )}
              {publishSuccess && (
                <div className="rounded-md border border-green-200 bg-green-50 p-3 text-sm text-green-700">
                  {publishSuccess}
                </div>
              )}
              {project.status === 'PREVIEW' || project.status === 'PUBLISHED' ? (
                <div className="space-y-4">
                  <div className="rounded-lg border border-green-200 bg-green-50 p-4">
                    <div className="flex items-center gap-2">
                      <CheckCircle className="h-5 w-5 text-green-600" />
                      <p className="font-medium text-green-800">Your website is ready!</p>
                    </div>
                    <p className="text-sm text-green-700 mt-2">
                      {project.status === 'PUBLISHED' 
                        ? 'Your website has been published to WordPress. Publishing again updates the live page.'
                        : 'Your website preview is ready. Publish it to your WordPress site.'}
                    </p>
                  </div>
                  {sendPages.length > 1 && (
                    <div className="rounded-lg border p-3" data-testid="send-pages">
                      <div className="mb-2 flex items-center justify-between">
                        <p className="text-sm font-medium">Pages to send</p>
                        <div className="flex gap-2 text-xs">
                          <button type="button" className="underline" onClick={() => setSelectedSend(new Set(sendPages.map((p) => p.slug)))}>All</button>
                          <button type="button" className="underline" onClick={() => setSelectedSend(new Set(sendPages.filter((p) => p.editedSinceSent).map((p) => p.slug)))}>Only changed</button>
                          <button type="button" className="underline" onClick={() => setSelectedSend(new Set())}>None</button>
                        </div>
                      </div>
                      <ul className="space-y-1">
                        {sendPages.map((p) => (
                          <li key={p.slug || 'home'}>
                            <label className="flex items-center gap-2 text-sm">
                              <input type="checkbox" checked={selectedSend.has(p.slug)} onChange={(e) => setSelectedSend((prev) => { const n = new Set(prev); if (e.target.checked) n.add(p.slug); else n.delete(p.slug); return n; })} />
                              <span className="font-medium">{p.title}</span>
                              <span className="text-xs text-muted-foreground">
                                {p.lastSent ? `sent ${new Date(p.lastSent).toLocaleString()}` : 'never sent'}
                                {p.lastSent && p.editedSinceSent ? ' · edited since' : ''}
                              </span>
                            </label>
                          </li>
                        ))}
                      </ul>
                      <p className="mt-2 text-xs text-muted-foreground">Ticked by default: pages that are new or edited since you last sent them. The site menu always lists every page already on WordPress.</p>
                    </div>
                  )}
                  <div className="flex gap-2">
                    <Button onClick={() => handlePublish('draft')} disabled={publishing}>
                      {publishing ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />}
                      Send to WordPress as draft
                    </Button>
                    <Button variant="secondary" onClick={() => handlePublish('publish')} disabled={publishing}>
                      {project.status === 'PUBLISHED' ? 'Update live page' : 'Publish live'}
                    </Button>
                    <Button variant="outline" asChild>
                      <a href={`/api/projects/${project.id}/render?download=1`} download>Download HTML</a>
                    </Button>
                    <Button variant="outline" asChild>
                      <Link href="/settings">
                        <Settings className="mr-2 h-4 w-4" />
                        Configure WordPress
                      </Link>
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center py-12 text-center">
                  <Send className="h-12 w-12 text-muted-foreground mb-4" />
                  <h3 className="text-lg font-medium">Ready to Publish</h3>
                  <p className="text-muted-foreground mt-2 max-w-md">
                    Generate your website first, then publish it to your WordPress site.
                  </p>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* Help */}
      <Card className="bg-blue-50 border-blue-200">
        <CardContent className="py-4">
          <p className="text-sm text-blue-800">
            <strong>Tip:</strong> Edit your project details anytime, then click "Generate Website" 
            to create new content. Your changes won't be published until you click "Publish to WordPress".
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
