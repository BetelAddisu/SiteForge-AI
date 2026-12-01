/**
 * One AI call per page: rewrite every text slot for the user's business.
 * The model sees the business profile and a compact list of slots (role,
 * kind, original text, length budget) and returns replacement text per slot.
 * Whatever the model returns, real contact details are enforced afterwards
 * and testimonials stay placeholders (never invented reviews).
 */
import { z } from 'zod';
import { AIContentEngine, type AIProviderType } from '../elementor/schemas';
import type { Slot } from './slots';
import { PLACEHOLDER, allServices, enforceFacts, fullAddress, type BusinessProfile } from './fill';

const ResultSchema = z.object({
  items: z.array(z.object({ key: z.string(), text: z.string() })),
});

export function buildPrompt(slots: Slot[], p: BusinessProfile): string {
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
    p.language && `Write in: ${p.language}`,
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

Slots (key | section | kind | length | original):
${rows.join('\n')}`;
}

export interface AiFillResult {
  replacements: Record<string, string>;
  used: boolean;
  error?: string;
  slotsSent: number;
}

const CHUNK = 100; // fewer requests: the Gemini free tier allows only ~20 per day
const PARALLEL = 4;

export async function aiFill(slots: Slot[], p: BusinessProfile, opts: { apiKey?: string; provider?: AIProviderType; model?: string } = {}): Promise<AiFillResult> {
  const apiKey = opts.apiKey ?? process.env.GEMINI_API_KEY;
  const sendable = slots.filter((s) => s.kind !== 'testimonial' && s.kind !== 'name' && !(s.role === 'testimonials' && s.kind === 'label'));
  if (!apiKey || !sendable.length) return { replacements: {}, used: false, error: apiKey ? undefined : 'No AI key configured', slotsSent: 0 };

  const engine = new AIContentEngine({ apiKey, provider: opts.provider ?? ((process.env.AI_PROVIDER as AIProviderType) || 'gemini'), model: opts.model });
  // Big pages in several smaller calls: models drop items from very long lists.
  const chunks: Slot[][] = [];
  for (let i = 0; i < sendable.length; i += CHUNK) chunks.push(sendable.slice(i, i + CHUNK));
  const results: { items: { key: string; text: string }[] }[] = [];
  const errors: string[] = [];
  for (let i = 0; i < chunks.length; i += PARALLEL) {
    const batch = await Promise.all(chunks.slice(i, i + PARALLEL).map((c) => engine.generate(ResultSchema, buildPrompt(c, p), { maxRetries: 1 }).catch((e) => ({ success: false as const, error: String(e), data: undefined }))));
    for (const r of batch) {
      if (r.success && r.data) results.push(r.data);
      else errors.push(r.error ?? 'AI returned nothing');
    }
  }
  // Daily quota reached on Gemini → try Groq (free) when a key is configured.
  if (!results.length && process.env.GROQ_API_KEY && !opts.provider && errors.some((e) => /429|quota|RESOURCE_EXHAUSTED/i.test(e))) {
    return aiFill(slots, p, { apiKey: process.env.GROQ_API_KEY, provider: 'groq' });
  }
  if (!results.length) {
    const quota = errors.some((e) => /429|quota|RESOURCE_EXHAUSTED/i.test(e));
    return { replacements: {}, used: false, error: quota ? 'AI daily limit reached (free tier). Text was filled from your details instead.' : errors[0] ?? 'AI returned nothing', slotsSent: sendable.length };
  }

  const known = new Map(slots.map((s) => [s.key, s]));
  const replacements: Record<string, string> = {};
  for (const data of results) {
    for (const item of data.items) {
      const slot = known.get(item.key);
      if (!slot || slot.kind === 'testimonial' || slot.kind === 'name') continue;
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
  return { replacements, used: true, slotsSent: sendable.length, ...(errors.length ? { error: `${errors.length} of ${chunks.length} AI batches failed` } : {}) };
}
