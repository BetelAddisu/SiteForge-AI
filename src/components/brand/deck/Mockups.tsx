/**
 * Mock-ups drawn as SVG (our own drawings, styled like studio product photos): soft light,
 * shadows, fabric folds and texture, the logo printed onto the surface. The logo and brand
 * colours are placed automatically. All drawings are portrait (200 × 300) and fill their tile.
 */
import { useId } from 'react';
import { contrast, shade, textOn, tint, type BrandGuide } from '@/lib/brand/guide';
import type { LogoSet } from '@/lib/brand/logo-variants';

interface P { b: BrandGuide; logos: LogoSet | null; heading: string; body: string }

/** Cut text at a word boundary (no half words). */
export function short(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max + 1).replace(/\s+\S*$/, '');
  return cut || text.slice(0, max);
}

/** Split text into at most two lines of about `max` characters. */
function twoLines(text: string, max: number): [string, string] {
  const first = short(text, max);
  return [first, short(text.slice(first.length).trim(), max)];
}

type LogoKind = keyof Pick<LogoSet, 'clean' | 'white' | 'black' | 'brand'>;

/** The colour logo when it shows on this surface, else the white or black version. */
function logoOn(surface: string, b: BrandGuide, colour: LogoKind = 'clean'): LogoKind {
  if (contrast(b.colors.primary, surface) >= 2.2) return colour;
  return textOn(surface) === '#ffffff' ? 'white' : 'black';
}

/** Logo image fitted in a box (keeps proportions); a text fallback when there's no logo yet. */
function Logo({ logos, kind, x, y, w, h, b, color, filter, opacity }: { logos: LogoSet | null; kind: LogoKind; x: number; y: number; w: number; h: number; b: BrandGuide; color?: string; filter?: string; opacity?: number }) {
  if (logos) return <image href={logos[kind]} x={x} y={y} width={w} height={h} preserveAspectRatio="xMidYMid meet" filter={filter} opacity={opacity} />;
  return <text x={x + w / 2} y={y + h / 2} textAnchor="middle" dominantBaseline="middle" fontSize={Math.min(h * 0.7, (w / Math.max(4, b.name.length)) * 1.6)} fontWeight={800} fill={color ?? (kind === 'white' ? '#fff' : b.colors.primary)} filter={filter} opacity={opacity}>{b.name}</text>;
}

/** Ids that stay unique when the same slide is on the page several times (thumbnails, print, present). */
function useIds() {
  const raw = useId().replace(/[^a-zA-Z0-9]/g, '');
  const id = (name: string) => `${name}${raw}`;
  const url = (name: string) => `url(#${id(name)})`;
  return { id, url };
}

/** Studio backdrop (soft light in the middle) and the shared filters. */
function Studio({ id, tone = '#efece7', floor = true }: { id: (n: string) => string; tone?: string; floor?: boolean }) {
  return (
    <>
      <defs>
        <radialGradient id={id('bg')} cx="50%" cy="38%" r="75%">
          <stop offset="0" stopColor={tint(tone, 0.55)} />
          <stop offset=".65" stopColor={tone} />
          <stop offset="1" stopColor={shade(tone, 0.12)} />
        </radialGradient>
        <linearGradient id={id('floor')} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={shade(tone, 0.06)} stopOpacity="0" />
          <stop offset="1" stopColor={shade(tone, 0.14)} stopOpacity=".9" />
        </linearGradient>
        <filter id={id('soft')} x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="6" /></filter>
        <filter id={id('blur2')} x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="2.2" /></filter>
        <filter id={id('drop')} x="-30%" y="-30%" width="160%" height="170%">
          <feDropShadow dx="0" dy="6" stdDeviation="6" floodColor="#000" floodOpacity=".22" />
        </filter>
        {/* Fabric / paper grain */}
        <filter id={id('grain')} x="0" y="0" width="100%" height="100%">
          <feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="2" seed="3" result="n" />
          <feColorMatrix in="n" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 .55 0" />
          <feComposite in2="SourceGraphic" operator="in" />
        </filter>
        {/* Print on fabric: follows the folds a little */}
        <filter id={id('print')} x="-5%" y="-5%" width="110%" height="110%">
          <feTurbulence type="fractalNoise" baseFrequency=".035" numOctaves="2" seed="8" result="w" />
          <feDisplacementMap in="SourceGraphic" in2="w" scale="3" xChannelSelector="R" yChannelSelector="G" />
        </filter>
      </defs>
      <rect x="-50" y="-50" width="300" height="400" fill={`url(#${id('bg')})`} />
      {floor && <rect x="-50" y="215" width="300" height="135" fill={`url(#${id('floor')})`} />}
    </>
  );
}

