/**
 * The brand guideline slides. Every slide is drawn at 1280×720 and scaled by
 * the deck. The look comes from the chosen template (tokens), the content
 * from the brand. Our own layouts; no third-party template is copied.
 */
import type { CSSProperties, ReactNode } from 'react';
import { contrast, hexToCmyk, hexToRgb, rating, shade, textOn, tint, type BrandGuide } from '@/lib/brand/guide';
import type { LogoSet } from '@/lib/brand/logo-variants';
import { MOCKUPS } from './Mockups';
import type { Tokens } from './tokens';

export const W = 1280;
export const H = 720;

export interface Icons { fav16: string; fav32: string; fav48: string; app: string; appLight: string }
export interface Ctx { b: BrandGuide; t: Tokens; logos: LogoSet | null; icons: Icons | null; n: number; total: number }

type LogoKind = 'clean' | 'white' | 'black' | 'brand';

/** Which logo reads best on this background. */
function kindOn(b: BrandGuide, bg: string): LogoKind {
  if (textOn(bg) !== '#ffffff') return 'clean';
  return b.logoOnDark === 'original' ? 'clean' : 'white';
}

export function BrandLogo({ ctx, kind, w, h, style }: { ctx: Ctx; kind: LogoKind; w: number; h: number; style?: CSSProperties }) {
  const { logos, b, t } = ctx;
  if (logos) return <img src={logos[kind]} alt={`${b.name} logo`} style={{ maxWidth: w, maxHeight: h, objectFit: 'contain', display: 'block', ...style }} />;
  const color = kind === 'white' ? '#ffffff' : kind === 'black' ? '#111111' : b.colors.primary;
  const size = Math.min(h * 0.75, (w / Math.max(3, b.name.length)) * 1.7);
  return <div style={{ fontFamily: t.heading, fontWeight: 800, fontSize: size, color, lineHeight: 1, whiteSpace: 'nowrap', letterSpacing: '-0.02em', ...style }}>{b.name}</div>;
}

const pad2 = (n: number) => String(n).padStart(2, '0');

function Ornament({ t, n }: { t: Tokens; n: number }) {
  const c = t.c;
  switch (t.style.ornament) {
    case 'block': return <div style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: 22, background: c.primary }} />;
    case 'circle': return <><div style={{ position: 'absolute', right: -140, bottom: -160, width: 420, height: 420, borderRadius: '50%', background: c.accent, opacity: 0.22 }} /><div style={{ position: 'absolute', right: 120, top: -60, width: 140, height: 140, borderRadius: '50%', background: c.primary, opacity: 0.14 }} /></>;
    case 'grid': return <div style={{ position: 'absolute', inset: 0, backgroundImage: `linear-gradient(${t.line} 1px, transparent 1px), linear-gradient(90deg, ${t.line} 1px, transparent 1px)`, backgroundSize: '40px 40px', opacity: 0.5 }} />;
    case 'blob': return <svg viewBox="0 0 200 200" style={{ position: 'absolute', right: -80, top: -90, width: 420, height: 420, opacity: 0.35 }}><path fill={tint(c.primary, 0.4)} d="M44.7,-58.2C57.1,-49.6,66,-35.4,70.3,-19.7C74.6,-4,74.3,13.2,67.2,26.9C60.1,40.6,46.2,50.9,31.2,58.4C16.2,65.9,0.1,70.6,-17.3,69.3C-34.7,68,-53.4,60.6,-63.5,46.9C-73.6,33.2,-75.1,13.1,-71.1,-4.9C-67.1,-22.9,-57.6,-38.8,-44.4,-47.5C-31.2,-56.2,-15.6,-57.7,0.6,-58.5C16.8,-59.3,33.6,-59.4,44.7,-58.2Z" transform="translate(100 100)" /></svg>;
    case 'badge': return <div style={{ position: 'absolute', right: 56, top: 48, width: 92, height: 92, borderRadius: '50%', border: `3px solid ${c.primary}`, display: 'flex', alignItems: 'center', justifyContent: 'center', color: c.primary, fontFamily: t.heading, fontSize: 30, fontWeight: 700, transform: 'rotate(-10deg)' }}>{pad2(n)}</div>;
    case 'number': return <div style={{ position: 'absolute', right: 56, top: 10, fontFamily: t.heading, fontSize: 200, fontWeight: 800, color: t.fg, opacity: 0.05, lineHeight: 1 }}>{pad2(n)}</div>;
    default: return null;
  }
}

