'use client';

/**
 * "Plan my website": see the plan (kit and why, mixed sections, pages) before
 * generating, then generate the home page and every chosen page with AI text.
 * The choices and the plan are kept on the project (PUT …/plan) until the website is generated,
 * so switching tabs or reloading doesn't lose them.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { PlanDraft } from '@/lib/generator/plan-draft';
import Link from 'next/link';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Copy, Layers, LayoutTemplate, Loader2, Sparkles } from 'lucide-react';
import { SITE_LANGUAGES } from '@/lib/fonts/web-fonts';

interface Plan {
  mode: 'single' | 'mix' | 'url';
  siteStyle?: { colors: Record<string, string | undefined>; fonts: Record<string, string | undefined> };
  sourceUrl?: string;
  kitId: string;
  kitName: string;
  reason: string;
  sections: { id: string; role: string; title: string; kitName: string; matchedTo?: string }[];
  pages: string[];
  aiUsed: boolean;
  kitChosen?: boolean;
}

/** Read a response as JSON; a timeout/crash page from the host becomes a clear message. */
async function readJson(r: Response): Promise<Record<string, unknown> & { error?: string }> {
  const text = await r.text();
  try { return JSON.parse(text); } catch {
    if (/timeout|timed out|FUNCTION_INVOCATION/i.test(text) || r.status === 504) return { error: 'The server took too long. Try again; if it keeps happening, untick some pages or choose "One template kit".' };
    return { error: `The server had a problem (${r.status}). Try again in a minute.` };
  }
}

const ROLE: Record<string, string> = { hero: 'Hero', about: 'About', services: 'Services', features: 'Features', stats: 'Numbers', testimonials: 'Testimonials', cta: 'Call to action', contact: 'Contact' };