export function TShirt({ b, logos }: P) {
  const { id, url } = useIds();
  const fill = b.colors.primary;
  const shirt = 'M70 52 Q100 66 130 52 L172 72 Q178 76 180 82 L188 116 Q176 124 160 126 L154 112 L154 252 Q100 262 46 252 L46 112 L40 126 Q24 124 12 116 L20 82 Q22 76 28 72 Z';
  const logoKind: LogoKind = textOn(fill) === '#ffffff' ? 'white' : 'black';
  return (
    <svg viewBox="0 0 200 300" width="100%" height="100%" preserveAspectRatio="xMidYMid slice">
      <Studio id={id} />
      <defs>
        <clipPath id={id('shirt')}><path d={shirt} /></clipPath>
        <linearGradient id={id('side')} x1="0" x2="1">
          <stop offset="0" stopColor="#000" stopOpacity=".28" /><stop offset=".22" stopColor="#000" stopOpacity="0" />
          <stop offset=".5" stopColor="#fff" stopOpacity=".07" /><stop offset=".78" stopColor="#000" stopOpacity="0" />
          <stop offset="1" stopColor="#000" stopOpacity=".3" />
        </linearGradient>
        <linearGradient id={id('top')} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity=".1" /><stop offset=".6" stopColor="#000" stopOpacity="0" /><stop offset="1" stopColor="#000" stopOpacity=".18" />
        </linearGradient>
      </defs>
      {/* hanger */}
      <path d="M100 52 V36 Q100 28 106 28 Q112 28 112 22 Q112 16 106 16 Q100 16 100 22" fill="none" stroke="#8b8b8b" strokeWidth="2.2" strokeLinecap="round" />
      <ellipse cx="100" cy="262" rx="62" ry="7" fill="#000" opacity=".18" filter={url('soft')} />
      <g filter={url('drop')}>
        <path d={shirt} fill={fill} />
      </g>
      <g clipPath={url('shirt')}>
        <rect x="0" y="40" width="200" height="230" fill={url('side')} />
        <rect x="0" y="40" width="200" height="230" fill={url('top')} />
        {/* folds */}
        <g filter={url('blur2')} fill="none" strokeLinecap="round">
          <path d="M60 150 Q72 200 64 250" stroke="#000" strokeOpacity=".22" strokeWidth="7" />
          <path d="M66 150 Q78 200 70 250" stroke="#fff" strokeOpacity=".12" strokeWidth="4" />
          <path d="M140 140 Q128 190 138 250" stroke="#000" strokeOpacity=".2" strokeWidth="7" />
          <path d="M134 140 Q122 190 132 250" stroke="#fff" strokeOpacity=".1" strokeWidth="4" />
          <path d="M50 108 Q70 96 84 112" stroke="#000" strokeOpacity=".18" strokeWidth="5" />
          <path d="M150 108 Q130 96 116 112" stroke="#000" strokeOpacity=".18" strokeWidth="5" />
          <path d="M80 232 Q100 240 120 230" stroke="#000" strokeOpacity=".16" strokeWidth="6" />
        </g>
        <Logo logos={logos} kind={logoKind} x={72} y={102} w={56} h={44} b={b} filter={url('print')} opacity={0.94} />
        <rect x="0" y="40" width="200" height="230" fill={shade(fill, 0.4)} filter={url('grain')} opacity={logoKind === 'white' ? 0.35 : 0.14} />
      </g>
      {/* collar, hems, stitching */}
      <path d="M70 52 Q100 72 130 52" fill="none" stroke={shade(fill, 0.35)} strokeWidth="5" />
      <path d="M73 55 Q100 73 127 55" fill="none" stroke={tint(fill, 0.25)} strokeWidth=".8" strokeDasharray="2 1.5" opacity=".7" />
      <path d="M48 247 Q100 257 152 247" fill="none" stroke={shade(fill, 0.3)} strokeWidth=".8" strokeDasharray="2 1.5" />
      <path d="M14 110 Q26 118 40 120" fill="none" stroke={shade(fill, 0.3)} strokeWidth=".8" strokeDasharray="2 1.5" />
      <path d="M186 110 Q174 118 160 120" fill="none" stroke={shade(fill, 0.3)} strokeWidth=".8" strokeDasharray="2 1.5" />
    </svg>
  );
}