function Label({ t, n, text }: { t: Tokens; n: number; text: string }) {
  const base: CSSProperties = { fontSize: 15, marginBottom: 14, color: t.ink };
  switch (t.style.label) {
    case 'number': return <div style={{ ...base, fontWeight: 800, fontSize: 18 }}>{pad2(n)}</div>;
    case 'mono': return <div style={{ ...base, fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace' }}>{`// ${pad2(n)} · ${text.toLowerCase()}`}</div>;
    case 'caps': return <div style={{ ...base, letterSpacing: '0.22em', textTransform: 'uppercase', fontWeight: 600, fontSize: 13 }}>{text}</div>;
    default: return null;
  }
}

export function Heading({ t, children, size = 52, color, style }: { t: Tokens; children: ReactNode; size?: number; color?: string; style?: CSSProperties }) {
  const upper = t.hTransform === 'uppercase';
  return (
    <h2 style={{ margin: 0, fontFamily: t.heading, fontWeight: t.hWeight, fontSize: size * t.hScale, lineHeight: 1.05, textTransform: t.hTransform, letterSpacing: upper ? (t.hWeight < 500 ? '0.12em' : '0.01em') : '-0.02em', color: color ?? t.fg, ...style }}>
      {children}
    </h2>
  );
}

/** Standard slide: ornament, label, heading, content, footer. */
function Frame({ ctx, label, title, children, bg }: { ctx: Ctx; label: string; title: string; children: ReactNode; bg?: string }) {
  const { t, b, n, total } = ctx;
  const left = t.style.ornament === 'block' ? 96 : 72;
  return (
    <div style={{ position: 'relative', width: W, height: H, background: bg ?? t.bg, color: t.fg, fontFamily: t.body, overflow: 'hidden' }}>
      <Ornament t={t} n={n} />
      <div style={{ position: 'absolute', inset: `56px 72px 64px ${left}px`, display: 'flex', flexDirection: 'column' }}>
        <Label t={t} n={n} text={label} />
        <Heading t={t} size={44}>{title}</Heading>
        {t.style.ornament === 'line' && <div style={{ height: 1, background: t.line, marginTop: 26 }} />}
        <div style={{ flex: 1, minHeight: 0, marginTop: 30, position: 'relative' }}>{children}</div>
      </div>
      <div style={{ position: 'absolute', left, right: 72, bottom: 26, display: 'flex', justifyContent: 'space-between', fontSize: 12, color: t.muted, letterSpacing: '0.04em' }}>
        <span>{b.name} · Brand guidelines</span>
        <span>{pad2(n)} / {pad2(total)}</span>
      </div>
    </div>
  );
}

const Muted = ({ t, children, size = 18, style }: { t: Tokens; children: ReactNode; size?: number; style?: CSSProperties }) => <p style={{ margin: 0, fontSize: size, lineHeight: 1.6, color: t.muted, ...style }}>{children}</p>;

const Placeholder = ({ t, text }: { t: Tokens; text: string }) => <span style={{ color: t.muted, fontStyle: 'italic', opacity: 0.8 }}>{text}</span>;

function Tile({ ctx, bg, children, caption, h = 190, border }: { ctx: Ctx; bg: string; children: ReactNode; caption?: string; h?: number; border?: boolean }) {
  const { t } = ctx;
  return (
    <div>
      <div style={{ height: h, background: bg, borderRadius: t.radius, display: 'flex', alignItems: 'center', justifyContent: 'center', border: border ? `1px solid ${t.line}` : 'none', overflow: 'hidden', position: 'relative' }}>{children}</div>
      {caption && <div style={{ fontSize: 14, marginTop: 10, color: t.muted }}>{caption}</div>}
    </div>
  );
}

/* ── Slides ─────────────────────────────────────────────────────────── */

export function Cover(ctx: Ctx) {
  const { t, b } = ctx;
  const c = b.colors;
  const year = new Date().getFullYear();
  const bgOf: Record<string, string> = { primary: c.primary, dark: c.dark, light: '#ffffff', accent: c.accent, split: t.bg, gradient: c.dark };
  const bg = bgOf[t.style.coverBg] ?? c.primary;
  const fg = textOn(bg);
  const text = (
    <>
      <div style={{ fontSize: 14, letterSpacing: '0.3em', textTransform: 'uppercase', opacity: 0.75, marginBottom: 26 }}>Brand guidelines · {year}</div>
      <Heading t={t} size={Math.max(44, Math.min(84, (84 * 14) / Math.max(14, b.name.length)))} color={fg}>{b.name}</Heading>
      {b.tagline && <p style={{ margin: '24px 0 0', fontSize: 24, lineHeight: 1.45, opacity: 0.85, maxWidth: 620 }}>{b.tagline}</p>}
    </>
  );
  if (t.style.coverBg === 'split') {
    return (
      <div style={{ position: 'relative', width: W, height: H, background: t.bg, color: t.fg, fontFamily: t.body, display: 'flex' }}>
        <div style={{ flex: 1, padding: 80, display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', color: textOn(t.bg) }}>{text}</div>
        <div style={{ width: 520, background: c.primary, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <BrandLogo ctx={ctx} kind={kindOn(b, c.primary)} w={340} h={220} />
        </div>
      </div>
    );
  }
  return (
    <div style={{ position: 'relative', width: W, height: H, background: t.style.coverBg === 'gradient' ? `linear-gradient(135deg, ${c.dark} 0%, ${shade(c.primary, 0.2)} 65%, ${c.secondary} 100%)` : bg, color: fg, fontFamily: t.body, overflow: 'hidden' }}>
      {t.style.coverBg === 'gradient' && <div style={{ position: 'absolute', inset: 0, backgroundImage: 'linear-gradient(rgba(255,255,255,.07) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.07) 1px, transparent 1px)', backgroundSize: '48px 48px' }} />}
      {t.style.ornament === 'circle' && <div style={{ position: 'absolute', right: -120, top: -120, width: 520, height: 520, borderRadius: '50%', background: c.primary, opacity: 0.35 }} />}
      {t.style.ornament === 'blob' && <Ornament t={{ ...t, c: { ...c, primary: c.light } }} n={1} />}
      {t.style.coverBg === 'light' && <div style={{ position: 'absolute', left: 80, right: 80, top: 360, height: 1, background: 'rgba(17,24,39,.15)' }} />}
      {t.style.ornament === 'block' && <div style={{ position: 'absolute', left: 0, bottom: 0, width: W, height: 26, background: c.accent }} />}
      {t.style.ornament === 'badge' && (
        <div style={{ position: 'absolute', right: 90, top: 90, width: 230, height: 230, borderRadius: '50%', border: `4px solid ${fg}`, outline: `2px solid ${fg}`, outlineOffset: 8, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', transform: 'rotate(-12deg)', fontFamily: t.heading, textTransform: 'uppercase', color: fg, textAlign: 'center' }}>
          <span style={{ fontSize: 15, letterSpacing: '0.3em' }}>Brand</span>
          <span style={{ fontSize: 76, fontWeight: 700, lineHeight: 1 }}>{b.name.slice(0, 1).toUpperCase()}</span>
          <span style={{ fontSize: 13, letterSpacing: '0.2em' }}>Guidelines</span>
        </div>
      )}
      <div style={{ position: 'absolute', left: 80, top: 72 }}><BrandLogo ctx={ctx} kind={kindOn(b, bg)} w={260} h={110} /></div>
      <div style={{ position: 'absolute', left: 80, right: 80, bottom: 80 }}>{text}</div>
    </div>
  );
}

function About(ctx: Ctx) {
  const { t, b } = ctx;
  return (
    <Frame ctx={ctx} label="About" title="Who we are">
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 64, height: '100%' }}>
        <div style={{ fontFamily: t.heading, fontSize: 40 * Math.min(1.1, t.hScale), lineHeight: 1.2, fontWeight: Math.min(t.hWeight, 700), color: t.fg }}>
          {b.tagline ? `“${b.tagline}”` : <Placeholder t={t} text="Your tagline appears here." />}
        </div>
        <div>
          <div style={{ fontSize: 13, letterSpacing: '0.18em', textTransform: 'uppercase', color: t.muted, marginBottom: 14 }}>Mission</div>
          <Muted t={t} size={21} style={{ color: t.fg, opacity: 0.85 }}>{b.texts.mission || <Placeholder t={t} text="Describe what the brand does and for whom. Write it yourself or let AI suggest it." />}</Muted>
          {b.texts.contact && <Muted t={t} size={16} style={{ marginTop: 28 }}>{b.texts.contact}</Muted>}
        </div>
      </div>
    </Frame>
  );
}

function Values(ctx: Ctx) {
  const { t, b } = ctx;
  const values = b.texts.values.length ? b.texts.values : ['Value one', 'Value two', 'Value three'];
  return (
    <Frame ctx={ctx} label="Values" title="What we stand for">
      <div style={{ display: 'grid', gridTemplateColumns: `repeat(${Math.min(3, values.length)}, 1fr)`, gap: 20 }}>
        {values.map((v, i) => (
          <div key={i} style={{ background: t.card, borderRadius: t.radius, padding: '24px 26px', borderTop: `4px solid ${[b.colors.primary, b.colors.accent, b.colors.secondary][i % 3]}`, opacity: b.texts.values.length ? 1 : 0.55 }}>
            <div style={{ fontSize: 14, color: t.muted, marginBottom: 8 }}>{pad2(i + 1)}</div>
            <div style={{ fontFamily: t.heading, fontSize: 26, fontWeight: Math.min(t.hWeight, 700), textTransform: t.hTransform }}>{v}</div>
          </div>
        ))}
      </div>
      <div style={{ marginTop: 36, maxWidth: 900 }}>
        <div style={{ fontSize: 13, letterSpacing: '0.18em', textTransform: 'uppercase', color: t.muted, marginBottom: 10 }}>Tone of voice</div>
        <Muted t={t} size={20} style={{ color: t.fg, opacity: 0.85 }}>{b.texts.tone || <Placeholder t={t} text="How the brand talks: e.g. warm, clear and confident." />}</Muted>
      </div>
    </Frame>
  );
}

function LogoMain(ctx: Ctx) {
  const { t, b } = ctx;
  const stage = t.style.bg === 'dark' ? '#ffffff' : t.card;
  return (
    <Frame ctx={ctx} label="Logo" title="Our logo">
      <div style={{ display: 'grid', gridTemplateColumns: '1.6fr 1fr', gap: 48, height: '100%' }}>
        <div style={{ background: stage, borderRadius: t.radius, display: 'flex', alignItems: 'center', justifyContent: 'center', border: `1px solid ${t.line}` }}>
          <BrandLogo ctx={ctx} kind="clean" w={520} h={260} />
        </div>
        <div style={{ alignSelf: 'center' }}>
          <Muted t={t} size={20} style={{ color: t.fg }}>This is the main version of the {b.name} logo. Use it whenever possible, on white or light backgrounds.</Muted>
          <Muted t={t} size={16} style={{ marginTop: 18 }}>Always use the original files from the logo pack. Don&apos;t redraw, retype or change the logo.</Muted>
          {ctx.logos?.backgroundRemoved && <Muted t={t} size={14} style={{ marginTop: 18 }}>The background of the uploaded file was made transparent automatically.</Muted>}
        </div>
      </div>
    </Frame>
  );
}

function LogoVersions(ctx: Ctx) {
  const { b } = ctx;
  const c = b.colors;
  const photo = `linear-gradient(135deg, ${shade(c.secondary, 0.35)}, ${shade(c.primary, 0.5)} 60%, ${shade(c.accent, 0.4)})`;
  const tiles: { bg: string; kind: LogoKind; caption: string; border?: boolean; css?: string }[] = [
    { bg: '#ffffff', kind: 'clean', caption: 'Full colour, on light', border: true },
    { bg: c.primary, kind: kindOn(b, c.primary) === 'clean' ? 'black' : 'white', caption: 'Inverted, on brand colour' },
    { bg: c.dark, kind: 'white', caption: 'White, on dark' },
    { bg: '#f3f4f6', kind: 'black', caption: 'One colour, black' },
    { bg: tint(c.primary, 0.08), kind: 'brand', caption: 'One colour, brand' },
    { bg: c.dark, kind: 'white', caption: 'On photos (use the white logo)', css: photo },
  ];
  return (
    <Frame ctx={ctx} label="Logo versions" title="Logo versions">
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 22 }}>
        {tiles.map((x) => (
          <Tile key={x.caption} ctx={ctx} bg={x.css ?? x.bg} caption={x.caption} h={178} border={x.border}>
            <BrandLogo ctx={ctx} kind={x.kind} w={220} h={92} />
          </Tile>
        ))}
      </div>
    </Frame>
  );
}

function ClearSpace(ctx: Ctx) {
  const { t, b, logos } = ctx;
  const ratio = logos ? logos.width / logos.height : 3.2;
  const lw = Math.min(380, 150 * ratio), lh = lw / ratio, x = Math.round(lh * 0.5);
  const dash = `2px dashed ${b.colors.accent}`;
  return (
    <Frame ctx={ctx} label="Clear space" title="Clear space & minimum size">
      <div style={{ display: 'grid', gridTemplateColumns: '1.3fr 1fr', gap: 48, height: '100%' }}>
        <div style={{ background: t.style.bg === 'dark' ? '#ffffff' : t.card, borderRadius: t.radius, display: 'flex', alignItems: 'center', justifyContent: 'center', position: 'relative', border: `1px solid ${t.line}` }}>
          <div style={{ border: dash, padding: x, position: 'relative', background: tint(b.colors.accent, 0.08) }}>
            <div style={{ width: lw, height: lh, display: 'flex', alignItems: 'center', justifyContent: 'center', outline: `1px solid ${tint(b.colors.accent, 0.5)}` }}><BrandLogo ctx={ctx} kind="clean" w={lw} h={lh} /></div>
            {(['top', 'bottom', 'left', 'right'] as const).map((s) => (
              <span key={s} style={{ position: 'absolute', [s]: x / 2 - 9, ...(s === 'top' || s === 'bottom' ? { left: '50%', transform: 'translateX(-50%)' } : { top: '50%', transform: 'translateY(-50%)' }), fontSize: 14, fontWeight: 700, color: shade(b.colors.accent, 0.3) }}>x</span>
            ))}
          </div>
        </div>
        <div style={{ alignSelf: 'center' }}>
          <Muted t={t} size={18} style={{ color: t.fg }}>Keep free space around the logo equal to <b>x</b>: half the height of the logo. No text, images or edges inside this area.</Muted>
          <div style={{ display: 'flex', alignItems: 'flex-end', gap: 28, marginTop: 36 }}>
            {[{ w: 160, l: 'Screen: min. 120 px wide' }, { w: 90, l: 'Print: min. 25 mm wide' }].map((s) => (
              <div key={s.l}>
                <div style={{ background: t.style.bg === 'dark' ? '#ffffff' : 'transparent', padding: 6, borderRadius: 4, display: 'inline-block' }}><BrandLogo ctx={ctx} kind="clean" w={s.w} h={s.w / 2} /></div>
                <div style={{ fontSize: 13, color: t.muted, marginTop: 8 }}>{s.l}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </Frame>
  );
}

function SmallSizes(ctx: Ctx) {
  const { t, b, icons } = ctx;
  const c = b.colors;
  const letter = (size: number, bg: string, r = 0) => (
    <div style={{ width: size, height: size, borderRadius: r * size, background: bg, color: textOn(bg), display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: t.heading, fontWeight: 800, fontSize: size * 0.55 }}>{b.name.slice(0, 1).toUpperCase()}</div>
  );
  const img = (src: string | undefined, size: number, fallbackBg: string, r = 0) => (src ? <img src={src} width={size} height={size} alt="" style={{ display: 'block', imageRendering: size <= 32 ? 'pixelated' : 'auto' }} /> : letter(size, fallbackBg, r));
  return (
    <Frame ctx={ctx} label="Small sizes" title="Icons & small sizes">
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 48 }}>
        <div>
          <div style={{ background: '#e5e7eb', borderRadius: '12px 12px 0 0', padding: '12px 14px 0', width: 460 }}>
            <div style={{ background: '#ffffff', borderRadius: '10px 10px 0 0', padding: '10px 14px', display: 'flex', alignItems: 'center', gap: 10, width: 260, fontSize: 14, color: '#111' }}>
              {img(icons?.fav16, 16, c.primary)}<span style={{ overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' }}>{b.name}</span>
            </div>
          </div>
          <div style={{ background: '#ffffff', height: 18, width: 460, borderBottom: '1px solid #e5e7eb' }} />
          <div style={{ fontSize: 14, color: t.muted, margin: '12px 0 34px' }}>Favicon in a browser tab</div>
          <div style={{ display: 'flex', alignItems: 'flex-end', gap: 30 }}>
            {[{ s: 16, src: icons?.fav16 }, { s: 32, src: icons?.fav32 }, { s: 48, src: icons?.fav48 }].map((x) => (
              <div key={x.s} style={{ textAlign: 'center' }}>
                <div style={{ background: '#ffffff', padding: 10, border: `1px solid ${t.line}`, display: 'inline-block', borderRadius: 6 }}>{img(x.src, x.s, c.primary)}</div>
                <div style={{ fontSize: 13, color: t.muted, marginTop: 8 }}>{x.s} px</div>
              </div>
            ))}
          </div>
        </div>
        <div style={{ display: 'flex', gap: 36, alignItems: 'flex-start' }}>
          {[{ src: icons?.app, bg: c.primary, l: 'App icon' }, { src: icons?.appLight, bg: '#ffffff', l: 'App icon, light' }].map((x) => (
            <div key={x.l} style={{ textAlign: 'center' }}>
              <div style={{ borderRadius: 40, overflow: 'hidden', boxShadow: '0 10px 30px rgba(0,0,0,.18)', border: x.bg === '#ffffff' ? '1px solid #e5e7eb' : 'none' }}>{img(x.src, 180, x.bg, 0.22)}</div>
              <div style={{ fontSize: 14, color: t.muted, marginTop: 14 }}>{x.l} · 180 px</div>
            </div>
          ))}
        </div>
      </div>
    </Frame>
  );
}

function Donts(ctx: Ctx) {
  const { t, b } = ctx;
  const c = b.colors;
  const items: { l: string; bg: string; kind: LogoKind; style?: CSSProperties }[] = [
    { l: 'Don’t stretch or squash', bg: '#ffffff', kind: 'clean', style: { transform: 'scaleX(1.55) scaleY(0.8)' } },
    { l: 'Don’t rotate', bg: '#ffffff', kind: 'clean', style: { transform: 'rotate(-16deg)' } },
    { l: 'Don’t change the colours', bg: '#ffffff', kind: 'clean', style: { filter: 'hue-rotate(150deg) saturate(1.6)' } },
    { l: 'Don’t add shadows or effects', bg: '#ffffff', kind: 'clean', style: { filter: 'drop-shadow(6px 6px 0 rgba(0,0,0,.45)) blur(0.6px)' } },
    { l: 'Don’t use on low contrast', bg: tint(c.primary, 0.55), kind: 'brand' },
    { l: 'Don’t place on busy backgrounds', bg: `repeating-linear-gradient(45deg, ${c.accent} 0 14px, ${c.secondary} 14px 28px)`, kind: 'clean' },
  ];
  return (
    <Frame ctx={ctx} label="Don'ts" title="Please don’t">
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 22 }}>
        {items.map((x) => (
          <Tile key={x.l} ctx={ctx} bg={x.bg} caption={x.l} h={178} border>
            <BrandLogo ctx={ctx} kind={x.kind} w={190} h={80} style={x.style} />
            <div style={{ position: 'absolute', top: 10, right: 10, width: 30, height: 30, borderRadius: '50%', background: '#dc2626', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 18, fontWeight: 700, fontFamily: 'system-ui' }}>✕</div>
          </Tile>
        ))}
      </div>
    </Frame>
  );
}

export const COLOR_ROLES = [
  { k: 'primary', name: 'Primary' },
  { k: 'secondary', name: 'Secondary' },
  { k: 'accent', name: 'Accent' },
  { k: 'dark', name: 'Dark' },
  { k: 'light', name: 'Light' },
] as const;

function Colours(ctx: Ctx) {
  const { t, b } = ctx;
  return (
    <Frame ctx={ctx} label="Colours" title="Colour palette">
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 18, height: '100%' }}>
        {COLOR_ROLES.map(({ k, name }) => {
          const hex = b.colors[k];
          const [r, g, bl] = hexToRgb(hex);
          const [cc, m, y, kk] = hexToCmyk(hex);
          return (
            <div key={k} style={{ display: 'flex', flexDirection: 'column', borderRadius: t.radius, overflow: 'hidden', border: `1px solid ${t.line}`, background: t.style.bg === 'dark' ? 'rgba(255,255,255,.04)' : '#ffffff' }}>
              <div style={{ flex: 1, background: hex, padding: 18, color: textOn(hex), fontFamily: t.heading, fontWeight: 700, fontSize: 22, display: 'flex', alignItems: 'flex-end', textTransform: t.hTransform }}>{name}</div>
              <div style={{ padding: '14px 18px', fontSize: 14, lineHeight: 1.75, color: t.fg }}>
                <div><b>HEX</b> <span style={{ float: 'right' }}>{hex.toUpperCase()}</span></div>
                <div><b>RGB</b> <span style={{ float: 'right' }}>{r} {g} {bl}</span></div>
                <div><b>CMYK</b> <span style={{ float: 'right' }}>{cc} {m} {y} {kk}</span></div>
              </div>
            </div>
          );
        })}
      </div>
    </Frame>
  );
}

function Tints(ctx: Ctx) {
  const { t, b } = ctx;
  const c = b.colors;
  const steps = [1, 0.8, 0.6, 0.4, 0.2, 0.1];
  const pairs = [
    { fg: '#ffffff', bg: c.primary, l: 'White on primary' },
    { fg: c.dark, bg: c.light, l: 'Dark on light' },
    { fg: c.primary, bg: '#ffffff', l: 'Primary on white' },
    { fg: textOn(c.accent), bg: c.accent, l: `${textOn(c.accent) === '#ffffff' ? 'White' : 'Black'} on accent` },
    { fg: '#ffffff', bg: c.secondary, l: 'White on secondary' },
    { fg: c.accent, bg: c.dark, l: 'Accent on dark' },
  ];
  return (
    <Frame ctx={ctx} label="Tints & contrast" title="Tints & readable pairs">
      <div style={{ display: 'grid', gridTemplateColumns: '1.1fr 1fr', gap: 48 }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {(['primary', 'secondary', 'accent'] as const).map((k) => (
            <div key={k}>
              <div style={{ fontSize: 13, color: t.muted, marginBottom: 6, textTransform: 'capitalize' }}>{k}</div>
              <div style={{ display: 'flex', borderRadius: t.radius, overflow: 'hidden', border: `1px solid ${t.line}` }}>
                {steps.map((s) => { const hex = tint(c[k], s); return <div key={s} style={{ flex: 1, height: 74, background: hex, color: textOn(hex), fontSize: 11, padding: 7, display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}><span>{Math.round(s * 100)}%</span><span>{hex.toUpperCase()}</span></div>; })}
              </div>
            </div>
          ))}
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, alignContent: 'start' }}>
          {pairs.map((p) => {
            const r = contrast(p.fg, p.bg), rt = rating(r);
            return (
              <div key={p.l} style={{ background: p.bg, color: p.fg, borderRadius: t.radius, padding: '14px 16px', border: `1px solid ${t.line}` }}>
                <div style={{ fontFamily: t.heading, fontSize: 30, fontWeight: 700, lineHeight: 1 }}>Aa</div>
                <div style={{ fontSize: 12, marginTop: 8, opacity: 0.9 }}>{p.l}</div>
                <div style={{ fontSize: 12, marginTop: 6, display: 'flex', justifyContent: 'space-between' }}><span>{r.toFixed(1)}:1</span><span style={{ background: rt === 'Fail' ? '#dc2626' : rt === 'AA large' ? '#d97706' : '#16a34a', color: '#fff', borderRadius: 4, padding: '1px 6px', fontWeight: 700 }}>{rt}</span></div>
              </div>
            );
          })}
        </div>
      </div>
    </Frame>
  );
}

function Typography(ctx: Ctx) {
  const { t, b } = ctx;
  const scale = [{ l: 'H1', s: 56, f: 'h' }, { l: 'H2', s: 40, f: 'h' }, { l: 'H3', s: 28, f: 'h' }, { l: 'Body', s: 18, f: 'b' }, { l: 'Small', s: 14, f: 'b' }] as const;
  return (
    <Frame ctx={ctx} label="Typography" title="Typography">
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 56 }}>
        <div>
          {[{ f: b.fonts.heading, css: t.heading, role: 'Headings', w: t.hWeight }, { f: b.fonts.body, css: t.body, role: 'Body text', w: 400 }].map((x) => (
            <div key={x.role} style={{ display: 'flex', gap: 24, alignItems: 'center', marginBottom: 26 }}>
              <div style={{ fontFamily: x.css, fontSize: 104, fontWeight: x.w, lineHeight: 1, color: t.ink, minWidth: 140 }}>Aa</div>
              <div>
                <div style={{ fontSize: 13, color: t.muted, letterSpacing: '0.12em', textTransform: 'uppercase' }}>{x.role}{x.f.source === 'upload' ? ' · uploaded font' : ' · Google Fonts'}</div>
                <div style={{ fontFamily: x.css, fontSize: 30, fontWeight: x.w, marginTop: 4 }}>{x.f.family}</div>
                <div style={{ fontFamily: x.css, fontSize: 15, color: t.muted, marginTop: 6 }}>ABCDEFGHIJKLM abcdefghijklm 0123456789</div>
              </div>
            </div>
          ))}
        </div>
        <div style={{ borderLeft: `1px solid ${t.line}`, paddingLeft: 40 }}>
          {scale.map((x) => (
            <div key={x.l} style={{ display: 'flex', alignItems: 'baseline', gap: 18, marginBottom: 12 }}>
              <span style={{ width: 70, fontSize: 12, color: t.muted }}>{x.l} · {x.s}</span>
              <span style={{ fontFamily: x.f === 'h' ? t.heading : t.body, fontSize: x.s, fontWeight: x.f === 'h' ? t.hWeight : 400, textTransform: x.f === 'h' ? t.hTransform : 'none', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', lineHeight: 1.2 }}>{x.f === 'h' ? 'Make it yours' : 'Clear words that people enjoy reading.'}</span>
            </div>
          ))}
        </div>
      </div>
    </Frame>
  );
}

function MockupSlide(ctx: Ctx, items: typeof MOCKUPS[number][], title: string) {
  const { t, b, logos } = ctx;
  return (
    <Frame ctx={ctx} label="Mock-ups" title={title}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 20, height: '100%' }}>
        {items.map(({ id, name, C }) => (
          <div key={id} style={{ display: 'flex', flexDirection: 'column' }}>
            <div style={{ flex: 1, background: t.style.bg === 'dark' ? 'rgba(255,255,255,.92)' : t.card, borderRadius: t.radius, padding: 10, border: `1px solid ${t.line}` }}>
              <C b={b} logos={logos} heading={t.heading} body={t.body} />
            </div>
            <div style={{ fontSize: 14, color: t.muted, marginTop: 10 }}>{name}</div>
          </div>
        ))}
      </div>
    </Frame>
  );
}

const Mockups1 = (ctx: Ctx) => MockupSlide(ctx, MOCKUPS.slice(0, 4), 'The brand in use');
const Mockups2 = (ctx: Ctx) => MockupSlide(ctx, MOCKUPS.slice(4, 8), 'Print & digital');

function Website(ctx: Ctx) {
  const { t, b } = ctx;
  const c = b.colors;
  return (
    <Frame ctx={ctx} label="Website" title="On the website">
      <div style={{ display: 'grid', gridTemplateColumns: '1.7fr 1fr', gap: 40, height: '100%' }}>
        <div style={{ borderRadius: 12, overflow: 'hidden', boxShadow: '0 20px 50px rgba(0,0,0,.18)', background: '#fff', display: 'flex', flexDirection: 'column', color: '#111' }}>
          <div style={{ background: '#e5e7eb', height: 30, display: 'flex', alignItems: 'center', gap: 6, padding: '0 12px' }}>{['#f87171', '#fbbf24', '#34d399'].map((x) => <span key={x} style={{ width: 10, height: 10, borderRadius: '50%', background: x }} />)}</div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 24px', borderBottom: '1px solid #f1f5f9' }}>
            <BrandLogo ctx={ctx} kind="clean" w={120} h={30} />
            <div style={{ display: 'flex', gap: 18, fontSize: 12, fontFamily: t.body, color: '#374151' }}>{['Home', 'About', 'Services', 'Contact'].map((x) => <span key={x}>{x}</span>)}</div>
          </div>
          <div style={{ flex: 1, background: `linear-gradient(120deg, ${c.primary}, ${c.secondary})`, padding: '34px 30px', color: textOn(c.primary), position: 'relative' }}>
            <div style={{ fontFamily: t.heading, fontWeight: t.hWeight, textTransform: t.hTransform, fontSize: 34 * t.hScale, lineHeight: 1.1, maxWidth: 420 }}>{b.tagline || `Welcome to ${b.name}`}</div>
            <div style={{ fontFamily: t.body, fontSize: 13, opacity: 0.85, marginTop: 12, maxWidth: 380 }}>{(b.texts.mission || 'A short sentence about what you offer and why it matters.').slice(0, 120)}</div>
            <div style={{ display: 'inline-block', marginTop: 18, background: c.accent, color: textOn(c.accent), padding: '9px 18px', borderRadius: Math.min(t.radius, 24), fontSize: 13, fontWeight: 700, fontFamily: t.body }}>Get in touch</div>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 12, padding: 18, background: c.light }}>
            {[0, 1, 2].map((i) => <div key={i} style={{ background: '#fff', borderRadius: Math.min(t.radius, 12), padding: 12 }}><div style={{ width: 22, height: 22, borderRadius: 6, background: tint(c.primary, 0.2), marginBottom: 8 }} /><div style={{ height: 6, background: '#e5e7eb', borderRadius: 3, width: '80%' }} /><div style={{ height: 6, background: '#f1f5f9', borderRadius: 3, width: '60%', marginTop: 6 }} /></div>)}
          </div>
        </div>
        <div style={{ alignSelf: 'center' }}>
          <Muted t={t} size={19} style={{ color: t.fg }}>The website uses the same logo, colours and fonts, so print, social media and web all look like one brand.</Muted>
          <Muted t={t} size={15} style={{ marginTop: 16 }}>Buttons use the accent colour. Headings use {b.fonts.heading.family}; text uses {b.fonts.body.family}.</Muted>
        </div>
      </div>
    </Frame>
  );
}

