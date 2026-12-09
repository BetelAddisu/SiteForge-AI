/**
 * Profile text pasted by hand (LinkedIn "About", TikTok or Facebook bio, a services list): the
 * official APIs for those are not open to us (PRD 06 §2), so the user copies the text and we pick
 * out the parts the business details need. Pure, unit-tested; nothing is guessed beyond the text.
 */
import type { ImportedProfile, SocialLinkPlatform } from '../types';

const EMAIL = /[^\s@<>(),;:]+@[^\s@<>(),;:]+\.[a-z]{2,}/i;
const PHONE = /\+?\d[\d\s().-]{6,}\d/g;
const URL_RE = /\b(?:https?:\/\/|www\.)[^\s<>"')]+/gi;
const BULLET = /^\s*(?:[-•*·▪●✓✔→>]|\d{1,2}[.)])\s+(.+)$/;

const SOCIAL_HOSTS: [SocialLinkPlatform, RegExp][] = [
  ['instagram', /(^|\.)instagram\.com$/],
  ['tiktok', /(^|\.)tiktok\.com$/],
  ['linkedin', /(^|\.)linkedin\.com$/],
  ['facebook', /(^|\.)(facebook|fb)\.com$/],
];

function asUrl(raw: string): URL | null {
  try {
    const u = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
    return u.hostname.includes('.') ? u : null;
  } catch {
    return null;
  }
}

/** Which social platform a link belongs to (null for any other website). */
export function socialPlatformOf(url: string): SocialLinkPlatform | null {
  const u = asUrl(url);
  if (!u) return null;
  const host = u.hostname.toLowerCase();
  return SOCIAL_HOSTS.find(([, re]) => re.test(host))?.[0] ?? null;
}

export function profileFromPastedText(input: { text?: string; profileUrl?: string; platform?: SocialLinkPlatform }): ImportedProfile {
  const text = (input.text ?? '').replace(/\r\n?/g, '\n').slice(0, 5000);
  const out: ImportedProfile = {};
  const links: ImportedProfile['links'] = {};

  // The profile link from the form belongs to the chosen platform (also short links like lnkd.in).
  const profile = input.profileUrl ? asUrl(input.profileUrl.trim()) : null;
  if (profile) {
    const platform = socialPlatformOf(profile.toString()) ?? input.platform;
    if (platform) links[platform] = profile.toString().replace(/\/$/, '');
  }
  for (const raw of (text.match(URL_RE) ?? []).map((u) => u.replace(/[.,;:!?]+$/, ''))) {
    const u = asUrl(raw);
    if (!u) continue;
    const platform = socialPlatformOf(raw);
    const clean = u.toString().replace(/\/$/, '');
    if (platform) links[platform] ??= clean;
    else out.website ??= clean;
  }

  const email = EMAIL.exec(text)?.[0];
  if (email) out.email = email;
  const phone = (text.match(PHONE) ?? []).find((m) => m.replace(/\D/g, '').length >= 7 && m.replace(/\D/g, '').length <= 15);
  if (phone) out.phone = phone.trim();

  // Bullet lines (short) are services; the rest of the text is the bio.
  const services: string[] = [];
  const bio: string[] = [];
  for (const line of text.split('\n')) {
    const bullet = BULLET.exec(line);
    const body = bullet ? bullet[1] : line;
    // Lines with a link, email or phone are contact lines: picked out above, not part of the bio.
    if (new RegExp(URL_RE.source, 'i').test(body) || EMAIL.test(body) || new RegExp(PHONE.source).test(body)) continue;
    const clean = body.replace(/\s+/g, ' ').trim();
    if (!clean || /^(services|what we (do|offer)|contact|email|phone|tel|website)\s*:?$/i.test(clean)) continue;
    if (bullet && clean.length <= 60) services.push(clean.replace(/[.;,]$/, ''));
    else bio.push(clean);
  }
  if (services.length) out.services = [...new Set(services)].slice(0, 8);
  const about = bio.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  if (about) out.bio = about.length > 600 ? `${about.slice(0, 597).replace(/\s+\S*$/, '')}…` : about;
  if (Object.keys(links).length) out.links = links;
  return out;
}
