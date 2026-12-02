# SiteForge AI — Roadmap

Approved by Betel on 1 Dec 2026 (phases + feature ideas). Each phase: short PRD in `docs/prd/` → build on a branch → unit + browser tests with screenshots → fresh review → Betel checks the Vercel preview → merge on Betel's word.

| Phase | Goal | Done when |
|---|---|---|
| 0. Understand | Read code, DB, hosting; reproduce the editor bug | ✅ 1 Dec 2026 — see PROGRESS.md |
| 1. Foundation & security ✅ 1 Dec 2026 (not merged) | Decide on the unmerged renderer branch; login required everywhere (middleware); admin role + admin-only debug/admin/import routes; WordPress URL validation; required ENCRYPTION_KEY; remove stale SQL file; CI runs build + lint; repeatable Playwright check script + test account | Every API route refuses anonymous calls (tested); CI green |
| 2. Working editor ✅ 1 Dec 2026 (not merged) | Real renderer as the canvas (iframe, click-to-select); correct field names for all common widgets; fresh selection state; reliable undo/redo; unique ids on duplicate; rich-text editing; real preview; unsaved-changes warning; phone/tablet/desktop toggle (version history moved to Later) | Browser test: open → click → edit → save → reload shows the edit, on every local kit page without errors |
| 3. Correct generation ✅ (not merged) | Brand + kit colours/fonts kept end to end; about text; resume; real failure status; stuck-job recovery; template library imported into the DB | Real generation run produces a branded site in preview and editor |
| 4. Mix sections from different kits ✅ (not merged) | Import per section with roles (header, hero, features, testimonials, CTA, footer…); section library browser; "Add section" in the editor; bake each section's own kit colours/fonts in on insert, then apply the brand; "assemble a page from a sentence" with AI | A page built from 3 kits renders with each section's correct look, edits and saves |
| 5. Publishing — built, live WordPress test pending | Fix WordPress publish; send kit settings along; HTML/ZIP export (no WordPress needed) | Published page matches the preview |
| 6. Copy a website from its URL ✅ (not merged) | Paste a URL → fetch the page → split it into sections → convert to editable Elementor-style JSON (layout, spacing, colours, fonts) → open in the editor; mix with kit sections | A real public site comes in as editable sections that look close to the original |
| 7. AI router ✅ (not merged) | All free AI providers Betel added (Gemini, Groq, OpenRouter, Cloudflare Workers AI) behind one router with automatic fallback when one hits its daily limit; admin "AI check" | A generation keeps working after Gemini's daily limit |
| 8. Motion ✅ (not merged) | Elementor entrance animations, hover effects, sticky header, counters, sliders/carousels play in preview, editor (toggle) and HTML export | Kit pages with animations move like on Elementor |
| 9. Working features (dynamic a–d) — built, live WordPress test pending | Forms that really work on the published site: contact (stores + emails), booking/appointment requests, newsletter sign-up; submissions kept in WordPress's database by the Connector plugin and emailed to the owner; list of submissions in SiteForge | A test message sent on the WordPress page arrives by email and shows in the list |
| 10. Multi-page sites — built, live WordPress test pending | Several pages per project (Home, About, Services, Contact, Booking…); shared header/footer; menu built from the pages; publish all pages | A 4-page site generates, edits, and publishes with a working menu |
| 11. Library at scale | Section data out of the database into R2 (fits ~700+ kits in the free tiers); clean up old-format rows; import health report | 500 more kits import without hitting free limits |
| 12. Drag and drop ✅ (not merged) | Drag sections/widgets on the canvas and in the layers list; drag from the section library onto the page | Reorder by drag in a browser test |
| 13. Generation v3 + AI assistant ✅ (not merged) | Visible plan before generating (which kit/sections and why); one kit or combined kits with harmonised style; AI suggestions ("this page has no call to action", "try this hero"), AI section edits | Plan shown, choice respected, suggestions applied |
| Later | Version history with restore; drag-and-drop; AI section edits ("make friendlier", "translate to Amharic"); one-click restyle from a logo; more widgets | — |

Phases 7–13 planned 1 Dec 2026 after Betel's feedback ("dynamic = database, multiple pages, working features: email, booking, contact — from A to D"). Betel let Claude choose the order; this table is that order (quick wins and the AI fallback first, then the features). Details: `docs/prd/04-dynamic-sites.md`.

Notes on Phase 6: needs the server to fetch outside websites (fine on Vercel; uses `safeFetch`). Decided 1 Dec 2026: copy layout + style only; text and images are replaced with AI or the user's own content.
