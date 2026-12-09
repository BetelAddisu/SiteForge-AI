/**
 * Mock-ups drawn as SVG (our own drawings): the logo and brand colours are
 * placed automatically. Each takes the logo versions it needs.
 */
import { shade, textOn, tint, type BrandGuide } from '@/lib/brand/guide';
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

/** Logo image fitted in a box (keeps proportions); a text fallback when there's no logo yet. */
function Logo({ logos, kind, x, y, w, h, b, color }: { logos: LogoSet | null; kind: keyof Pick<LogoSet, 'clean' | 'white' | 'black' | 'brand'>; x: number; y: number; w: number; h: number; b: BrandGuide; color?: string }) {
  if (logos) return <image href={logos[kind]} x={x} y={y} width={w} height={h} preserveAspectRatio="xMidYMid meet" />;
  return <text x={x + w / 2} y={y + h / 2} textAnchor="middle" dominantBaseline="middle" fontSize={Math.min(h * 0.7, w / Math.max(4, b.name.length) * 1.6)} fontWeight={800} fill={color ?? (kind === 'white' ? '#fff' : b.colors.primary)}>{b.name}</text>;
}

export function TShirt({ b, logos }: P) {
  const fill = b.colors.primary;
  return (
    <svg viewBox="0 0 300 300" width="100%" height="100%">
      <defs><linearGradient id="ts-sh" x1="0" x2="1"><stop offset="0" stopColor="#000" stopOpacity=".12" /><stop offset=".5" stopColor="#000" stopOpacity="0" /><stop offset="1" stopColor="#000" stopOpacity=".12" /></linearGradient></defs>
      <path d="M105 30 Q150 55 195 30 L265 62 L245 120 L215 108 L215 275 Q150 285 85 275 L85 108 L55 120 L35 62 Z" fill={fill} />
      <path d="M105 30 Q150 55 195 30 L265 62 L245 120 L215 108 L215 275 Q150 285 85 275 L85 108 L55 120 L35 62 Z" fill="url(#ts-sh)" />
      <path d="M118 33 Q150 62 182 33" fill="none" stroke={shade(fill, 0.25)} strokeWidth="5" />
      <Logo logos={logos} kind={textOn(fill) === '#ffffff' ? 'white' : 'black'} x={112} y={95} w={76} h={60} b={b} />
    </svg>
  );
}

export function Tote({ b, logos }: P) {
  const fill = tint(b.colors.secondary, 0.18);
  return (
    <svg viewBox="0 0 300 300" width="100%" height="100%">
      <path d="M110 95 Q110 35 150 35 Q190 35 190 95" fill="none" stroke={shade(fill, 0.3)} strokeWidth="9" />
      <rect x="62" y="90" width="176" height="190" rx="6" fill={fill} />
      <rect x="62" y="90" width="176" height="14" fill={shade(fill, 0.08)} />
      <Logo logos={logos} kind={textOn(fill) === '#ffffff' ? 'white' : 'brand'} x={95} y={150} w={110} h={80} b={b} />
    </svg>
  );
}

export function Mug({ b, logos }: P) {
  return (
    <svg viewBox="0 0 300 300" width="100%" height="100%">
      <path d="M220 115 Q268 118 262 170 Q256 215 214 212" fill="none" stroke="#e5e7eb" strokeWidth="16" />
      <path d="M70 80 H225 V235 Q225 262 197 262 H98 Q70 262 70 235 Z" fill="#ffffff" stroke="#e5e7eb" strokeWidth="2" />
      <ellipse cx="147.5" cy="80" rx="77.5" ry="12" fill="#f3f4f6" stroke="#e5e7eb" />
      <rect x="70" y="205" width="155" height="22" fill={b.colors.primary} />
      <Logo logos={logos} kind="clean" x={100} y={115} w={95} h={70} b={b} />
    </svg>
  );
}

export function BusinessCard({ b, logos, heading, body }: P) {
  const c = b.colors;
  return (
    <svg viewBox="0 0 420 300" width="100%" height="100%" style={{ fontFamily: body }}>
      <g transform="translate(20 40) rotate(-6 120 75)">
        <rect width="250" height="150" rx="8" fill={c.primary} />
        <Logo logos={logos} kind={textOn(c.primary) === '#ffffff' ? 'white' : 'black'} x={65} y={40} w={120} h={70} b={b} />
      </g>
      <g transform="translate(150 120) rotate(4 125 75)">
        <rect width="250" height="150" rx="8" fill="#ffffff" stroke="#e5e7eb" />
        <rect width="8" height="150" fill={c.accent} />
        <text x="26" y="44" fontSize="17" fontWeight="700" fill={c.dark} style={{ fontFamily: heading }}>Your Name</text>
        <text x="26" y="64" fontSize="10" fill="#6b7280">Founder</text>
        <text x="26" y="104" fontSize="9.5" fill="#374151">hello@{b.name.toLowerCase().replace(/[^a-z0-9]/g, '') || 'brand'}.com</text>
        <text x="26" y="120" fontSize="9.5" fill="#374151">+251 900 000 000</text>
        <Logo logos={logos} kind="clean" x={172} y={98} w={60} h={36} b={b} />
      </g>
    </svg>
  );
}