export function Tote({ b, logos }: P) {
  const { id, url } = useIds();
  const canvas = '#ece3d0';
  const bag = 'M38 112 L162 112 L170 262 Q100 270 30 262 Z';
  return (
    <svg viewBox="0 0 200 300" width="100%" height="100%" preserveAspectRatio="xMidYMid slice">
      <Studio id={id} tone="#e9ecef" />
      <defs>
        <clipPath id={id('bag')}><path d={bag} /></clipPath>
        <linearGradient id={id('shade')} x1="0" x2="1">
          <stop offset="0" stopColor="#000" stopOpacity=".16" /><stop offset=".3" stopColor="#000" stopOpacity="0" />
          <stop offset=".7" stopColor="#000" stopOpacity="0" /><stop offset="1" stopColor="#000" stopOpacity=".18" />
        </linearGradient>
        <filter id={id('weave')} x="0" y="0" width="100%" height="100%">
          <feTurbulence type="fractalNoise" baseFrequency="1.6 .6" numOctaves="2" seed="5" result="n" />
          <feColorMatrix in="n" type="matrix" values="0 0 0 0 .35  0 0 0 0 .3  0 0 0 0 .22  0 0 0 .5 0" />
          <feComposite in2="SourceGraphic" operator="in" />
        </filter>
      </defs>
      {/* handles behind and in front */}
      <path d="M62 114 Q62 46 100 46 Q138 46 138 114" fill="none" stroke={shade(canvas, 0.22)} strokeWidth="9" />
      <ellipse cx="100" cy="268" rx="72" ry="7" fill="#000" opacity=".2" filter={url('soft')} />
      <g filter={url('drop')}><path d={bag} fill={canvas} /></g>
      <g clipPath={url('bag')}>
        <rect x="20" y="100" width="160" height="175" fill={url('shade')} />
        <g filter={url('blur2')} fill="none">
          <path d="M70 116 Q78 190 66 262" stroke="#000" strokeOpacity=".1" strokeWidth="6" />
          <path d="M132 116 Q126 200 136 262" stroke="#000" strokeOpacity=".09" strokeWidth="6" />
        </g>
        <rect x="20" y="112" width="160" height="10" fill="#000" opacity=".07" />
        <Logo logos={logos} kind={logoOn(canvas, b, 'brand')} x={58} y={150} w={84} h={70} b={b} filter={url('print')} opacity={0.9} />
        <rect x="20" y="100" width="160" height="175" fill={canvas} filter={url('weave')} opacity=".55" />
      </g>
      <path d="M40 121 L160 121" stroke={shade(canvas, 0.25)} strokeWidth=".8" strokeDasharray="2 1.5" />
      <path d="M70 114 Q70 56 100 56 Q130 56 130 114" fill="none" stroke={shade(canvas, 0.08)} strokeWidth="9" />
      <path d="M70 114 Q70 56 100 56 Q130 56 130 114" fill="none" stroke={shade(canvas, 0.3)} strokeWidth=".7" strokeDasharray="2 1.5" />
    </svg>
  );
}