function Closing(ctx: Ctx) {
  const { t, b } = ctx;
  const bg = t.style.coverBg === 'light' ? b.colors.primary : t.style.coverBg === 'accent' ? b.colors.accent : t.style.coverBg === 'split' ? b.colors.primary : t.style.coverBg === 'primary' ? b.colors.primary : b.colors.dark;
  const fg = textOn(bg);
  return (
    <div style={{ width: W, height: H, background: bg, color: fg, fontFamily: t.body, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', textAlign: 'center', gap: 30 }}>
      <BrandLogo ctx={ctx} kind={kindOn(b, bg)} w={300} h={130} />
      <Heading t={t} size={60} color={fg}>Thank you</Heading>
      <p style={{ margin: 0, fontSize: 19, opacity: 0.8, maxWidth: 640, lineHeight: 1.5 }}>{b.texts.contact || 'Questions about the brand? Get in touch with the team.'}</p>
    </div>
  );
}

export const SLIDES: { id: string; title: string; render: (ctx: Ctx) => ReactNode }[] = [
  { id: 'cover', title: 'Cover', render: Cover },
  { id: 'about', title: 'About', render: About },
  { id: 'values', title: 'Values & tone', render: Values },
  { id: 'logo', title: 'Logo', render: LogoMain },
  { id: 'versions', title: 'Logo versions', render: LogoVersions },
  { id: 'clearspace', title: 'Clear space', render: ClearSpace },
  { id: 'icons', title: 'Small sizes', render: SmallSizes },
  { id: 'donts', title: "Don'ts", render: Donts },
  { id: 'colours', title: 'Colours', render: Colours },
  { id: 'tints', title: 'Tints & contrast', render: Tints },
  { id: 'type', title: 'Typography', render: Typography },
  { id: 'mockups1', title: 'Mock-ups', render: Mockups1 },
  { id: 'mockups2', title: 'Print & digital', render: Mockups2 },
  { id: 'website', title: 'Website', render: Website },
  { id: 'closing', title: 'Closing', render: Closing },
];
