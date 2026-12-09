/**
 * One AI call per page: rewrite every text slot for the user's business.
 * The model sees the business profile and a compact list of slots (role,
 * kind, original text, length budget) and returns replacement text per slot.
 * Whatever the model returns, real contact details are enforced afterwards
 * and testimonials stay placeholders (never invented reviews).
 */
import { z } from 'zod';
import { generateJson, type ProviderId } from '../ai/router';
import type { Slot } from './slots';
import { PLACEHOLDER, allServices, enforceFacts, fullAddress, type BusinessProfile } from './fill';

const ResultSchema = z.object({
  items: z.array(z.object({ key: z.string(), text: z.string() })),
});

export function buildPrompt(slots: Slot[], p: BusinessProfile, instruction = ''): string {
  const facts = [
    `Business name: ${p.businessName}`,
    p.industry && `Industry: ${p.industry}`,
    p.description && `Description (from the owner): ${p.description}`,
    allServices(p).length && `Services (main first): ${allServices(p).join('; ')}`,
    p.contact?.email && `Email: ${p.contact.email}`,
    p.contact?.phone && `Phone: ${p.contact.phone}`,
    fullAddress(p.contact) && `Address: ${fullAddress(p.contact)}`,
    p.stylePreset && `Style: ${p.stylePreset}`,
    p.tone && `Tone: ${p.tone}`,
    p.language && `Write in: ${p.language}${/amharic|tigrinya/i.test(p.language) ? ' (Ethiopic script, ፊደል; keep the business name, email, phone and web addresses as they are)' : ''}`,
  ].filter(Boolean).join('\n');

  const rows = slots
    .filter((s) => s.kind !== 'testimonial' && s.kind !== 'name' && !(s.role === 'testimonials' && s.kind === 'label'))
    .map((s) => {
      const budget = Math.max(12, Math.round(s.plain.length * 1.25));
      return `${s.key} | ${s.role} | ${s.kind} | max ${budget} chars | was: ${s.plain.slice(0, 160)}`;
    });

  return `You are writing the text for a small-business website built from a designer template.
Replace the template's placeholder text with text for THIS business. Keep each text about the same length as the original (never longer than "max"), keep the purpose of each slot (a button stays a short call to action, a number label stays short), and keep the same language for every slot.

Business facts (use these exactly; do not invent other facts):
${facts}

Rules:
- Use only the facts above. Do not invent awards, years in business, prices, statistics, people's names, client names or addresses.
- If a slot needs a fact that is not given (e.g. a statistic), write something general and true instead of a number.
- Rewrite EVERY slot for this business. Never keep the template's own wording, product names, brand names or industry (e.g. coffee names in a florist site); replace them with this business's services or neutral text.
- Service-related slots should use the real services above, in order.
- Contact slots must use the real email/phone/address above, or a general call to action if none is given.
- Return every key you were given, with plain text only (no HTML, no markdown).

${instruction ? `Extra instruction from the website editor (follow it, within the rules above): ${instruction}\n\n` : ''}Slots (key | section | kind | length | original):
${rows.join('\n')}`;
}

export interface AiFillResult {
  replacements: Record<string, string>;
  used: boolean;
  error?: string;
  slotsSent: number;
  /** Which AI providers answered. */
  providers?: string[];
}

const CHUNK = 100; // fewer requests: the Gemini free tier allows only ~20 per day
const PARALLEL = 4;

export async function aiFill(slots: Slot[], p: BusinessProfile, opts: { only?: ProviderId[]; env?: Record<string, string | undefined>; instruction?: string; budgetMs?: number } = {}): Promise<AiFillResult> {
  // Decorative words and bare numbers ("1989", "$13") keep what deterministicFill gave them;
  // testimonials and names are never invented.
  const sendable = slots.filter((s) => !s.decorative && /\p{L}/u.test(s.plain) && s.kind !== 'testimonial' && s.kind !== 'name' && !(s.role === 'testimonials' && s.kind === 'label'));
  if (!sendable.length) return { replacements: {}, used: false, slotsSent: 0 };

  // Big pages in several smaller calls: models drop items from very long lists.
  const chunks: Slot[][] = [];
  for (let i = 0; i < sendable.length; i += CHUNK) chunks.push(sendable.slice(i, i + CHUNK));
  const results: { items: { key: string; text: string }[] }[] = [];
  const errors: string[] = [];
  const providers = new Set<string>();
  // Time budget: chunks not started in time keep the text from the user's details.
  const deadline = Date.now() + (opts.budgetMs ?? 150_000);
  for (let i = 0; i < chunks.length; i += PARALLEL) {
    if (Date.now() > deadline) { errors.push('AI time budget reached'); continue; }
    // The router tries Gemini → Groq → Cloudflare → OpenRouter until one answers.
    const batch = await Promise.all(chunks.slice(i, i + PARALLEL).map((c) => generateJson(ResultSchema, buildPrompt(c, p, opts.instruction), { only: opts.only, env: opts.env }).catch((e) => ({ success: false as const, error: String(e), data: undefined, provider: undefined, tried: [] }))));
    for (const r of batch) {
      if (r.success && r.data) { results.push(r.data); if (r.provider) providers.add(r.provider); }
      else errors.push(r.error ?? 'AI returned nothing');
    }
  }
  if (!results.length) {
    const noKey = errors.every((e) => /No AI key/i.test(e));
    const quota = errors.some((e) => /daily limit|429|quota|RESOURCE_EXHAUSTED/i.test(e));
    return { replacements: {}, used: false, error: noKey ? 'No AI key configured' : quota ? 'AI daily limit reached on all free providers. Text was filled from your details instead.' : errors[0] ?? 'AI returned nothing', slotsSent: sendable.length };
  }

  const known = new Map(slots.map((s) => [s.key, s]));
  const replacements: Record<string, string> = {};
  for (const data of results) {
    for (const item of data.items) {
      const slot = known.get(item.key);
      if (!slot || slot.decorative || slot.kind === 'testimonial' || slot.kind === 'name') continue;
      let text = item.text.replace(/<[^>]*>/g, '').replace(/\*\*/g, '').trim();
      if (!text || /lorem ipsum/i.test(text)) continue;
      const max = Math.max(16, Math.round(slot.plain.length * 1.6));
      if (text.length > max) text = text.slice(0, max).replace(/\s+\S*$/, '') + '…';
      replacements[item.key] = enforceFacts(text, p);
    }
  }
  for (const s of slots) {
    if (s.kind === 'testimonial') replacements[s.key] = PLACEHOLDER.quote;
    else if (s.role === 'testimonials' && s.kind === 'name') replacements[s.key] = PLACEHOLDER.name;
    else if (s.kind === 'name') replacements[s.key] = PLACEHOLDER.member;
    else if (s.role === 'testimonials' && s.kind === 'label') replacements[s.key] = PLACEHOLDER.role;
  }
  return { replacements, used: true, slotsSent: sendable.length, providers: [...providers], ...(errors.length ? { error: `${errors.length} of ${chunks.length} AI batches failed` } : {}) };
}
