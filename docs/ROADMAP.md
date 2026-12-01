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
| Later | Version history with restore; drag-and-drop; AI section edits ("make friendlier", "translate to Amharic"); one-click restyle from a logo; more widgets | — |

Notes on Phase 6: needs the server to fetch outside websites (fine on Vercel; uses `safeFetch`). Decided 1 Dec 2026: copy layout + style only; text and images are replaced with AI or the user's own content.