export function Mug({ b, logos }: P) {
  const { id, url } = useIds();
  return (
    <svg viewBox="0 0 200 300" width="100%" height="100%" preserveAspectRatio="xMidYMid slice">
      <Studio id={id} tone={tint(b.colors.secondary, 0.16)} />
      <defs>
        <linearGradient id={id('cyl')} x1="0" x2="1">
          <stop offset="0" stopColor="#000" stopOpacity=".26" /><stop offset=".12" stopColor="#000" stopOpacity=".06" />
          <stop offset=".3" stopColor="#fff" stopOpacity=".55" /><stop offset=".42" stopColor="#fff" stopOpacity="0" />
          <stop offset=".8" stopColor="#000" stopOpacity=".08" /><stop offset="1" stopColor="#000" stopOpacity=".3" />
        </linearGradient>
        <linearGradient id={id('inner')} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#c9c9c9" /><stop offset="1" stopColor="#f2f2f2" />
        </linearGradient>
        <clipPath id={id('body')}><path d="M40 112 H146 V232 Q146 252 126 252 H60 Q40 252 40 232 Z" /></clipPath>
      </defs>
      <ellipse cx="96" cy="256" rx="64" ry="8" fill="#000" opacity=".25" filter={url('soft')} />
      {/* handle */}
      <path d="M144 140 Q182 140 180 182 Q178 222 142 222" fill="none" stroke="#000" strokeOpacity=".12" strokeWidth="13" filter={url('blur2')} transform="translate(2 3)" />
      <path d="M144 140 Q182 140 180 182 Q178 222 142 222" fill="none" stroke="#e9e9e9" strokeWidth="13" />
      <path d="M146 146 Q174 148 172 182 Q170 214 144 214" fill="none" stroke="#fff" strokeOpacity=".7" strokeWidth="2" />
      {/* body */}
      <path d="M40 112 H146 V232 Q146 252 126 252 H60 Q40 252 40 232 Z" fill="#fafafa" />
      <g clipPath={url('body')}>
        <rect x="40" y="214" width="106" height="16" fill={b.colors.primary} />
        <Logo logos={logos} kind={logoOn('#fafafa', b)} x={64} y={140} w={58} h={52} b={b} />
        <rect x="40" y="100" width="106" height="160" fill={url('cyl')} />
      </g>
      {/* rim */}
      <ellipse cx="93" cy="112" rx="53" ry="9" fill="#fdfdfd" />
      <ellipse cx="93" cy="113" rx="48" ry="6.5" fill={url('inner')} />
      <ellipse cx="93" cy="114.5" rx="44" ry="4.5" fill="#3b2416" opacity=".9" />
      <path d="M56 124 Q58 180 56 238" stroke="#fff" strokeOpacity=".6" strokeWidth="3" fill="none" filter={url('blur2')} />
    </svg>
  );
}

export function BusinessCard({ b, logos, heading, body }: P) {
  const { id, url } = useIds();
  const c = b.colors;
  const site = b.name.toLowerCase().replace(/[^a-z0-9]/g, '') || 'brand';
  return (
    <svg viewBox="0 0 200 300" width="100%" height="100%" preserveAspectRatio="xMidYMid slice" style={{ fontFamily: body }}>
      <Studio id={id} tone="#d9d6d0" floor={false} />
      <rect x="-50" y="-50" width="300" height="400" fill="#7a746b" filter={url('grain')} opacity=".25" />
      {/* back card (brand side) */}
      <g transform="translate(26 40) rotate(-9 74 44)" filter={url('drop')}>
        <rect width="148" height="88" rx="3" fill={c.primary} />
        <rect width="148" height="88" rx="3" fill={shade(c.primary, 0.4)} filter={url('grain')} opacity=".25" />
        <Logo logos={logos} kind={textOn(c.primary) === '#ffffff' ? 'white' : 'black'} x={39} y={22} w={70} h={44} b={b} />
      </g>
      {/* front card (details) */}
      <g transform="translate(30 150) rotate(5 74 44)" filter={url('drop')}>
        <rect width="148" height="88" rx="3" fill="#fbfaf8" />
        <rect width="148" height="88" rx="3" fill="#bdb6aa" filter={url('grain')} opacity=".18" />
        <rect width="5" height="88" fill={c.accent} />
        <text x="16" y="26" fontSize="10.5" fontWeight="700" fill={c.dark} style={{ fontFamily: heading }}>Your Name</text>
        <text x="16" y="37" fontSize="6" fill="#6b7280">Founder</text>
        <text x="16" y="62" fontSize="5.6" fill="#374151">hello@{site.slice(0, 18)}.com</text>
        <text x="16" y="71" fontSize="5.6" fill="#374151">+251 900 000 000</text>
        <Logo logos={logos} kind={logoOn('#fbfaf8', b)} x={100} y={56} w={38} h={22} b={b} />
      </g>
    </svg>
  );
}