export function Letterhead({ b, logos, heading, body }: P) {
  return (
    <svg viewBox="0 0 300 300" width="100%" height="100%" style={{ fontFamily: body }}>
      <rect x="62" y="12" width="176" height="276" fill="#fff" stroke="#e5e7eb" />
      <Logo logos={logos} kind="clean" x={76} y={26} w={60} h={26} b={b} />
      <rect x="62" y="62" width="176" height="2" fill={b.colors.primary} />
      <text x="76" y="88" fontSize="8" fill={b.colors.dark} style={{ fontFamily: heading }} fontWeight={700}>Dear customer,</text>
      {[100, 110, 120, 130, 140, 156, 166, 176, 186].map((y, i) => <rect key={y} x="76" y={y} width={i % 4 === 3 ? 90 : 148} height="3" rx="1.5" fill="#e5e7eb" />)}
      <rect x="62" y="268" width="176" height="20" fill={b.colors.primary} />
    </svg>
  );
}

export function Phone({ b, logos, heading, body }: P) {
  const c = b.colors;
  return (
    <svg viewBox="0 0 300 300" width="100%" height="100%" style={{ fontFamily: body }}>
      <rect x="92" y="10" width="116" height="280" rx="20" fill="#111" />
      <rect x="98" y="16" width="104" height="268" rx="15" fill="#fff" />
      <rect x="98" y="16" width="104" height="96" rx="15" fill={c.primary} />
      <rect x="98" y="96" width="104" height="16" fill={c.primary} />
      <Logo logos={logos} kind={textOn(c.primary) === '#ffffff' ? 'white' : 'black'} x={118} y={34} w={64} h={36} b={b} />
      <text x="150" y="132" textAnchor="middle" fontSize="10" fontWeight="700" fill={c.dark} style={{ fontFamily: heading }}>{short(b.tagline || 'Welcome', 20)}</text>
      {[146, 172, 198].map((y) => <rect key={y} x="108" y={y} width="84" height="20" rx="5" fill={tint(c.primary, 0.12)} />)}
      <rect x="108" y="236" width="84" height="22" rx="11" fill={c.accent} />
      <text x="150" y="251" textAnchor="middle" fontSize="8" fontWeight="700" fill={textOn(c.accent)}>Get started</text>
    </svg>
  );
}

export function Social({ b, logos, heading, body }: P) {
  const c = b.colors;
  return (
    <svg viewBox="0 0 300 300" width="100%" height="100%" style={{ fontFamily: body }}>
      <rect x="40" y="20" width="220" height="260" rx="14" fill="#fff" stroke="#e5e7eb" />
      <circle cx="68" cy="46" r="14" fill={c.primary} />
      <Logo logos={logos} kind={textOn(c.primary) === '#ffffff' ? 'white' : 'black'} x={58} y={38} w={20} h={16} b={b} />
      <text x="90" y="44" fontSize="9" fontWeight="700" fill="#111">{b.name.slice(0, 24)}</text>
      <text x="90" y="55" fontSize="7" fill="#9ca3af">Sponsored</text>
      <rect x="40" y="72" width="220" height="160" fill={c.secondary} />
      <circle cx="225" cy="100" r="40" fill={c.accent} opacity=".85" />
      {twoLines(b.tagline || 'New season', 16).map((line, i) => <text key={i} x="58" y={150 + i * 22} fontSize="19" fontWeight="800" fill={textOn(c.secondary)} style={{ fontFamily: heading }}>{line}</text>)}
      <text x="58" y="198" fontSize="9" fill={textOn(c.secondary)} opacity=".8">Discover more today</text>
      {[60, 92, 124].map((x) => <circle key={x} cx={x} cy="254" r="7" fill="#e5e7eb" />)}
    </svg>
  );
}

export function Sign({ b, logos }: P) {
  const c = b.colors;
  return (
    <svg viewBox="0 0 300 300" width="100%" height="100%">
      <rect x="20" y="40" width="260" height="200" fill="#e7e5e4" />
      <rect x="20" y="40" width="260" height="70" fill={c.dark} />
      <Logo logos={logos} kind="white" x={70} y={52} w={160} h={46} b={b} color="#fff" />
      <rect x="40" y="130" width="100" height="110" fill="#9ca3af" opacity=".5" />
      <rect x="160" y="130" width="100" height="70" fill="#bfdbfe" opacity=".6" />
      <rect x="20" y="236" width="260" height="6" fill={c.primary} />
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
