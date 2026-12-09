/**
 * The "Plan my website" draft: what the user chose and the plan they got, kept on the project
 * until the website is generated, so leaving the tab (e.g. to check the Social tab) or reloading
 * doesn't lose it. Pure: shape, validation and size cap. Saved by PUT /api/projects/:id/plan.
 */
import { z } from 'zod';

const str = (max: number) => z.string().max(max);

export const PlanDraftSchema = z.object({
  mode: z.enum(['single', 'mix', 'url']),
  /** '' = AI recommendation. */
  kitChoice: str(64).default(''),
  url: str(500).default(''),
  usePhotos: z.boolean().default(true),
  /** The plan as shown (null = choices made, no plan yet). */
  plan: z.object({
    mode: z.enum(['single', 'mix', 'url']),
    kitId: str(64),
    kitName: str(300),
    reason: str(2000),
    sections: z.array(z.object({ id: str(64), role: str(30), title: str(300), kitName: str(300), matchedTo: str(300).optional() })).max(20),
    pages: z.array(str(60)).max(20),
    aiUsed: z.boolean(),
    kitChosen: z.boolean().optional(),
    siteStyle: z.object({ colors: z.record(str(40).optional()), fonts: z.record(str(120).optional()) }).optional(),
    sourceUrl: str(500).optional(),
  }).nullable(),
  /** Pages ticked (may include pages the user added). */
  pages: z.array(str(60)).max(30).default([]),
  savedAt: z.string().max(40).optional(),
});
export type PlanDraft = z.infer<typeof PlanDraftSchema>;

/** A stored draft, or null when there is none or it no longer fits the shape (old data). */
export function readPlanDraft(value: unknown): PlanDraft | null {
  if (!value || typeof value !== 'object') return null;
  const r = PlanDraftSchema.safeParse(value);
  return r.success ? r.data : null;
}