export function Letterhead({ b, logos, heading, body }: P) {
  const { id, url } = useIds();
  return (
    <svg viewBox="0 0 200 300" width="100%" height="100%" preserveAspectRatio="xMidYMid slice" style={{ fontFamily: body }}>
      <Studio id={id} tone="#dfe3e8" floor={false} />
      {/* envelope behind */}
      <g transform="translate(70 196) rotate(8 60 34)" filter={url('drop')}>
        <rect width="120" height="68" rx="2" fill={b.colors.primary} />
        <path d="M0 0 L60 38 L120 0" fill="none" stroke={shade(b.colors.primary, 0.25)} strokeWidth="1.2" />
        <Logo logos={logos} kind={textOn(b.colors.primary) === '#ffffff' ? 'white' : 'black'} x={8} y={46} w={34} h={16} b={b} />
      </g>
      <g transform="translate(26 22) rotate(-3 72 102)" filter={url('drop')}>
        <rect width="144" height="204" fill="#fefefe" />
        <rect width="144" height="204" fill="#c8c2b8" filter={url('grain')} opacity=".12" />
        <Logo logos={logos} kind={logoOn('#fefefe', b)} x={12} y={12} w={52} h={22} b={b} />
        <rect x="12" y="42" width="120" height="1.4" fill={b.colors.primary} />
        <text x="12" y="62" fontSize="6.5" fill={b.colors.dark} style={{ fontFamily: heading }} fontWeight={700}>Dear customer,</text>
        {[72, 80, 88, 96, 104, 118, 126, 134, 142].map((y, i) => <rect key={y} x="12" y={y} width={i % 4 === 3 ? 70 : 120} height="2.4" rx="1.2" fill="#d9dce1" />)}
        <rect x="0" y="190" width="144" height="14" fill={b.colors.primary} />
      </g>
    </svg>
  );
}

