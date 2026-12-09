'use client';

/**
 * Visual editor (PRD 02). The canvas is the real renderer output in a
 * sandboxed iframe; clicking an element there selects it here. All edits go
 * through immutable tree helpers and a history reducer.
 */
import React, { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import {
  ChevronDown, ChevronRight, ChevronUp, Copy, CornerLeftUp, Eye, EyeOff, Layers, Monitor, Redo, Save,
  Smartphone, Tablet, Trash2, Undo, AlertTriangle, Loader2, LayoutTemplate, PanelLeft, PanelRight, Maximize, Minimize, Sparkles, ClipboardCheck,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { renderElementorToHtml, type BrandTokens, type ElementorNode } from '@/lib/preview/render';
import { injectBridge } from '@/lib/editor/bridge';
import {
  deleteNode, duplicateNode, ensureUniqueIds, findNode, getSettingPath, insertSection, insertAt, moveNode, moveNodeTo, replaceNode, textChanges, updateSetting, canContain, type DropPosition, type EditorNode,
} from '@/lib/editor/tree';
import { historyReducer, initHistory, isDirty } from '@/lib/editor/history';
import { getFieldsFor, nodeLabel } from '@/lib/editor/widget-fields';
import { designCheck } from '@/lib/editor/design-check';
import { FORM_TYPES, buildShortcode, formLabel, formSection, parseShortcode, type FormOptions, type FormType } from '@/lib/forms/siteforge-form';
import { Field, sanitizeRichText } from './fields';
import { SectionLibrary } from './SectionLibrary';
import { livePatchFor } from '@/lib/editor/live-patch';
import { useCanvasFonts, type FontLink } from './useCanvasFonts';
import { mediaUrl, useCanvasMedia } from './useCanvasMedia';
import { parseMediaRef, resolveMediaRefs } from '@/lib/social/media-ref';
import { ImageSrcContext } from './fields';

export type ElementorElement = EditorNode;

export interface ElementorData {
  version?: string;
  elements: ElementorElement[];
  [key: string]: unknown;
}

type Device = 'desktop' | 'tablet' | 'mobile';
const DEVICE_WIDTH: Record<Device, number> = { desktop: 1280, tablet: 768, mobile: 390 };

export default function ElementorEditor({
  projectId,
  initialData,
  onSave,
  renderOptions,
  frame,
  menu,
  onDirtyChange,
  onEditShared,
  isHome,
}: {
  /** Home page (the design check expects a headline and contact details there). */
  isHome?: boolean;
  projectId?: string;
  initialData: ElementorData;
  onSave: (data: ElementorData) => Promise<void>;
  renderOptions?: { title?: string; brandTokens?: BrandTokens; globalKitPageSettings?: Record<string, unknown>; fontFiles?: FontLink[] };
  /** Multi-page sites: the shared header/footer, shown around the page but edited separately. */
  frame?: { before: EditorNode[]; after: EditorNode[] };
  /** The site's pages, for navigation menus on the canvas. */
  menu?: { label: string; href: string; active?: boolean }[];
  onDirtyChange?: (dirty: boolean) => void;
  /** Called when someone clicks the shared header/footer on the canvas. */
  onEditShared?: (part: 'header' | 'footer') => void;
}) {
  const [history, dispatch] = useReducer(historyReducer, initialData.elements ?? [], (els: EditorNode[]) => initHistory(ensureUniqueIds(els)));
  const tree = history.present;
  const dirty = isDirty(history);
  useEffect(() => { onDirtyChange?.(dirty); }, [dirty, onDirtyChange]);
  const [sharedHint, setSharedHint] = useState<'header' | 'footer' | null>(null);
  const frameIds = useMemo(() => {
    const ids = { header: new Set<string>(), footer: new Set<string>() };
    const walk = (ns: EditorNode[], set: Set<string>) => ns.forEach((n) => { set.add(n.id); if (n.elements) walk(n.elements, set); });
    walk(frame?.before ?? [], ids.header);
    walk(frame?.after ?? [], ids.footer);
    return ids;
  }, [frame]);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [device, setDevice] = useState<Device>('desktop');
  const [previewMode, setPreviewMode] = useState(false);
  const [leftPanel, setLeftPanel] = useState<'layers' | 'library'>('layers');
  // Hide the side panels to give the page more room.
  const [showLeft, setShowLeft] = useState(true);
  const [showRight, setShowRight] = useState(true);
  const [fullScreen, setFullScreen] = useState(false);
  const [checkOpen, setCheckOpen] = useState(false);
  const findings = useMemo(() => (checkOpen ? designCheck(tree, { isHome, frame: frame ? [...frame.before, ...frame.after] : undefined }) : []), [checkOpen, tree, isHome, frame]);
  useEffect(() => {
    const on = () => setFullScreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', on);
    return () => document.removeEventListener('fullscreenchange', on);
  }, []);
  const toggleFullScreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen?.().catch(() => {});
  };
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<Date | null>(null);

  const selected = useMemo(() => (selectedId ? findNode(tree, selectedId) : null), [tree, selectedId]);
  useEffect(() => { if (selectedId) setShowRight(true); }, [selectedId]);
  const selectedPathKey = selected?.ancestors.map((a) => a.id).join('/') ?? '';
  const selectedPath = useMemo(() => (selectedPathKey ? selectedPathKey.split('/') : []), [selectedPathKey]);
  // Selection vanished (deleted / undone): clear it.
  useEffect(() => {
    if (selectedId && !findNode(tree, selectedId)) setSelectedId(null);
  }, [tree, selectedId]);

  // ---- edits ---------------------------------------------------------------
  const postToCanvasRef = useRef<((msg: Record<string, unknown>) => void) | null>(null);
  const change = useCallback((next: EditorNode[], mergeKey?: string) => dispatch({ type: 'change', tree: next, mergeKey }), []);

  const setField = useCallback(
    (path: string, value: unknown) => {
      if (!selectedId) return;
      const loc = findNode(tree, selectedId);
      if (!loc || getSettingPath(loc.node.settings, path) === value) return;
      const patch = livePatchFor(loc.node, path, value, sanitizeRichText);
      if (patch) {
        quickEdit.current = true;
        postToCanvasRef.current?.({ type: 'sf-patch', id: selectedId, ...patch });
      }
      change(updateSetting(tree, selectedId, path, value), `${selectedId}:${path}`);
    },
    [tree, selectedId, change]
  );

  const doDelete = useCallback(() => {
    if (!selected) return;
    const nextSel = selected.siblings[selected.index + 1]?.id ?? selected.siblings[selected.index - 1]?.id ?? selected.parent?.id ?? null;
    change(deleteNode(tree, selected.node.id));
    setSelectedId(nextSel);
  }, [selected, tree, change]);

  const doDuplicate = useCallback(() => {
    if (!selected) return;
    const { tree: next, newId } = duplicateNode(tree, selected.node.id);
    change(next);
    setSelectedId(newId);
  }, [selected, tree, change]);

  const doInsertSection = useCallback(
    (content: EditorNode, target?: { id: string; position: DropPosition } | null) => {
      const { tree: next, id } = target ? insertAt(tree, content, target.id, target.position) : insertSection(tree, content, selectedId);
      change(next);
      setSelectedId(id);
    },
    [tree, selectedId, change]
  );

  // Drag and drop: canvas/layers moves, library sections dropped onto the canvas.
  const doMoveTo = useCallback((id: string, targetId: string, position: DropPosition) => {
    const next = moveNodeTo(tree, id, targetId, position);
    if (next !== tree) { change(next); setSelectedId(id); }
  }, [tree, change]);
  const dropRef = useRef(doMoveTo);
  dropRef.current = doMoveTo;
  const [libDrag, setLibDrag] = useState<((target: { id: string; position: DropPosition } | null) => void) | null>(null);
  const hitRef = useRef<{ id: string; position: DropPosition } | null>(null);
  const hitThrottle = useRef(0);

  const doMove = useCallback(
    (dir: 'up' | 'down') => {
      if (selected) change(moveNode(tree, selected.node.id, dir));
    },
    [selected, tree, change]
  );

  const save = useCallback(async () => {
    if (saving || !dirty) return;
    setSaving(true);
    setSaveError(null);
    const snapshot = tree;
    try {
      await onSave({ ...initialData, elements: snapshot });
      dispatch({ type: 'saved', tree: snapshot });
      setSavedAt(new Date());
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  }, [saving, dirty, tree, onSave, initialData]);

  // ---- keyboard shortcuts ----------------------------------------------------
  // Used for keys pressed in the app and keys forwarded from the canvas iframe.
  const handleShortcut = useCallback(
    (key: string, mod: boolean, shift: boolean): boolean => {
      const lower = key.toLowerCase();
      if (mod && lower === 's') {
        save();
        return true;
      }
      if (previewMode) return false; // nothing is selected visibly in Preview
      if (mod && lower === 'z') {
        dispatch({ type: shift ? 'redo' : 'undo' });
        return true;
      }
      if (mod && lower === 'y') {
        dispatch({ type: 'redo' });
        return true;
      }
      if ((key === 'Delete' || key === 'Backspace') && selected) {
        doDelete();
        return true;
      }
      if (key === 'Escape' && selected) {
        setSelectedId(selected.parent?.id ?? null);
        return true;
      }
      return false;
    },
    [save, previewMode, selected, doDelete]
  );
  const shortcutRef = useRef(handleShortcut);
  shortcutRef.current = handleShortcut;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement)?.closest?.('input, textarea, select, [contenteditable="true"]');
      const mod = e.metaKey || e.ctrlKey;
      // While typing, only Ctrl+S is ours; undo/delete keys belong to the text box.
      if (typing && !(mod && e.key.toLowerCase() === 's')) return;
      if (shortcutRef.current(e.key, mod, e.shiftKey)) e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // ---- unsaved-changes warning ----------------------------------------------
  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [dirty]);

  // ---- canvas ----------------------------------------------------------------
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const scrollY = useRef(0);
  const [srcDoc, setSrcDoc] = useState<string>('');
  const [renderError, setRenderError] = useState<string | null>(null);
  const firstRender = useRef(true);
  // Per-render secret: messages from the canvas must echo it.
  const nonceRef = useRef<string>('');
  const pendingNonce = useRef<string>('');
  // Text edits are shown instantly via sf-patch, so the full redraw can wait.
  const quickEdit = useRef(false);

  const canvasFonts = useCanvasFonts(renderOptions?.fontFiles, tree);
  const mediaScope = useMemo(() => (frame ? [frame.before, tree, frame.after] : tree), [frame, tree]);
  const canvasMedia = useCanvasMedia(projectId, mediaScope);
  useEffect(() => {
    const run = () => {
      try {
        const page = frame ? [...frame.before, ...tree, ...frame.after] : tree;
        // Imported client photos: embedded once loaded (grey placeholder until then).
        const all = resolveMediaRefs(page, (id) => canvasMedia[id]);
        const html = renderElementorToHtml(all as ElementorNode[], { ...renderOptions, menu, fonts: canvasFonts });
        const nonce = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
        pendingNonce.current = nonce;
        retries.current = 0;
        setSrcDoc(injectBridge(html, nonce));
        setRenderError(null);
      } catch (err) {
        console.error('Editor render failed', err);
        setRenderError(err instanceof Error ? err.message : String(err));
      }
    };
    if (firstRender.current) {
      firstRender.current = false;
      run();
      return;
    }
    const delay = quickEdit.current ? 1200 : 200;
    quickEdit.current = false;
    const t = setTimeout(run, delay);
    return () => clearTimeout(t);
  }, [tree, renderOptions, frame, menu, canvasFonts, canvasMedia]);

  // Chrome occasionally ignores a srcdoc set while the iframe is still doing
  // its first (blank) load, leaving the canvas empty. The iframe is only
  // mounted once HTML exists, and if the page never reports "ready" we
  // remount it (new key) — at most a few times.
  const [frameKey, setFrameKey] = useState(0);
  const readyFor = useRef<string | null>(null);
  const retries = useRef(0);
  useEffect(() => {
    if (!srcDoc) return;
    readyFor.current = null;
    const expected = pendingNonce.current;
    const t = setTimeout(() => {
      if (readyFor.current !== expected && retries.current < 3) {
        retries.current += 1;
        setFrameKey((k) => k + 1);
      }
    }, 3000);
    return () => clearTimeout(t);
  }, [srcDoc, frameKey]);

  const postToCanvas = useCallback((msg: Record<string, unknown>) => {
    iframeRef.current?.contentWindow?.postMessage(msg, '*');
  }, []);
  postToCanvasRef.current = postToCanvas;

  const frameIdsRef = useRef(frameIds);
  frameIdsRef.current = frameIds;
  const selectedRef = useRef(selectedId);
  selectedRef.current = selectedId;
  const previewRef = useRef(previewMode);
  previewRef.current = previewMode;

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (!iframeRef.current || e.source !== iframeRef.current.contentWindow) return;
      const d = e.data as { type?: string; id?: string | null; y?: number; nonce?: string; key?: string; mod?: boolean; shift?: boolean };
      if (d?.type === 'sf-ready') {
        // A late "ready" from an older render must not count for the new one.
        if (d.nonce !== pendingNonce.current) return;
        nonceRef.current = d.nonce;
        readyFor.current = d.nonce;
        retries.current = 0;
        postToCanvas({ type: 'sf-mode', mode: previewRef.current ? 'preview' : 'edit' });
        postToCanvas({ type: 'sf-scroll', y: scrollY.current });
        postToCanvas({ type: 'sf-highlight', id: selectedRef.current, scroll: false });
      } else if (!d?.nonce || (d.nonce !== nonceRef.current && d.nonce !== pendingNonce.current)) {
        return; // not from the page we rendered (e.g. it navigated elsewhere)
      } else if (d.type === 'sf-key' && typeof d.key === 'string') {
        shortcutRef.current(d.key, Boolean(d.mod), Boolean(d.shift));
      } else if (d?.type === 'sf-select') {
        const id = typeof d.id === 'string' ? d.id : null;
        const shared = id && frameIdsRef.current.header.has(id) ? 'header' : id && frameIdsRef.current.footer.has(id) ? 'footer' : null;
        setSharedHint(shared);
        setSelectedId(shared ? null : id);
      } else if (d?.type === 'sf-drop') {
        const m = e.data as { id?: string; targetId?: string; position?: DropPosition };
        if (m.id && m.targetId && m.position) dropRef.current(m.id, m.targetId, m.position);
      } else if (d?.type === 'sf-hit-result') {
        const m = e.data as { targetId?: string | null; position?: DropPosition | null };
        hitRef.current = m.targetId && m.position ? { id: m.targetId, position: m.position } : null;
      } else if (d?.type === 'sf-scrolled' && typeof d.y === 'number') {
        scrollY.current = d.y;
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [postToCanvas]);

  useEffect(() => {
    postToCanvas({ type: 'sf-highlight', id: selectedId, scroll: true });
  }, [selectedId, postToCanvas]);
  useEffect(() => {
    postToCanvas({ type: 'sf-mode', mode: previewMode ? 'preview' : 'edit' });
  }, [previewMode, postToCanvas]);

  // The image field shows imported client photos through their (logged-in) app address.
  const imageSrc = useCallback((url: string) => {
    const mid = parseMediaRef(url);
    return mid && projectId ? mediaUrl(projectId, mid, 'thumb') : url;
  }, [projectId]);

  // ---- layout ----------------------------------------------------------------
  return (
    <ImageSrcContext.Provider value={imageSrc}>
    <div className="flex h-full min-h-0 flex-col overflow-hidden bg-slate-100" data-testid="editor">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-white px-3 py-2">
        <div className="flex items-center gap-1">
          <Button variant={showLeft ? 'secondary' : 'ghost'} size="sm" onClick={() => setShowLeft((v) => !v)} title="Show/hide layers" aria-label="Toggle layers panel" aria-pressed={showLeft}><PanelLeft className="h-4 w-4" /></Button>
          <Button variant="ghost" size="sm" onClick={toggleFullScreen} title={fullScreen ? 'Exit full screen (Esc)' : 'Full screen'} aria-label="Toggle full screen">{fullScreen ? <Minimize className="h-4 w-4" /> : <Maximize className="h-4 w-4" />}</Button>
          <Button variant={showRight ? 'secondary' : 'ghost'} size="sm" onClick={() => setShowRight((v) => !v)} title="Show/hide settings" aria-label="Toggle settings panel" aria-pressed={showRight}><PanelRight className="h-4 w-4" /></Button>
          <div className="mx-2 h-6 w-px bg-slate-200" />
          <Button variant="ghost" size="sm" onClick={() => dispatch({ type: 'undo' })} disabled={!history.past.length} title="Undo (Ctrl+Z)" aria-label="Undo">
            <Undo className="h-4 w-4" />
          </Button>
          <Button variant="ghost" size="sm" onClick={() => dispatch({ type: 'redo' })} disabled={!history.future.length} title="Redo (Ctrl+Shift+Z)" aria-label="Redo">
            <Redo className="h-4 w-4" />
          </Button>
          <div className="mx-2 h-6 w-px bg-slate-200" />
          {(['desktop', 'tablet', 'mobile'] as Device[]).map((d) => {
            const Icon = d === 'desktop' ? Monitor : d === 'tablet' ? Tablet : Smartphone;
            return (
              <Button key={d} variant={device === d ? 'secondary' : 'ghost'} size="sm" onClick={() => setDevice(d)} title={`${d} (${DEVICE_WIDTH[d]}px)`} aria-label={d} aria-pressed={device === d}>
                <Icon className="h-4 w-4" />
              </Button>
            );
          })}
          <div className="mx-2 h-6 w-px bg-slate-200" />
          <Button
            variant={leftPanel === 'library' && !previewMode ? 'default' : 'outline'}
            size="sm"
            onClick={() => { setPreviewMode(false); setShowLeft(true); setLeftPanel((p) => (p === 'library' ? 'layers' : 'library')); }}
            data-testid="add-section"
          >
            <LayoutTemplate className="mr-1 h-4 w-4" /> Add section
          </Button>
          <select
            className="h-8 rounded-md border border-input bg-background px-2 text-sm"
            value=""
            aria-label="Add a working form"
            data-testid="add-form"
            onChange={(e) => { const t = e.target.value as FormType; if (t) { setPreviewMode(false); doInsertSection(formSection(t) as EditorNode); } }}
          >
            <option value="">+ Add form…</option>
            {FORM_TYPES.map((t) => <option key={t} value={t}>{formLabel(t)}</option>)}
          </select>
          <Button variant={checkOpen ? 'default' : 'outline'} size="sm" onClick={() => { setCheckOpen((v) => !v); setShowRight(true); setPreviewMode(false); }} data-testid="design-check-button" title="Suggestions to improve this page">
            <ClipboardCheck className="mr-1 h-4 w-4" /> Design check
          </Button>
          <Button variant={previewMode ? 'default' : 'outline'} size="sm" onClick={() => setPreviewMode((p) => !p)}>
            {previewMode ? <EyeOff className="mr-1 h-4 w-4" /> : <Eye className="mr-1 h-4 w-4" />}
            {previewMode ? 'Back to editing' : 'Preview'}
          </Button>
        </div>
        <div className="flex items-center gap-3">
          {saveError ? (
            <span className="text-xs text-red-600" role="alert">{saveError}</span>
          ) : dirty ? (
            <span className="text-xs text-amber-600">Unsaved changes</span>
          ) : savedAt ? (
            <span className="text-xs text-green-600">Saved</span>
          ) : null}
          <Button size="sm" onClick={save} disabled={!dirty || saving} title="Save (Ctrl+S)">
            {saving ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Save className="mr-1 h-4 w-4" />}
            {saving ? 'Saving…' : 'Save'}
          </Button>
        </div>
      </div>

      <div className="flex flex-1 overflow-hidden">
        {!previewMode && leftPanel === 'library' && (
          <aside className="flex w-80 shrink-0 flex-col border-r bg-white">
            <SectionLibrary
              projectId={projectId}
              onInsert={(content, _meta, target) => doInsertSection(content, target)}
              onDragRow={(fn) => setLibDrag(() => fn)}
              onClose={() => setLeftPanel('layers')}
              insertHint={selected ? 'Inserts below the selected block.' : 'Inserts at the end of the page. Select a block first to insert below it.'}
            />
          </aside>
        )}
        {!previewMode && showLeft && leftPanel === 'layers' && (
          <aside className="flex w-60 shrink-0 flex-col border-r bg-white">
            <div className="flex items-center gap-2 border-b bg-slate-50 px-3 py-2 text-sm font-medium">
              <Layers className="h-4 w-4" /> Layers
            </div>
            <div className="flex-1 overflow-auto p-1" data-testid="layers">
              <LayerTree nodes={tree} selectedId={selectedId} onSelect={setSelectedId} selectedPath={selectedPath} onDropMove={doMoveTo} />
              <p className="px-2 py-2 text-[11px] text-slate-400">Tip: drag rows here, or drag elements on the page, to move them.</p>
            </div>
          </aside>
        )}

        {/* Canvas */}
        <div className="relative flex flex-1 justify-center overflow-auto bg-slate-200 p-4">
          {renderError && (
            <div className="absolute left-4 right-4 top-4 z-10 flex items-center gap-2 rounded border border-amber-300 bg-amber-50 p-2 text-sm text-amber-800">
              <AlertTriangle className="h-4 w-4" /> Part of this page could not be drawn: {renderError}
            </div>
          )}
          {libDrag && (
            <div
              className="absolute inset-0 z-20 rounded border-2 border-dashed border-blue-400 bg-blue-50/10"
              data-testid="canvas-drop"
              onDragOver={(e) => {
                e.preventDefault();
                e.dataTransfer.dropEffect = 'copy';
                const now = Date.now();
                if (now - hitThrottle.current < 60) return;
                hitThrottle.current = now;
                const r = iframeRef.current?.getBoundingClientRect();
                if (r) postToCanvas({ type: 'sf-hit', x: e.clientX - r.left, y: e.clientY - r.top });
              }}
              onDragLeave={() => { postToCanvas({ type: 'sf-hit-clear' }); hitRef.current = null; }}
              onDrop={(e) => { e.preventDefault(); postToCanvas({ type: 'sf-hit-clear' }); const run = libDrag; setLibDrag(null); run(hitRef.current); hitRef.current = null; }}
            />
          )}
          {tree.length === 0 ? (
            <div className="self-center text-sm text-slate-500">This page has no content yet. Generate the site first.</div>
          ) : !srcDoc ? (
            <div className="flex items-center gap-2 self-center text-sm text-slate-500"><Loader2 className="h-4 w-4 animate-spin" /> Drawing the page…</div>
          ) : (
            <iframe
              key={frameKey}
              ref={iframeRef}
              title="Page canvas"
              data-testid="canvas"
              sandbox="allow-scripts"
              srcDoc={srcDoc}
              className="h-full shrink-0 rounded bg-white shadow-lg transition-[width] duration-200"
              style={{ width: DEVICE_WIDTH[device], maxWidth: device === 'desktop' ? '100%' : undefined }}
            />
          )}
        </div>

        {!previewMode && showRight && (
          <aside className="flex w-80 shrink-0 flex-col border-l bg-white" data-testid="properties">
            {checkOpen && (
              <div className="max-h-[45%] overflow-auto border-b bg-amber-50/60 p-3" data-testid="design-check">
                <div className="mb-2 flex items-center justify-between">
                  <h4 className="text-xs font-semibold uppercase tracking-wide text-amber-800">Design check</h4>
                  <button type="button" className="text-xs underline" onClick={() => setCheckOpen(false)}>Close</button>
                </div>
                {findings.length === 0 ? (
                  <p className="text-sm text-green-700">Looks good: call to action, contact details and real text are all there.</p>
                ) : (
                  <ul className="space-y-1.5">
                    {findings.map((f, i) => (
                      <li key={i} className="text-sm">
                        <span className={`mr-1 rounded px-1 text-[10px] font-semibold uppercase ${f.level === 'fix' ? 'bg-red-100 text-red-700' : 'bg-slate-200 text-slate-600'}`}>{f.level === 'fix' ? 'Fix' : 'Tip'}</span>
                        {f.message}
                        {f.elementId && findNode(tree, f.elementId) && <button type="button" className="ml-1 text-xs text-blue-700 underline" onClick={() => setSelectedId(f.elementId!)}>Show</button>}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
            {selected ? (
              <PropertyPanel
                node={selected.node}
                canUp={selected.index > 0}
                canDown={selected.index < selected.siblings.length - 1}
                parentId={selected.parent?.id ?? null}
                onField={setField}
                onDelete={doDelete}
                onDuplicate={doDuplicate}
                onMove={doMove}
                onSelectParent={(id) => setSelectedId(id)}
                projectId={projectId}
                onReplace={(n) => change(replaceNode(tree, n))}
              />
            ) : (
              <div className="p-6 text-center text-sm text-slate-500">
                {sharedHint ? (
                  <div className="mb-3 rounded-md border border-amber-200 bg-amber-50 p-3 text-left text-amber-800" data-testid="shared-hint">
                    This is the {sharedHint}, shared by all pages.{' '}
                    {onEditShared && <button type="button" className="underline" onClick={() => onEditShared(sharedHint)}>Edit the {sharedHint}</button>}
                  </div>
                ) : null}
                Click anything on the page (or in Layers) to edit it.
                <p className="mt-3 text-xs text-slate-400">Shortcuts: Ctrl+Z undo · Ctrl+Shift+Z redo · Ctrl+S save · Delete removes · Esc selects parent</p>
              </div>
            )}
          </aside>
        )}
      </div>
    </div>
    </ImageSrcContext.Provider>
  );
}

function PropertyPanel({
  node, canUp, canDown, parentId, onField, onDelete, onDuplicate, onMove, onSelectParent, projectId, onReplace,
}: {
  projectId?: string;
  onReplace: (node: EditorNode) => void;
  node: EditorNode;
  canUp: boolean;
  canDown: boolean;
  parentId: string | null;
  onField: (path: string, value: unknown) => void;
  onDelete: () => void;
  onDuplicate: () => void;
  onMove: (dir: 'up' | 'down') => void;
  onSelectParent: (id: string) => void;
}) {
  // Work out the field list once per element: recomputing it from the live
  // value would make guessed fields vanish or change type while typing.
  const repeaterCount = useMemo(() => getFieldsFor(node).repeater?.items.length ?? 0, [node]);
   
  const { fields, repeater } = useMemo(() => getFieldsFor(node), [node.id, node.widgetType, repeaterCount]);
  const form = node.widgetType === 'shortcode' ? parseShortcode(node.settings?.shortcode) : null;
  const content = fields.filter((f) => f.group === 'content' && !(form && f.path === 'shortcode'));
  const style = fields.filter((f) => f.group === 'style');
  const render = (f: (typeof fields)[number]) => (
    <Field
      key={f.path}
      field={f}
      elementId={node.id}
      value={getSettingPath(node.settings, f.path)}
      unit={f.unitPath ? getSettingPath(node.settings, f.unitPath) : undefined}
      onChange={onField}
    />
  );

  return (
    <div className="flex h-full flex-col">
      <div className="border-b p-3">
        <div className="truncate text-sm font-medium" title={nodeLabel(node)}>{nodeLabel(node)}</div>
        <div className="text-xs text-slate-500">{node.widgetType ?? node.elType}</div>
        <div className="mt-2 flex gap-1">
          <Button variant="outline" size="sm" onClick={() => onMove('up')} disabled={!canUp} title="Move up" aria-label="Move up"><ChevronUp className="h-4 w-4" /></Button>
          <Button variant="outline" size="sm" onClick={() => onMove('down')} disabled={!canDown} title="Move down" aria-label="Move down"><ChevronDown className="h-4 w-4" /></Button>
          <Button variant="outline" size="sm" onClick={onDuplicate} title="Duplicate" aria-label="Duplicate"><Copy className="h-4 w-4" /></Button>
          {parentId && (
            <Button variant="outline" size="sm" onClick={() => onSelectParent(parentId)} title="Select parent (Esc)" aria-label="Select parent"><CornerLeftUp className="h-4 w-4" /></Button>
          )}
          <Button variant="outline" size="sm" className="ml-auto text-red-600 hover:bg-red-50" onClick={onDelete} title="Delete" aria-label="Delete"><Trash2 className="h-4 w-4" /></Button>
        </div>
      </div>
      <div className="flex-1 space-y-5 overflow-auto p-3">
        {projectId && <AiRewrite key={node.id} projectId={projectId} node={node} onDone={onReplace} />}
        {form && <FormFields key={node.id} form={form} onChange={(next) => onField('shortcode', buildShortcode(next))} />}
        {content.length > 0 && <section className="space-y-3"><h4 className="text-xs font-semibold uppercase tracking-wide text-slate-400">Content</h4>{content.map(render)}</section>}
        {repeater && (
          <section className="space-y-3">
            <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-400">Items</h4>
            {repeater.items.map((item) => (
              <div key={item.index} className="space-y-2 rounded border p-2">
                <div className="text-xs text-slate-400">Item {item.index + 1}</div>
                {item.fields.map(render)}
              </div>
            ))}
          </section>
        )}
        {style.length > 0 && <section className="space-y-3"><h4 className="text-xs font-semibold uppercase tracking-wide text-slate-400">Style</h4>{style.map(render)}</section>}
        {!content.length && !style.length && !repeater && (
          <p className="text-sm text-slate-500">
            {node.elType === 'widget'
              ? 'This widget has no simple text settings. You can still move, duplicate or delete it.'
              : 'This is a layout block. Select something inside it to edit text, or move, duplicate or delete the whole block.'}
          </p>
        )}
      </div>
    </div>
  );
}

function LayerTree({
  nodes, selectedId, selectedPath, onSelect, depth = 0, onDropMove,
}: {
  onDropMove: (id: string, targetId: string, position: DropPosition) => void;
  nodes: EditorNode[];
  selectedId: string | null;
  selectedPath: string[];
  onSelect: (id: string) => void;
  depth?: number;
}) {
  return (
    <ul className="space-y-px" role={depth === 0 ? 'tree' : 'group'}>
      {nodes.map((n) => (
        <LayerItem key={n.id} node={n} selectedId={selectedId} selectedPath={selectedPath} onSelect={onSelect} depth={depth} onDropMove={onDropMove} />
      ))}
    </ul>
  );
}

const LayerItem = React.memo(function LayerItem({
  node, selectedId, selectedPath, onSelect, depth, onDropMove,
}: {
  onDropMove: (id: string, targetId: string, position: DropPosition) => void;
  node: EditorNode;
  selectedId: string | null;
  selectedPath: string[];
  onSelect: (id: string) => void;
  depth: number;
}) {
  const hasChildren = !!node.elements?.length;
  const onPath = selectedPath.includes(node.id);
  const [open, setOpen] = useState(onPath);
  useEffect(() => {
    if (onPath) setOpen(true);
  }, [onPath]);
  const isSelected = node.id === selectedId;
  const rowRef = useRef<HTMLButtonElement>(null);
  const [dropPos, setDropPos] = useState<DropPosition | null>(null);
  const posFor = (e: React.DragEvent<HTMLElement>): DropPosition => {
    const r = e.currentTarget.getBoundingClientRect();
    const rel = (e.clientY - r.top) / Math.max(1, r.height);
    if (canContain(node) && rel > 0.25 && rel < 0.75) return 'inside';
    return rel < 0.5 ? 'before' : 'after';
  };
  useEffect(() => {
    if (isSelected) rowRef.current?.scrollIntoView({ block: 'nearest' });
  }, [isSelected]);

  return (
    <li role="treeitem" aria-selected={isSelected} aria-expanded={hasChildren ? open : undefined}>
      <div
        className={`flex items-center ${dropPos === 'before' ? 'border-t-2 border-blue-600' : dropPos === 'after' ? 'border-b-2 border-blue-600' : dropPos === 'inside' ? 'rounded bg-blue-100' : 'border-y-2 border-transparent'}`}
        style={{ paddingLeft: depth * 12 }}
        draggable
        data-layer-id={node.id}
        onDragStart={(e) => { e.stopPropagation(); e.dataTransfer.setData('application/x-sf-layer', node.id); e.dataTransfer.effectAllowed = 'move'; }}
        onDragOver={(e) => { if (!e.dataTransfer.types.includes('application/x-sf-layer')) return; e.preventDefault(); e.stopPropagation(); setDropPos(posFor(e)); }}
        onDragLeave={() => setDropPos(null)}
        onDrop={(e) => { e.preventDefault(); e.stopPropagation(); const id = e.dataTransfer.getData('application/x-sf-layer'); const pos = posFor(e); setDropPos(null); if (id && id !== node.id) onDropMove(id, node.id, pos); }}
      >
        {hasChildren ? (
          <button type="button" className="flex h-6 w-5 items-center justify-center text-slate-400 hover:text-slate-700" onClick={() => setOpen((o) => !o)} aria-label={open ? 'Collapse' : 'Expand'}>
            {open ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
          </button>
        ) : (
          <span className="w-5" />
        )}
        <button
          ref={rowRef}
          type="button"
          onClick={() => onSelect(node.id)}
          className={`flex-1 truncate rounded px-1.5 py-1 text-left text-xs ${isSelected ? 'bg-blue-600 text-white' : 'hover:bg-slate-100'}`}
          title={nodeLabel(node)}
        >
          {nodeLabel(node)}
        </button>
      </div>
      {hasChildren && open && (
        <LayerTree nodes={node.elements!} selectedId={selectedId} selectedPath={selectedPath} onSelect={onSelect} depth={depth + 1} onDropMove={onDropMove} />
      )}
    </li>
  );
});

/** Settings of a working SiteForge form (stored in the Shortcode widget). */
function FormFields({ form, onChange }: { form: FormOptions; onChange: (next: FormOptions) => void }) {
  const [draft, setDraft] = useState(form);
  const set = (patch: Partial<FormOptions>) => { const next = { ...draft, ...patch }; setDraft(next); onChange(next); };
  const input = 'w-full rounded-md border border-input bg-background px-2 py-1 text-sm';
  return (
    <section className="space-y-3" data-testid="form-fields">
      <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-400">Form</h4>
      <p className="text-xs text-slate-500">Works on your published WordPress page: messages are saved there and emailed to the business email. Here it is a preview.</p>
      <label className="block text-sm">Kind of form
        <select className={input} value={draft.type} onChange={(e) => set({ type: e.target.value as FormType })}>
          {FORM_TYPES.map((t) => <option key={t} value={t}>{formLabel(t)}</option>)}
        </select>
      </label>
      <label className="block text-sm">Title (optional)
        <input className={input} value={draft.title ?? ''} onChange={(e) => set({ title: e.target.value })} />
      </label>
      <label className="block text-sm">Button text
        <input className={input} value={draft.button ?? ''} placeholder="Default" onChange={(e) => set({ button: e.target.value })} />
      </label>
      <label className="block text-sm">Thank-you message
        <input className={input} value={draft.success ?? ''} placeholder="Default" onChange={(e) => set({ success: e.target.value })} />
      </label>
      {draft.type === 'booking' && (
        <label className="block text-sm">Services to choose from (one per line)
          <textarea className={input} rows={3} value={(draft.services ?? []).join('\n')} onChange={(e) => set({ services: e.target.value.split('\n') })} />
        </label>
      )}
    </section>
  );
}

/** "Rewrite with AI": shows the new text first; nothing changes until "Use this". */
function AiRewrite({ projectId, node, onDone }: { projectId: string; node: EditorNode; onDone: (node: EditorNode) => void }) {
  const [instruction, setInstruction] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [proposal, setProposal] = useState<{ node: EditorNode; changes: { before: string; after: string }[] } | null>(null);
  const run = async () => {
    setBusy(true);
    setMsg(null);
    setProposal(null);
    try {
      const r = await fetch(`/api/projects/${projectId}/fill-section`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ section: node, rewrite: true, instruction }) });
      const j = await r.json().catch(() => ({ error: `The server had a problem (${r.status}).` }));
      if (!r.ok) throw new Error(j.error || `Error ${r.status}`);
      if (!j.slots) { setMsg('No text to rewrite here. Select a section or a text element.'); return; }
      const changes = textChanges(node, j.section as EditorNode);
      if (!changes.length) { setMsg('The AI kept the same text. Try an instruction, e.g. "shorter" or "friendlier".'); return; }
      setProposal({ node: j.section as EditorNode, changes });
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="space-y-2 rounded-md border border-primary/20 bg-accent p-2" data-testid="ai-rewrite">
      <h4 className="flex items-center gap-1 text-xs font-semibold uppercase tracking-wide text-accent-foreground"><Sparkles className="h-3 w-3" /> Rewrite with AI</h4>
      <input className="w-full rounded-md border border-input bg-white px-2 py-1 text-sm" value={instruction} onChange={(e) => setInstruction(e.target.value)} placeholder="Optional: friendlier, shorter, more formal, in Amharic…" onKeyDown={(e) => { if (e.key === 'Enter' && !busy) void run(); }} />
      <Button type="button" size="sm" className="w-full" onClick={run} disabled={busy}>{busy ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Sparkles className="mr-1 h-4 w-4" />}{busy ? 'Writing…' : proposal ? 'Try again' : 'Suggest new text'}</Button>
      {proposal && (
        <div className="space-y-2" data-testid="ai-proposal">
          <p className="text-xs font-medium text-accent-foreground">Suggested changes ({proposal.changes.length})</p>
          <ul className="max-h-72 space-y-2 overflow-auto">
            {proposal.changes.map((c, i) => (
              <li key={i} className="rounded border bg-white p-2 text-xs">
                <p className="text-slate-400 line-through">{c.before || '(empty)'}</p>
                <p className="mt-1 text-sm text-slate-900">{c.after || '(empty)'}</p>
              </li>
            ))}
          </ul>
          <div className="flex gap-2">
            <Button type="button" size="sm" className="flex-1" onClick={() => { onDone(proposal.node); setProposal(null); setMsg('Applied. Undo (Ctrl+Z) brings the old text back.'); }} data-testid="ai-accept">Use this</Button>
            <Button type="button" size="sm" variant="outline" onClick={() => { setProposal(null); setMsg(null); }}>Discard</Button>
          </div>
        </div>
      )}
      {msg && <p className="text-xs text-slate-600" role="status">{msg}</p>}
    </section>
  );
}
