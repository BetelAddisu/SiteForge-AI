'use client';

/**
 * The brand guideline as a 16:9 slide deck: scaled slide list, full-screen
 * present mode (arrow keys), PDF through the browser's print dialog (one
 * slide per page) and a logo pack ZIP made in the browser.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, Download, FileDown, Maximize2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { googleFontsUrl, hexToCmyk, hexToRgb, textOn, type BrandGuide } from '@/lib/brand/guide';
import { makeIcon, makeLogoSet, type LogoSet } from '@/lib/brand/logo-variants';
import { COLOR_ROLES, H, SLIDES, W, type Ctx, type Icons } from './Slides';
import { tokens } from './tokens';

export interface FontFile { family: string; url: string; format?: string }

/** Load the brand's fonts: Google stylesheet + uploaded files (FontFace). */
export function useBrandFonts(brand: BrandGuide, fontFiles: FontFile[]) {
  const gUrl = googleFontsUrl(brand);
  useEffect(() => {
    if (!gUrl) return;
    const id = 'sf-brand-gfonts';
    let link = document.getElementById(id) as HTMLLinkElement | null;
    if (!link) { link = document.createElement('link'); link.id = id; link.rel = 'stylesheet'; document.head.appendChild(link); }
    if (link.href !== gUrl) link.href = gUrl;
  }, [gUrl]);
  const filesKey = fontFiles.map((f) => f.url).join('|');
  useEffect(() => {
    for (const f of fontFiles) {
      try {
        const face = new FontFace(f.family, `url(${f.url})`, { display: 'swap' });
        document.fonts.add(face);
        face.load().catch(() => {});
      } catch { /* old browser */ }
    }
  }, [filesKey]);
}

/** Logo versions + icons, made in the browser from the uploaded logo. */
export function useLogoVersions(logo: string | null, primary: string) {
  const [state, setState] = useState<{ logos: LogoSet | null; icons: Icons | null }>({ logos: null, icons: null });
  useEffect(() => {
    let alive = true;
    if (!logo) { setState({ logos: null, icons: null }); return; }
    (async () => {
      try {
        const logos = await makeLogoSet(logo, primary);
        const onPrimary = textOn(primary) === '#ffffff' ? logos.white : logos.clean;
        const [fav16, fav32, fav48, app, appLight] = await Promise.all([
          makeIcon(logos.clean, 16, null, 0.02), makeIcon(logos.clean, 32, null, 0.04), makeIcon(logos.clean, 48, null, 0.06),
          makeIcon(onPrimary, 360, primary, 0.2, 0.22), makeIcon(logos.clean, 360, '#ffffff', 0.2, 0.22),
        ]);
        if (alive) setState({ logos, icons: { fav16, fav32, fav48, app, appLight } });
      } catch { if (alive) setState({ logos: null, icons: null }); }
    })();
    return () => { alive = false; };
  }, [logo, primary]);
  return state;
}

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

/** One slide scaled to the given width. */
export function ScaledSlide({ ctx, index, width }: { ctx: Omit<Ctx, 'n' | 'total'>; index: number; width: number }) {
  const s = width / W;
  return (
    <div style={{ width, height: H * s, overflow: 'hidden', position: 'relative' }}>
      <div style={{ width: W, height: H, transform: `scale(${s})`, transformOrigin: '0 0' }}>{SLIDES[index].render({ ...ctx, n: index + 1, total: SLIDES.length })}</div>
    </div>
  );
}

const PRINT_CSS = `
@media screen { #sf-brand-print { display: none; } }
@media print {
  @page { size: ${W}px ${H}px; margin: 0; }
  html, body { margin: 0 !important; padding: 0 !important; background: #fff !important; }
  body > *:not(#sf-brand-print) { display: none !important; }
  #sf-brand-print { display: block; }
  #sf-brand-print > div { width: ${W}px; height: ${H}px; overflow: hidden; break-after: page; page-break-after: always; }
  #sf-brand-print, #sf-brand-print * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
}`;

async function toBytes(url: string): Promise<Uint8Array> {
  return new Uint8Array(await (await fetch(url)).arrayBuffer());
}

