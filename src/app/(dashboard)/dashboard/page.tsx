'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Copy, FolderOpen, Layers, LayoutTemplate, Rocket, Sparkles, Wand2 } from 'lucide-react';

interface Stats {
  kits: number;
  sections: number;
  projects: number;
  published: number;
  name: string | null;
  recent: { id: string; businessName: string; industry: string | null; status: string; updatedAt: string }[];
}

const STATUS: Record<string, { label: string; cls: string }> = {
  DRAFT: { label: 'Draft', cls: 'bg-slate-100 text-slate-600' },
  GENERATING: { label: 'Generating', cls: 'bg-amber-100 text-amber-700' },
  PREVIEW: { label: 'Ready', cls: 'bg-violet-100 text-violet-700' },
  PUBLISHED: { label: 'Published', cls: 'bg-emerald-100 text-emerald-700' },
  FAILED: { label: 'Needs attention', cls: 'bg-red-100 text-red-700' },
};

const ago = (d: string) => {
  const s = (Date.now() - new Date(d).getTime()) / 1000;
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} days ago`;
};

export default function DashboardPage() {
  const [stats, setStats] = useState<Stats | null>(null);
  useEffect(() => { fetch('/api/stats').then((r) => r.json()).then((j) => !j.error && setStats(j)).catch(() => {}); }, []);
  const first = stats?.name?.split(' ')[0];

  const actions = [
    { title: 'Plan a website', text: 'Pick one kit or mix the best sections of several. AI writes every page.', icon: Wand2, href: '/projects/new' },
    { title: 'Copy a website you like', text: 'Rebuild its structure with your kits, or make an exact copy of your own or licensed site.', icon: Copy, href: '/projects/new' },
    { title: 'Browse the library', text: `${stats ? stats.kits.toLocaleString() : '…'} kits and ${stats ? stats.sections.toLocaleString() : '…'} sections to mix and match.`, icon: LayoutTemplate, href: '/templates' },
  ];

  return (
    <div className="mx-auto max-w-6xl space-y-8">
      <section className="sf-gradient relative overflow-hidden rounded-3xl p-8 text-white shadow-xl shadow-violet-900/20">
        <div className="absolute -right-16 -top-16 h-64 w-64 rounded-full bg-white/10 blur-2xl" />
        <div className="absolute -bottom-24 right-32 h-56 w-56 rounded-full bg-pink-300/20 blur-2xl" />
        <p className="text-sm font-medium text-white/80">Welcome back{first ? `, ${first}` : ''}</p>
        <h1 className="mt-1 max-w-2xl text-3xl font-extrabold tracking-tight md:text-4xl">What are we building today?</h1>
        <p className="mt-2 max-w-xl text-white/85">Plan a site from your template kits, copy one you like, edit it visually and publish it to WordPress.</p>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link href="/projects/new" className="inline-flex items-center gap-2 rounded-xl bg-white px-5 py-2.5 text-sm font-semibold text-violet-700 shadow-lg hover:bg-violet-50"><Sparkles className="h-4 w-4" /> New project</Link>
          <Link href="/projects" className="inline-flex items-center gap-2 rounded-xl bg-white/15 px-5 py-2.5 text-sm font-semibold text-white ring-1 ring-white/30 hover:bg-white/20"><FolderOpen className="h-4 w-4" /> My projects</Link>
        </div>
      </section>

      <section className="grid gap-4 md:grid-cols-3">
        {actions.map((a) => (
          <Link key={a.title} href={a.href} className="sf-surface group p-5 transition hover:-translate-y-0.5 hover:shadow-lg">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent text-accent-foreground"><a.icon className="h-5 w-5" /></span>
            <h3 className="mt-4 font-semibold">{a.title}</h3>
            <p className="mt-1 text-sm text-muted-foreground">{a.text}</p>
            <span className="mt-3 inline-flex items-center gap-1 text-sm font-medium text-primary">Start <ArrowRight className="h-4 w-4 transition group-hover:translate-x-0.5" /></span>
          </Link>
        ))}
      </section>

      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          { label: 'Projects', value: stats?.projects, icon: FolderOpen },
          { label: 'Published', value: stats?.published, icon: Rocket },
          { label: 'Template kits', value: stats?.kits, icon: LayoutTemplate },
          { label: 'Sections', value: stats?.sections, icon: Layers },
        ].map((s) => (
          <div key={s.label} className="sf-surface flex items-center gap-4 p-5">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-muted text-foreground/70"><s.icon className="h-5 w-5" /></span>
            <div><p className="text-2xl font-bold">{s.value === undefined ? '…' : s.value.toLocaleString()}</p><p className="text-sm text-muted-foreground">{s.label}</p></div>
          </div>
        ))}
      </section>

      <section className="sf-surface overflow-hidden">
        <div className="flex items-center justify-between border-b px-5 py-4">
          <h2 className="font-semibold">Recent projects</h2>
          <Link href="/projects" className="text-sm font-medium text-primary hover:underline">See all</Link>
        </div>
        {!stats ? (
          <p className="p-5 text-sm text-muted-foreground">Loading…</p>
        ) : stats.recent.length === 0 ? (
          <div className="p-10 text-center">
            <p className="font-medium">No projects yet</p>
            <p className="mt-1 text-sm text-muted-foreground">Create your first project to plan a website.</p>
            <Link href="/projects/new" className="sf-gradient mt-4 inline-flex rounded-xl px-4 py-2 text-sm font-semibold text-white">New project</Link>
          </div>
        ) : (
          <ul className="divide-y">
            {stats.recent.map((p) => {
              const st = STATUS[p.status] ?? STATUS.DRAFT;
              return (
                <li key={p.id}>
                  <Link href={`/projects/${p.id}`} className="flex items-center gap-4 px-5 py-3.5 hover:bg-muted/50">
                    <span className="sf-gradient flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-sm font-bold text-white">{p.businessName.slice(0, 1).toUpperCase()}</span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">{p.businessName}</p>
                      <p className="truncate text-xs text-muted-foreground">{p.industry || 'No industry set'} · updated {ago(p.updatedAt)}</p>
                    </div>
                    <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${st.cls}`}>{st.label}</span>
                    <ArrowRight className="h-4 w-4 text-muted-foreground" />
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