export function Phone({ b, logos, heading, body }: P) {
  const { id, url } = useIds();
  const c = b.colors;
  return (
    <svg viewBox="0 0 200 300" width="100%" height="100%" preserveAspectRatio="xMidYMid slice" style={{ fontFamily: body }}>
      <Studio id={id} tone={tint(c.primary, 0.14)} />
      <defs>
        <linearGradient id={id('metal')} x1="0" x2="1">
          <stop offset="0" stopColor="#5b5f66" /><stop offset=".08" stopColor="#c9ccd1" /><stop offset=".5" stopColor="#8d9097" />
          <stop offset=".92" stopColor="#c9ccd1" /><stop offset="1" stopColor="#4b4f55" />
        </linearGradient>
        <linearGradient id={id('glare')} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity=".28" /><stop offset=".38" stopColor="#fff" stopOpacity=".06" /><stop offset=".39" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <clipPath id={id('screen')}><rect x="52" y="36" width="96" height="214" rx="14" /></clipPath>
      </defs>
      <ellipse cx="104" cy="268" rx="50" ry="6" fill="#000" opacity=".28" filter={url('soft')} />
      <g transform="rotate(-6 100 150)">
        <rect x="44" y="28" width="112" height="230" rx="22" fill={url('metal')} filter={url('drop')} />
        <rect x="47" y="31" width="106" height="224" rx="19.5" fill="#0b0b0c" />
        <rect x="156" y="78" width="2.4" height="30" rx="1" fill="#6b6f75" />
        <rect x="41.6" y="70" width="2.4" height="18" rx="1" fill="#6b6f75" />
        <rect x="41.6" y="94" width="2.4" height="18" rx="1" fill="#6b6f75" />
        <g clipPath={url('screen')}>
          <rect x="52" y="36" width="96" height="214" fill="#fff" />
          <rect x="52" y="36" width="96" height="92" fill={c.primary} />
          <Logo logos={logos} kind={textOn(c.primary) === '#ffffff' ? 'white' : 'black'} x={70} y={58} w={60} h={34} b={b} />
          <text x="100" y="146" textAnchor="middle" fontSize="8.5" fontWeight="700" fill={c.dark} style={{ fontFamily: heading }}>{short(b.tagline || 'Welcome', 22)}</text>
          {[156, 178, 200].map((y) => <rect key={y} x="62" y={y} width="76" height="16" rx="4" fill={tint(c.primary, 0.12)} />)}
          <rect x="62" y="224" width="76" height="16" rx="8" fill={c.accent} />
          <text x="100" y="235" textAnchor="middle" fontSize="6.5" fontWeight="700" fill={textOn(c.accent)}>Get started</text>
          <rect x="52" y="36" width="96" height="214" fill={url('glare')} />
        </g>
        <rect x="86" y="41" width="28" height="8" rx="4" fill="#0b0b0c" />
      </g>
    </svg>
  );
}

export function Social({ b, logos, heading, body }: P) {
  const { id, url } = useIds();
  const c = b.colors;
  return (
    <svg viewBox="0 0 200 300" width="100%" height="100%" preserveAspectRatio="xMidYMid slice" style={{ fontFamily: body }}>
      <Studio id={id} tone={tint(c.secondary, 0.16)} />
      <ellipse cx="100" cy="262" rx="70" ry="6" fill="#000" opacity=".2" filter={url('soft')} />
      <g filter={url('drop')}>
        <rect x="22" y="40" width="156" height="214" rx="10" fill="#fff" />
      </g>
      <circle cx="40" cy="58" r="10" fill={c.primary} />
      <Logo logos={logos} kind={textOn(c.primary) === '#ffffff' ? 'white' : 'black'} x={33} y={53} w={14} h={10} b={b} />
      <text x="56" y="56" fontSize="7" fontWeight="700" fill="#111">{b.name.slice(0, 22)}</text>
      <text x="56" y="65" fontSize="5.5" fill="#9ca3af">Sponsored</text>
      <rect x="22" y="76" width="156" height="128" fill={c.secondary} />
      <circle cx="150" cy="104" r="34" fill={c.accent} opacity=".85" />
      <circle cx="40" cy="190" r="46" fill={tint(c.secondary, 0.15)} opacity=".5" />
      {twoLines(b.tagline || 'New season', 14).map((line, i) => <text key={i} x="36" y={138 + i * 18} fontSize="15" fontWeight="800" fill={textOn(c.secondary)} style={{ fontFamily: heading }}>{line}</text>)}
      <text x="36" y="182" fontSize="7" fill={textOn(c.secondary)} opacity=".8">Discover more today</text>
      <g fill="none" stroke="#111" strokeWidth="1.4">
        <path d="M36 222 c-4-6-12-2-8 4 l8 7 8-7 c4-6-4-10-8-4z" />
        <path d="M58 218 h12 v9 h-6 l-4 4 v-4 h-2z" />
        <path d="M80 220 l12 4-12 4 2-4z" />
      </g>
      <text x="36" y="244" fontSize="6" fill="#374151" fontWeight="700">1,248 likes</text>
    </svg>
  );
}

