# SiteForge AI: where things stand (9 Dec 2026)

This is the short version for Betel. The day-by-day log, with every test and cause, is in `PROGRESS.md`. The phase plan is in `docs/ROADMAP.md`, and the PRDs are in `docs/prd/`.

Tags: **Verified** means I saw it work: a unit test, a real browser run on the Vercel preview, or a database check. **To verify** means it is built and unit-tested but has not run end to end in the real setting yet. The reason is given each time.

## 1. What the app does today

| Area | What you can do | State |
|---|---|---|
| Accounts and security | Invite-only login (Supabase). Every API route refuses anonymous calls. Admins are listed by email. WordPress passwords are encrypted. URLs are checked before the server fetches them, so it can't be pointed at internal addresses (`safeFetch`). | Verified (Phase 1 tests, CI build + lint) |
| Template library | 348 Elementor kits, 24,185 sections, all labelled (tone, columns, image side, forms, required plugins). Admin import from R2 with a health log. | Verified in DB (7 Dec) |
| Editor | Real renderer in an iframe: click to select, field editing, rich text, undo/redo, drag and drop (canvas, layers, library), phone/tablet/desktop, "Rewrite with AI", multi-page tabs | Verified (`preview-editor` 8/8, `preview-dnd` 6/6) |
| Generation | "Plan my website": one kit or mixed kits, the plan explains each choice, all pages, AI text through the AI router (Gemini, then Groq, Cloudflare, OpenRouter), brand colours replace the kit colours including colours typed into sections, logo replaces the kit logo | Verified (`preview-plan` 7/7, `preview-generate`) |
| Copy a website | Three ways: (a) rebuild with my templates, (b) Copy directly (simple blocks, with ticks to keep text, images and backgrounds), (c) Exact copy (the site's own HTML, own editor, only for sites you own or license) | (a) and (b) Verified on the preview. (c) Verified in the preview editor. Publishing (c) to WordPress: **To verify** |
| Working features | Contact, booking and newsletter forms saved in WordPress and emailed; submissions list | Verified by Betel on her WordPress site (2 Dec) |
| Motion | Entrance animations, hover, sticky header, counters, carousels | Verified (Phase 8) |
| Publishing | Pages, menu, kit colours/fonts and images to WordPress through the SiteForge Connector plugin; HTML/ZIP export | Verified by Betel up to connector 1.2.2. Connector **1.5.0** (fonts) is **To verify** on her site |
| Brand guidelines | 10 original templates, logo versions, colours with contrast checks, type scale, 8 mock-ups, present mode, PDF, logo pack, share link, "Use for my website" | Verified (`preview-brand-guide` 15/15). The share link is blocked by Vercel login on vercel.app URLs (see 4) |
| Look of the app | Graphite + deep blue, real dark mode | Verified (`preview-theme-copy` 14/14) |
| Amharic and own fonts | Noto Sans Ethiopic is bundled and loads only on pages with Amharic letters. Uploaded brand fonts are used in the preview, editor and WordPress. A language choice tells the AI to write in Amharic, Tigrinya and others. | Preview and editor Verified. WordPress fonts **To verify** (connector 1.5.0). AI Amharic text **To verify** (saves Gemini quota) |
| Social import (14a) | Social tab: client photos from an Instagram export ZIP (read in the browser, private messages never uploaded) or plain upload; the look of the feed (palette, light, warmth, mood); Use photos / colours / details, each with Undo; pasted LinkedIn, TikTok or Facebook text; captions read by AI on request; new sites use the client's photos | Verified on the preview with a synthetic export (`preview-social`). **To verify**: a real Instagram export, a WordPress publish with the photos |
| Photo library | Unsplash links stored in the database by topic, used instead of kit demo photos | Code and unit tests done. **To verify**: needs Betel's admin click "Collect photos" |

## 2. Code health (measured 9 Dec)

- `npx tsc --noEmit`: clean. `npm run lint`: clean. Unit tests: **522 passing in 43 files** (Vitest).
- Browser scripts in `scripts/e2e/` (17 scripts) run against the branch preview with a dedicated test account.
- 55 API routes. Business logic lives in `src/lib/*` as plain functions (tree, history, renderer, generator, fonts, brand, photos), which keeps it unit-testable.
- CI runs build + lint on every push. Vercel builds a preview of every branch.

## 3. Honest list of technical debt

Ordered by how likely each item is to cause pain:

1. **`src/lib/preview/engine/widgets.ts` is 3,088 lines.** It covers all widgets in one file. It works and is tested, but it should be split per widget family (basic, media, add-ons) before more widgets are added.
2. **Big UI files:** the project page (`projects/[id]/page.tsx`, 813 lines) and `ElementorEditor.tsx` (786 lines). Both hold several features. Split them into tab components and hooks the next time they change.
3. **Old generator code:** `src/lib/generator/pipeline.ts` (1,016 lines) and `src/lib/business-miner/` are no longer used for generation. Only `getPipelineProgress` is still imported (by `/api/generate`). Plan: move that one function and delete the rest.
4. **The logo is stored as a data URL** in `Project.logo` (up to about 650 KB) and returned with the project. That makes project responses heavy. It should move to storage (R2) with a key, like uploaded fonts.
5. **Vercel login protection** blocks anything that loads app files from an isolated frame or from outside: the brand share link, and fonts/images in sandboxed previews. I worked around it by embedding data (fonts), but the clean fix is a custom domain or turning protection off for production. That is a setting only Betel can change.
6. **Waiting on real-world checks:** connector 1.5.0, Exact copy publish, photo library collection, AI Amharic text. These are not code problems, but they are unproven.
7. **Library size:** section JSON lives in Postgres (147 MB). It is fine for now. Phase 11 (move to R2) is needed only if the library roughly doubles.

## 4. Known limits (by design or by free tier)

- Gemini free tier is about 20 requests a day. The router falls back to Groq, Cloudflare and OpenRouter.
- Supabase free tier: egress and 500 MB database. Automated runs are kept small.
- vercel.app URLs require Vercel login, so share links don't work for clients yet (see 3.5).
- Exact copy and keeping original text or images are only for sites Betel owns or has a licence for. The app asks for and stores that confirmation.

## 5. What is next

- **Phase 14, social import** (plan: `docs/prd/06-social-import.md`). **14a built** (Social tab: photo upload + Instagram export ZIP, look of the feed, Use photos / colours / details, generation uses the client's photos). Verified on the preview with a synthetic export (`scripts/e2e/preview-social.mjs`). To verify: a real Instagram export, and a WordPress publish with the photos. Next: 14c (@handle import) once Betel's Instagram professional account and Facebook Page are set up; 14b (client login) kept as an option.
- Betel's checks: connector 1.5.0 publish, Admin → Photo library → Collect photos.
- Debt items 1–4 above, done as small separate changes when the code is touched anyway.