async function downloadLogoPack(b: BrandGuide, logos: LogoSet | null, icons: Icons | null) {
  const JSZip = (await import('jszip')).default;
  const zip = new JSZip();
  const slug = b.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'brand';
  if (logos) {
    const logo = zip.folder('logo')!;
    logo.file(`${slug}-logo-full-colour.png`, await toBytes(logos.clean));
    logo.file(`${slug}-logo-white.png`, await toBytes(logos.white));
    logo.file(`${slug}-logo-black.png`, await toBytes(logos.black));
    logo.file(`${slug}-logo-brand-colour.png`, await toBytes(logos.brand));
    logo.file(`${slug}-logo-original.png`, await toBytes(logos.original));
  }
  if (logos && icons) {
    const ic = zip.folder('icons')!;
    ic.file('favicon-16.png', await toBytes(icons.fav16));
    ic.file('favicon-32.png', await toBytes(icons.fav32));
    ic.file('favicon-48.png', await toBytes(icons.fav48));
    ic.file('app-icon.png', await toBytes(icons.app));
    ic.file('app-icon-light.png', await toBytes(icons.appLight));
    ic.file('app-icon-512.png', await toBytes(await makeIcon(textOn(b.colors.primary) === '#ffffff' ? logos.white : logos.clean, 512, b.colors.primary, 0.2, 0.22)));
  }
  const colours = COLOR_ROLES.map(({ k, name }) => {
    const hex = b.colors[k];
    return `${name.padEnd(10)} HEX ${hex.toUpperCase()}   RGB ${hexToRgb(hex).join(' ')}   CMYK ${hexToCmyk(hex).join(' ')}`;
  }).join('\n');
  zip.file('colours.txt', `${b.name} colours\n\n${colours}\n`);
  zip.file('fonts.txt', `Headings: ${b.fonts.heading.family}${b.fonts.heading.source === 'google' ? ' (Google Fonts: https://fonts.google.com/specimen/' + b.fonts.heading.family.replace(/ /g, '+') + ')' : ' (uploaded font)'}\nBody: ${b.fonts.body.family}${b.fonts.body.source === 'google' ? ' (Google Fonts: https://fonts.google.com/specimen/' + b.fonts.body.family.replace(/ /g, '+') + ')' : ' (uploaded font)'}\n`);
  const blob = await zip.generateAsync({ type: 'blob' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${slug}-brand-pack.zip`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

export function BrandDeck({ brand, logo, fontFiles, toolbar = true, versions }: {
  brand: BrandGuide; logo: string | null; fontFiles: FontFile[]; toolbar?: boolean;
  /** Logo versions made by the parent (so they aren't made twice). */
  versions?: { logos: LogoSet | null; icons: Icons | null };
}) {
  useBrandFonts(brand, fontFiles);
  const own = useLogoVersions(versions ? null : logo, brand.colors.primary);
  const { logos, icons } = versions ?? own;
  const t = useMemo(() => tokens(brand), [brand]);
  const ctx = useMemo(() => ({ b: brand, t, logos, icons }), [brand, t, logos, icons]);
  const [ref, width] = useWidth<HTMLDivElement>();
  const [present, setPresent] = useState<number | null>(null);
  const [printing, setPrinting] = useState(false);
  const [packBusy, setPackBusy] = useState(false);

  const print = useCallback(() => {
    setPrinting(true);
    // Let the print copy render and fonts settle, then open the dialog.
    setTimeout(() => {
      document.fonts?.ready.then(() => {
        const done = () => { setPrinting(false); window.removeEventListener('afterprint', done); };
        window.addEventListener('afterprint', done);
        window.print();
      });
    }, 300);
  }, []);

  return (
    <div data-testid="brand-deck">
      <style>{PRINT_CSS}</style>
      {toolbar && (
        <div className="mb-4 flex flex-wrap gap-2">
          <Button size="sm" onClick={() => setPresent(0)} data-testid="deck-present"><Maximize2 className="mr-1.5 h-4 w-4" />Present</Button>
          <Button size="sm" variant="outline" onClick={print} data-testid="deck-pdf"><FileDown className="mr-1.5 h-4 w-4" />Save as PDF</Button>
          <Button size="sm" variant="outline" disabled={packBusy} onClick={async () => { setPackBusy(true); try { await downloadLogoPack(brand, logos, icons); } finally { setPackBusy(false); } }} data-testid="deck-pack"><Download className="mr-1.5 h-4 w-4" />{packBusy ? 'Packing…' : 'Logo pack (ZIP)'}</Button>
        </div>
      )}
      <div ref={ref} className="space-y-5">
        {width > 0 && SLIDES.map((s, i) => (
          <div key={s.id} data-testid={`slide-${s.id}`} className="cursor-pointer overflow-hidden rounded-lg shadow-md ring-1 ring-black/5" onClick={() => setPresent(i)}>
            <ScaledSlide ctx={ctx} index={i} width={width} />
          </div>
        ))}
      </div>
      {present !== null && <Presenter ctx={ctx} start={present} onClose={() => setPresent(null)} />}
      {printing && createPortal(
        <div id="sf-brand-print">{SLIDES.map((s, i) => <div key={s.id}>{s.render({ ...ctx, n: i + 1, total: SLIDES.length })}</div>)}</div>,
        document.body,
      )}
    </div>
  );
}

function Presenter({ ctx, start, onClose }: { ctx: Omit<Ctx, 'n' | 'total'>; start: number; onClose: () => void }) {
  const [i, setI] = useState(start);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const box = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  const go = useCallback((d: number) => setI((x) => Math.max(0, Math.min(SLIDES.length - 1, x + d))), []);
  useEffect(() => {
    const fit = () => setSize({ w: window.innerWidth, h: window.innerHeight });
    fit();
    window.addEventListener('resize', fit);
    const key = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight' || e.key === ' ' || e.key === 'PageDown') { e.preventDefault(); go(1); }
      else if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); go(-1); }
      else if (e.key === 'Escape') close.current();
    };
    window.addEventListener('keydown', key);
    box.current?.requestFullscreen?.().catch(() => {});
    const exit = () => { if (!document.fullscreenElement) close.current(); };
    document.addEventListener('fullscreenchange', exit);
    return () => {
      window.removeEventListener('resize', fit);
      window.removeEventListener('keydown', key);
      document.removeEventListener('fullscreenchange', exit);
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    };
  }, [go]);
  const width = Math.min(size.w, (size.h * W) / H);
  return (
    <div ref={box} data-testid="deck-presenter" className="fixed inset-0 z-[100] flex items-center justify-center bg-black" onClick={() => go(1)}>
      {width > 0 && <ScaledSlide ctx={ctx} index={i} width={width} />}
      <div className="absolute bottom-4 left-1/2 flex -translate-x-1/2 items-center gap-3 rounded-full bg-white/10 px-3 py-1.5 text-sm text-white backdrop-blur" onClick={(e) => e.stopPropagation()}>
        <button aria-label="Previous slide" onClick={() => go(-1)}><ChevronLeft className="h-5 w-5" /></button>
        <span data-testid="deck-counter">{i + 1} / {SLIDES.length}</span>
        <button aria-label="Next slide" onClick={() => go(1)}><ChevronRight className="h-5 w-5" /></button>
        <button aria-label="Close" onClick={onClose} className="ml-2"><X className="h-5 w-5" /></button>
      </div>
    </div>
  );
}