export function Sign({ b, logos }: P) {
  const { id, url } = useIds();
  const c = b.colors;
  return (
    <svg viewBox="0 0 200 300" width="100%" height="100%" preserveAspectRatio="xMidYMid slice">
      <defs>
        <pattern id={id('brick')} width="20" height="10" patternUnits="userSpaceOnUse">
          <rect width="20" height="10" fill="#cfc6bb" />
          <path d="M0 9.5 H20 M10 0 V4.5 M0 4.5 H20 M0 5 V9.5 M20 5 V9.5" stroke="#b8ada0" strokeWidth="1" />
        </pattern>
        <linearGradient id={id('glass')} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#dbe7f0" /><stop offset=".45" stopColor="#9fb4c4" /><stop offset=".46" stopColor="#c8d7e3" /><stop offset="1" stopColor="#7d93a5" />
        </linearGradient>
        <linearGradient id={id('sky')} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#000" stopOpacity=".18" /><stop offset=".4" stopColor="#000" stopOpacity="0" /></linearGradient>
        <filter id={id('glow')} x="-20%" y="-40%" width="140%" height="180%"><feGaussianBlur stdDeviation="5" /></filter>
        <filter id={id('drop')} x="-30%" y="-30%" width="160%" height="170%"><feDropShadow dx="0" dy="4" stdDeviation="3" floodColor="#000" floodOpacity=".3" /></filter>
      </defs>
      <rect x="-50" y="-50" width="300" height="400" fill={url('brick')} />
      <rect x="-50" y="-50" width="300" height="400" fill={url('sky')} />
      {/* lightbox sign */}
      <rect x="18" y="38" width="164" height="54" rx="4" fill={c.dark} opacity=".5" filter={url('glow')} />
      <rect x="18" y="36" width="164" height="54" rx="4" fill={c.dark} filter={url('drop')} />
      <rect x="22" y="40" width="156" height="46" rx="2" fill={tint(c.dark, 0.92)} />
      <Logo logos={logos} kind="white" x={36} y={46} w={128} h={34} b={b} color="#fff" />
      {/* awning */}
      <g filter={url('drop')}>
        <path d="M10 104 H190 L182 128 H18 Z" fill={c.primary} />
        {[1, 3, 5, 7].map((i) => <path key={i} d={`M${10 + i * 20} 104 h20 l-1 24 h-18 z`} fill="#fff" opacity=".22" />)}
        <path d="M18 128 q8 8 16 0 q8 8 16 0 q8 8 16 0 q8 8 16 0 q8 8 16 0 q8 8 16 0 q8 8 16 0 q8 8 16 0 q8 8 16 0 q8 8 16 0" fill={shade(c.primary, 0.12)} />
      </g>
      {/* window and door */}
      <rect x="18" y="140" width="104" height="96" fill={url('glass')} stroke="#3f3f46" strokeWidth="3" />
      <path d="M40 140 L18 170 M90 140 L40 236" stroke="#fff" strokeOpacity=".35" strokeWidth="6" />
      <text x="70" y="196" textAnchor="middle" fontSize="9" fontWeight="700" fill={c.dark} opacity=".75">OPEN</text>
      <rect x="132" y="140" width="50" height="96" fill={shade(c.primary, 0.35)} stroke="#3f3f46" strokeWidth="3" />
      <rect x="138" y="148" width="38" height="44" fill={url('glass')} />
      <circle cx="172" cy="200" r="2" fill="#e5e7eb" />
      {/* pavement */}
      <rect x="-50" y="236" width="300" height="120" fill="#8e8a84" />
      <rect x="-50" y="236" width="300" height="5" fill="#6b6762" />
      <ellipse cx="100" cy="243" rx="100" ry="6" fill="#000" opacity=".15" />
    </svg>
  );
}

export const MOCKUPS = [
  { id: 'tshirt', name: 'T-shirt', C: TShirt },
  { id: 'tote', name: 'Tote bag', C: Tote },
  { id: 'mug', name: 'Mug', C: Mug },
  { id: 'card', name: 'Business card', C: BusinessCard },
  { id: 'letter', name: 'Letterhead', C: Letterhead },
  { id: 'phone', name: 'App screen', C: Phone },
  { id: 'social', name: 'Social post', C: Social },
  { id: 'sign', name: 'Shop sign', C: Sign },
] as const;
