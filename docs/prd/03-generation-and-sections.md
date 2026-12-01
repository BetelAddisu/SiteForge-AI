# PRD 03 — Generation that reflects your inputs, and mixing sections from different kits

Status: building (Betel: "go through all the phases", Gemini use + kit import approved, 1 Dec 2026). Covers ROADMAP Phases 3 and 4.

## Problems (Verified in code)
1. **Inputs are dropped.** `POST /api/projects` ignores services, main service, contact details and social links; the form never sends colour palette or fonts. The pipeline's brand step changes a temporary copy only; `brandTokens` is never saved. `apply-content` reads `about.paragraphs` but the pipeline writes `about.description`.
2. **Kit colours/fonts never reach the page.** Kits keep them in the "Global Kit Styles" `page_settings`; only the template preview loads them. Generation, render, editor and publish don't → "iffy" rendering.
3. **Whole pages stacked.** Import stores each page as one section; generation wraps four whole pages from possibly different kits into one page, wrapping containers inside a new `section` (invalid nesting). The hero/about text slots can't be found.
4. **Reliability.** Failed runs reported as success (HTTP 200), resume re-runs everything in another order, a timed-out run leaves the project stuck in GENERATING.

## Design
### Library (import, admin-only, batched per kit)
- For each kit ZIP in R2: kit global `page_settings` → `TemplateKit.globalStyles`; each page → `Template` (category from name/metadata); each top-level container/section of a page → one `TemplateSection` with a **role** (header, hero, about, services, features, stats, team, testimonials, pricing, faq, cta, contact, gallery, blog, footer, other), order, and a text summary.
- Role classifier: widget types + headings/keywords + position (first → hero, last → footer).
- DB holds metadata + section JSON (~1.2 MB/kit raw, compressed by Postgres; well inside the free tier). Lists return metadata only (no 3 MB responses).

### Generation v2
1. **Collect inputs**: everything the form has (name, industry, description, main + other services, contact, social, style, palette, fonts) is stored on the project (`businessInfo`, `brandColors`).
2. **Pick the kit and page**: the chosen kit/template, else the best match by industry/style/keywords. Base = the kit's Home page (keeps the designer's layout), with header/footer from the same kit if present.
3. **Fill content**: collect text slots (headings, text, buttons, icon/image boxes, counters, list items) with their section role; **one Gemini call per page** returns replacement text for every slot (similar length, real contact details, real services). Without AI or on failure: deterministic fill (name, description, services, contact replaced by pattern) so a run never fails because of AI.
4. **No fake reviews**: testimonial slots get clearly marked placeholders ("Add a real customer quote"), never invented names/quotes.
5. **Brand**: project `kitSettings` = the kit's global settings with the user's palette mapped onto the kit's system colours (primary/secondary/accent/text) and chosen fonts onto system typography. Because every widget references these globals, the whole page re-colours consistently.
6. **Save**: `elementorData`, `kitSettings`, `generatedContent` (slot → text), status; progress steps; failures → FAILED with message and correct HTTP status; stale GENERATING (>10 min) can be restarted; `maxDuration` set.
- Render, editor and publish all pass `kitSettings` to the renderer.

### Mixing sections (Phase 4)
- **Section library** panel in the editor: browse by role and kit, with a small live preview; "Insert above/below".
- **Bake on insert**: a section from another kit has its `__globals__` references replaced by that kit's actual colours/fonts, so it keeps its own look; fresh ids; then optional "Match my brand" which maps it onto the project palette.
- "Assemble a page": pick a role sequence (e.g. header, hero, services, testimonials, contact, footer) and a kit per role; AI suggestion of the best section per role from a sentence.

### Rendering accuracy
- Kits ship screenshots; render each page and compare (pixel/visual QA) to find the worst differences; fix the most common causes first (overlap/absolute positioning, global styles, missing widgets).

## Done when
- Unit tests: import splitting/classification, slot collection, deterministic fill, kit-settings mapping, globals baking.
- Real run on the preview with Gemini: every form input visibly appears in the result (checked by a script), brand colours applied, no failure reported as success.
- A page assembled from 3 kits renders each section with its own correct look, edits and saves.
- Before/after screenshots vs kit screenshots.