export function PlanCard({ projectId, hasSite, onDone, onShowPreview, language: savedLanguage }: { projectId: string; hasSite: boolean; onDone: () => void | Promise<void>; onShowPreview?: () => void; language?: string }) {
  const [mode, setMode] = useState<'single' | 'mix' | 'url'>('single');
  const [url, setUrl] = useState('');
  // When the project already has a website, the new one goes into a new project unless the user
  // chooses Replace: losing work is never the default (Betel, 10 Dec). The choice is always shown.
  const [asCopy, setAsCopy] = useState(true);
  const [result, setResult] = useState<{ id: string; name: string } | null>(null);
  const [rights, setRights] = useState(false);
  // Copy directly: what to keep from the original (text/images only with the licence box).
  const [keepBg, setKeepBg] = useState(true);
  const [keepText, setKeepText] = useState(false);
  const [keepImages, setKeepImages] = useState(false);
  const needsRights = keepText || keepImages;
  // Library photos that fit the business instead of the kit's demo pictures.
  const [usePhotos, setUsePhotos] = useState(true);
  const [language, setLanguage] = useState(savedLanguage || 'English');
  useEffect(() => { if (savedLanguage) setLanguage(savedLanguage); }, [savedLanguage]);
  const changeLanguage = (v: string) => {
    setLanguage(v);
    void fetch(`/api/projects/${projectId}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ language: v }) });
  };
  const [copyLink, setCopyLink] = useState<string | null>(null);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [existingPages, setExistingPages] = useState(0);
  const [pages, setPages] = useState<Set<string>>(new Set());
  const [extraPage, setExtraPage] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [kits, setKits] = useState<{ id: string; name: string; industry: string | null }[]>([]);
  const [kitChoice, setKitChoice] = useState('');
  /** When the kept plan was saved (shown so it's clear it was kept); null = nothing kept. */
  const [keptAt, setKeptAt] = useState<string | null>(null);
  // Nothing is saved until the kept draft has been read (else the empty start would overwrite it).
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => {
    let live = true;
    fetch(`/api/projects/${projectId}/plan`).then((r) => r.json()).then((j: { kits?: typeof kits; draft?: PlanDraft | null }) => {
      if (!live) return;
      setKits(j.kits ?? []);
      const d = j.draft;
      if (d) {
        setMode(d.mode); setKitChoice(d.kitChoice); setUrl(d.url); setUsePhotos(d.usePhotos);
        if (d.plan) { setPlan(d.plan as Plan); setPages(new Set(d.pages)); setKeptAt(d.savedAt ?? null); }
      }
    }).catch(() => {}).finally(() => { if (live) setHydrated(true); });
    return () => { live = false; };
  }, [projectId]);

  // Keep the draft: saved shortly after each change, and at once when the card closes (tab switch).
  const draftUrl = `/api/projects/${projectId}/plan`;
  const pending = useRef<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flush = useCallback(() => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    const body = pending.current;
    pending.current = null;
    if (body) void fetch(draftUrl, { method: 'PUT', headers: { 'content-type': 'application/json' }, body, keepalive: true }).catch(() => {});
  }, [draftUrl]);
  const saveDraft = useCallback((draft: PlanDraft | null) => {
    pending.current = JSON.stringify({ draft });
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(flush, 600);
  }, [flush]);
  useEffect(() => () => flush(), [flush]);
  useEffect(() => {
    if (!hydrated) return;
    saveDraft({ mode, kitChoice, url, usePhotos, plan, pages: [...pages] });
  }, [hydrated, mode, kitChoice, url, usePhotos, plan, pages, saveDraft]);
  const discardPlan = () => { setPlan(null); setKeptAt(null); };

  const makePlan = async () => {
    setBusy('Making a plan…');
    setError(null);
    setDone(false);
    try {
      const r = await fetch(`/api/projects/${projectId}/plan`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(mode === 'url' ? { mode, url } : { mode, kitId: kitChoice || undefined }) });
      const j = await readJson(r);
      if (!r.ok) throw new Error(j.error || `Error ${r.status}`);
      const p = j.plan as Plan;
      setPlan(p);
      setKeptAt(null);
      setExistingPages(Number(j.existingPages ?? 0));
      setPages(new Set(p.pages));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  /** The project to build into: this one, or a fresh copy (to compare). */
  const target = async (label: string): Promise<string> => {
    if (!asCopy || !(hasSite || existingPages > 0)) return projectId;
    const r = await fetch(`/api/projects/${projectId}/duplicate`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ label }) });
    const j = await readJson(r);
    if (!r.ok) throw new Error(j.error || `Error ${r.status}`);
    const p = j.project as { id: string; businessName: string };
    setResult({ id: p.id, name: p.businessName });
    return p.id;
  };
  const host = () => { try { return new URL(/^https?:/i.test(url) ? url : `https://${url}`).hostname; } catch { return 'website'; } };

  /** Copy the website directly (its own layout, converted), with its menu pages. */
  const copyDirect = async () => {
    if (!url.trim()) return;
    if (!asCopy && (hasSite || existingPages > 0) && !window.confirm('This replaces your current pages with the copied website. Continue?')) return;
    setError(null);
    setDone(false);
    setResult(null);
    try {
      setBusy(keepText ? 'Copying the website and its menu pages… (1–3 minutes)' : 'Copying the website and its menu pages, writing your text… (1–4 minutes)');
      const id = await target(`copied from ${host()}`);
      const r = await fetch(`/api/projects/${id}/import-url`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ url, pages: true, keep: { text: keepText, images: keepImages, backgrounds: keepBg }, rights }) });
      const j = await readJson(r);
      if (!r.ok || !j.success) throw new Error(j.error || `Error ${r.status}`);
      setDone(true);
      await onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  /** Exact copy: the page's own HTML/CSS/JS, edited in a separate simple editor. */
  const exactCopy = async () => {
    if (!url.trim() || !rights) return;
    setError(null); setDone(false); setResult(null); setCopyLink(null);
    try {
      setBusy('Copying the website exactly (home + menu pages)… (up to 2 minutes)');
      const id = await target(`exact copy of ${host()}`);
      const r = await fetch(`/api/projects/${id}/copy`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ url, rights: true, pages: true }) });
      const j = await readJson(r);
      if (!r.ok || !j.success) throw new Error(j.error || `Error ${r.status}`);
      setCopyLink(`/projects/${id}/copy`);
      await onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const generate = async () => {
    if (!plan) return;
    if (!asCopy && (hasSite || existingPages > 0) && !window.confirm(`This replaces your current home page${existingPages ? ` and your ${existingPages} other page(s)` : ''} with the new plan. Continue?`)) return;
    setError(null);
    setResult(null);
    try {
      setBusy('Building the home page and writing its text…');
      const pid = await target(plan.mode === 'url' ? `rebuilt from ${host()}` : plan.mode === 'mix' ? 'mixed kits' : plan.kitName.split(' - ')[0]);
      const r = await fetch(`/api/projects/${pid}/generate`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ plan: { mode: plan.mode, kitId: plan.kitId, sections: plan.sections.map((s) => ({ id: s.id, role: s.role })), ...(plan.siteStyle ? { siteStyle: plan.siteStyle } : {}) }, replacePages: true, photos: usePhotos }) });
      const j = await readJson(r);
      if (!r.ok || !j.success) throw new Error(j.error || `Error ${r.status}`);
      const list = [...pages];
      for (const [i, title] of list.entries()) {
        setBusy(`Page ${i + 1} of ${list.length}: ${title}…`);
        const pr = await fetch(`/api/projects/${pid}/pages`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ title, start: 'kit', photos: usePhotos }) });
        if (!pr.ok) { const pj = await readJson(pr); throw new Error(`Home page is done, but the page "${title}" failed: ${pj.error || pr.status}. You can add it later in the editor.`); }
      }
      // The plan is used: it is not kept any more (the kit and mode choices stay).
      setPlan(null);
      setKeptAt(null);
      setAsCopy(true); // a Replace choice is not remembered for the next time
      setDone(true);
      await onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const targetChoice = (hasSite || existingPages > 0) ? (
          <fieldset className="rounded-lg border p-3 text-sm" data-testid="plan-target">
            <legend className="px-1 font-medium">This project already has a website. The new one should…</legend>
            <label className="flex items-center gap-2"><input type="radio" name="plan-target" checked={asCopy} onChange={() => setAsCopy(true)} data-testid="plan-as-copy" /> Go into a new project, and keep this one as it is</label>
            <label className="mt-1 flex items-center gap-2"><input type="radio" name="plan-target" checked={!asCopy} onChange={() => setAsCopy(false)} data-testid="plan-replace" /> Replace the website in this project <span className="text-xs text-muted-foreground">(the current pages are lost)</span></label>
          </fieldset>
  ) : null;

  return (
    <Card data-testid="plan-card">
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><Sparkles className="h-5 w-5" /> Plan my website</CardTitle>
        <CardDescription>See which template and sections will be used, and which pages will be made, before anything is generated. AI writes the text for every page.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-3 md:grid-cols-3" role="radiogroup" aria-label="How to build">
          {([
            { id: 'single', title: 'One template kit', text: 'A complete, consistent design from one kit.', icon: LayoutTemplate },
            { id: 'mix', title: 'Mix several kits', text: 'The best section of each type, in one colour scheme.', icon: Layers },
            { id: 'url', title: 'Copy a website I like', text: 'Rebuild it with your kits, or make an exact copy.', icon: Copy },
          ] as const).map((o) => (
            <label key={o.id} className={`relative flex cursor-pointer gap-3 rounded-xl border p-4 transition ${mode === o.id ? 'border-primary bg-accent/60 ring-1 ring-primary' : 'hover:border-primary/40 hover:bg-muted/40'}`}>
              <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${mode === o.id ? 'sf-gradient text-white' : 'bg-muted text-foreground/70'}`}><o.icon className="h-4 w-4" /></span>
              <span className="min-w-0 flex-1"><span className="block text-sm font-semibold">{o.title}</span><span className="block text-xs text-muted-foreground">{o.text}</span></span>
              <input type="radio" name="plan-mode" className="mt-1 accent-[hsl(var(--primary))]" checked={mode === o.id} onChange={() => { setMode(o.id); setPlan(null); }} {...(o.id === 'url' ? { 'data-testid': 'plan-mode-url' } : {})} />
            </label>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-3 text-sm">
          {mode === 'url' ? (
            <input className="h-10 min-w-[16rem] flex-1 rounded-xl border bg-card px-3 text-sm" value={url} onChange={(e) => { setUrl(e.target.value); setPlan(null); }} placeholder="https://www.example.com" data-testid="plan-url" />
          ) : (
          <label className="flex flex-1 items-center gap-2 text-muted-foreground">Template kit
            <select className="h-10 max-w-[22rem] flex-1 rounded-xl border bg-card px-3 text-sm text-foreground" value={kitChoice} onChange={(e) => { setKitChoice(e.target.value); setPlan(null); }} data-testid="plan-kit">
              <option value="">AI recommendation</option>
              {kits.map((k) => <option key={k.id} value={k.id}>{k.name}{k.industry ? ` (${k.industry})` : ''}</option>)}
            </select>
          </label>
          )}
          <Button variant={mode === 'url' ? 'outline' : 'default'} onClick={makePlan} disabled={busy !== null || (mode === 'url' && !url.trim())} data-testid="make-plan">{mode === 'url' ? (plan ? 'Rebuild plan again' : 'Plan: rebuild with my templates') : plan ? 'Make another plan' : 'Make a plan'}</Button>
          {mode === 'url' && <Button variant="outline" onClick={copyDirect} disabled={busy !== null || !url.trim() || (needsRights && !rights)} title={needsRights && !rights ? 'Tick the licence box first' : ''} data-testid="copy-direct">Copy directly</Button>}
          {mode === 'url' && <Button onClick={exactCopy} disabled={busy !== null || !url.trim() || !rights} data-testid="copy-exact" title={rights ? '' : 'Tick the licence box first'}>Exact copy</Button>}
        </div>
        {mode === 'url' && (
          <div className="grid gap-3 md:grid-cols-2">
            <div className="rounded-lg border bg-muted/40 p-3 text-sm" data-testid="copy-keep">
              <p className="font-medium">Copy directly: keep from the original</p>
              <p className="mb-2 text-xs text-muted-foreground">An editable copy built from the page&apos;s layout. Untick to get your own text and free photos instead.</p>
              <label className="flex items-center gap-2"><input type="checkbox" checked={keepBg} onChange={(e) => setKeepBg(e.target.checked)} data-testid="keep-bg" /> Background colours and pictures</label>
              <label className="mt-1 flex items-center gap-2"><input type="checkbox" checked={keepText} onChange={(e) => setKeepText(e.target.checked)} data-testid="keep-text" /> The original text <span className="text-xs text-muted-foreground">(needs the licence box)</span></label>
              <label className="mt-1 flex items-center gap-2"><input type="checkbox" checked={keepImages} onChange={(e) => setKeepImages(e.target.checked)} data-testid="keep-images" /> The original images <span className="text-xs text-muted-foreground">(needs the licence box)</span></label>
            </div>
            <div className="rounded-lg border border-primary/20 bg-accent p-3 text-sm text-accent-foreground">
              <p><strong>Exact copy</strong> keeps the site&apos;s own design and code (animations included), so it looks exactly like the original. You change the text, images and forms in a simple editor and publish it to WordPress as is.</p>
              <label className="mt-2 flex items-start gap-2"><input type="checkbox" checked={rights} onChange={(e) => setRights(e.target.checked)} className="mt-1" data-testid="copy-rights" /> <span>This is my own website, or a theme I have a licence for (e.g. downloaded from Envato). Copying other people&apos;s text, images or whole sites is not allowed.</span></label>
            </div>
          </div>
        )}
        <div className="flex flex-wrap gap-4 text-sm">
          {mode !== 'url' && <label className="flex items-center gap-2"><input type="checkbox" checked={usePhotos} onChange={(e) => setUsePhotos(e.target.checked)} data-testid="plan-photos" /> Photos for my business instead of the kit&apos;s demo pictures</label>}
          <label className="flex items-center gap-2">Texts in
            <select className="h-8 rounded-md border bg-card px-2 text-sm text-foreground" value={language} onChange={(e) => changeLanguage(e.target.value)} data-testid="plan-language">
              {SITE_LANGUAGES.map((l) => <option key={l} value={l}>{l === 'Amharic' ? 'Amharic (አማርኛ)' : l === 'Tigrinya' ? 'Tigrinya (ትግርኛ)' : l}</option>)}
            </select>
          </label>
        </div>

        {!plan && !busy && <p className="text-sm text-muted-foreground">Choose how to build and which kit, then click <strong>Make a plan</strong>. Changing a choice clears the plan so the new choice is always used.</p>}
        {plan && (
          <div className="space-y-3 rounded-lg border bg-muted/40 p-3 text-sm" data-testid="plan">
            {keptAt && (
              <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground" data-testid="plan-kept">
                Your plan from {new Date(keptAt).toLocaleString()} was kept; it stays until you generate the website. If you changed the business details or photos since, make another plan to use them.
                <button type="button" className="underline" onClick={discardPlan} data-testid="plan-discard">Discard this plan</button>
              </p>
            )}
            <p><span className="font-medium">Template kit:</span> {plan.kitName}</p>
            <p className="text-muted-foreground">{plan.reason}{plan.aiUsed || plan.kitChosen || plan.reason.startsWith('You chose this kit') || plan.mode === 'url' ? '' : ' (AI was not available, so the kit was chosen by matching words.)'}</p>
            {(plan.mode === 'mix' || plan.mode === 'url') && (
              <div>
                <p className="font-medium">Home page sections</p>
                <ol className="ml-5 list-decimal">
                  {plan.sections.map((s) => <li key={s.id}>{ROLE[s.role] ?? s.role}{s.matchedTo ? <span className="text-muted-foreground"> ({s.matchedTo})</span> : null}: <span className="text-muted-foreground">{s.title} · from {s.kitName}</span></li>)}
                </ol>
                <p className="mt-1 text-xs text-muted-foreground">All sections use the colours and fonts of {plan.kitName} (and your brand colours if you set them), so the page looks like one design.</p>
              </div>
            )}
            <div>
              <p className="font-medium">Pages</p>
              <p className="text-xs text-muted-foreground">Home, plus{plan.mode === 'url' ? ' (the pages in that site’s menu)' : ''}:</p>
              <div className="mt-1 flex flex-wrap gap-3">
                {[...new Set([...plan.pages, ...pages])].map((p) => (
                  <label key={p} className="flex items-center gap-1"><input type="checkbox" checked={pages.has(p)} onChange={(e) => setPages((prev) => { const n = new Set(prev); if (e.target.checked) n.add(p); else n.delete(p); return n; })} /> {p}</label>
                ))}
                <span className="flex items-center gap-1">
                  <input className="w-28 rounded border px-1 py-0.5" value={extraPage} onChange={(e) => setExtraPage(e.target.value)} placeholder="Add a page" onKeyDown={(e) => { if (e.key === 'Enter' && extraPage.trim()) { setPages((prev) => new Set(prev).add(extraPage.trim().slice(0, 30))); setExtraPage(''); } }} />
                </span>
              </div>
            </div>
            {targetChoice}
            <Button onClick={generate} disabled={busy !== null} data-testid="generate-plan"><Sparkles className="mr-2 h-4 w-4" /> {!(hasSite || existingPages > 0) ? 'Generate this website' : asCopy ? 'Generate into a new project' : 'Generate and replace the current website'}</Button>
          </div>
        )}

        {!plan && mode === 'url' ? targetChoice : null}
        {busy && <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status"><Loader2 className="h-4 w-4 animate-spin" /> {busy}</p>}
        {error && <p className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        {copyLink && (
          <p className="text-sm text-green-700" data-testid="copy-done">Copied. <Link className="font-medium underline" href={copyLink}>Open the exact-copy editor</Link> to change texts, images and forms.</p>
        )}
        {done && (
          <p className="text-sm text-green-700" data-testid="plan-done">
            {result
              ? <>Done. The new website is in a new project, “{result.name}”; this project still shows the old one. <Link className="font-medium underline" href={`/projects/${result.id}?tab=preview`} data-testid="plan-see-preview">See the new website</Link> · <Link className="underline" href={`/projects/${result.id}/editor`}>Open its editor</Link></>
              : <>Done. {onShowPreview ? <button type="button" className="font-medium underline" onClick={onShowPreview} data-testid="plan-see-preview">See the preview</button> : null}{onShowPreview ? ' · ' : null}<Link className="underline" href={`/projects/${projectId}/editor`}>Open the editor</Link> to check every page, or use the Design check there.</>}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
