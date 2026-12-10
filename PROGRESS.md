# SiteForge AI — Progress

Tags: **Verified** = checked in code, database, Vercel or a real browser run. **To verify** = not confirmed yet. **Stated** = Betel said so.

## Goals (Stated, 1 Dec 2026)
- Users: Betel first, then other website editors.
- Mix sections from different template kits into one working site.
- Paste a real website URL and copy its whole layout (new feature, see ROADMAP Phase 6).
- A working visual editor.
- Admin login. Hosting stays on Vercel; Vercel branch previews are fine, better preview ideas welcome.
- Supabase has no real data yet.
- Approved: the phase plan in docs/ROADMAP.md and the feature ideas. Ask before building.

## Phase 0 — Understand (1 Dec 2026, no app code changed)

### State of the repo (Verified)
- main @ 8cee43f (8 Aug 2026): `tsc` clean, lint clean, 193/193 unit tests pass. No test touches the editor.
- **Unmerged branch `elementor-renderer-rebuild`** (5 commits, 10–11 Aug 2026, newer than main): splits the renderer into `src/lib/preview/engine/*` (+6,600 lines), adds pipeline tests. `tsc` clean, 233/233 tests pass. Deployed as a Vercel preview, never merged. Decision needed (see Open questions).
- Other remote branches (`feat/wordpress-first-rebuild`, `trae/agent-d3H7q1`, `vercel/*`, `feat/visual-qa-batch-tool`) are from before a history rewrite (no common ancestor with main) or already superseded. Candidates for clean-up — ask before deleting.
- Supabase "SiteForge-AI": all 12 tables exist, columns match `prisma/schema.prisma`, RLS enabled on every table with 0 policies (anon key is locked out; Prisma bypasses RLS). **All tables are empty**, including templates. `supabase_migration.sql` in the repo is stale (missing columns) — not what the live DB uses.
- Vercel `site-forge-ai`: production = main @ 8cee43f. vercel.app domains are behind Vercel login. Production `/api/templates` serves the kit library straight from R2 (~100+ kits) because the DB is empty, as one ~3 MB response.

### Editor — reproduced in a real browser (Verified)
Method: temporary page rendering `ElementorEditor` with real kit JSON, driven by Playwright (page removed afterwards). Screenshots: `docs/phase0/`.
1. **Crash on load:** pages with a Spacer widget crash the whole editor ("Objects are not valid as a React child", `ElementorEditor.tsx:300`, `space` is `{unit,size}`). Hits 7 of 46 local template pages, incl. Digicy home and Sara's Wine home. → `docs/phase0/editor-crash-digicy-home.png`
2. **Canvas click never selects:** the click bubbles to the canvas background, which clears the selection (`:976`). Only the Layers panel selects.
3. **Headings read the wrong field:** Elementor stores heading text in `title`; editor uses `heading`. Every heading (252 in local kits) shows "Heading"; edits go to an unused field.
4. **Typing is broken:** panel holds a stale copy of the element. Typing "ABC" in the heading box left the box empty and the heading's text = "C". → `docs/phase0/editor-before-creato-home.png`
5. Canvas is not WYSIWYG: 807 containers drawn as grey "Container – N children" boxes; most widgets are grey placeholders. The real renderer already emits `data-id` per element → plan: use it in an iframe as the canvas.
6. Undo/redo: delete/duplicate mutate history snapshots; each edit records history twice.
7. Duplicate keeps children's ids → editing one copy edits both.
8. Text editing strips HTML (bold/links/lists lost). "Preview" only hides panels. No unsaved-changes warning.

### Other bugs found (Verified by reading code unless marked)
Security (vercel.app is behind Vercel login today, so not exposed publicly yet — must be fixed before others use it):
- No `middleware.ts`. No auth on: `/api/integrations/wordpress/test` (also SSRF), `/api/users`, `/api/users/[id]`, `/api/debug/*`, `/api/admin/*`, `/api/templates/import`, `/api/templates`, `/api/templates/[id]` (signed ZIP URLs), GET `/api/generate` (progress). No admin role in schema.
- `ENCRYPTION_KEY` falls back to a hard-coded key (`src/lib/wordpress/index.ts:253`); AES-CBC without authentication.
Generation / publish (from code review; To verify by a real run):
- Brand applied only to an in-memory copy, never saved; `brandTokens` never stored → previews/editor/publish unbranded. Kit `__globals__` override plain brand values anyway.
- `apply-content` reads `about.paragraphs`; pipeline writes `about.description` (Verified) → about text never applied.
- Resume re-runs every step, in a different order. Failed generation returns HTTP 200 → UI shows success. A timed-out run leaves the project stuck in GENERATING (409 forever).
- Import stores a whole page as one TemplateSection; pipeline wraps it in a new `section` → invalid nesting, and section classification sees one node per page.
- WordPress publish writes to `/wp/v2/pages/{id}/meta` (not core WP) → fails after creating an orphan draft (To verify against a real WP).
- Render/preview/publish never pass the kit's global settings → kit colours/fonts lost outside the template preview.
- Smaller: no storage pagination, huge project list payloads, weak industry matching, screenshot route substring match, unescaped AI text in HTML, CI has no build/lint step.

### Multi-kit composition today (Verified)
Only whole pages from different kits get stacked, by accident. No section-level library, no picker. Kits share colour ids (`primary`, …) with different values → mixing kits gives wrong colours. Plan in ROADMAP Phase 4.

## Phase 1 — Foundation & security (1 Dec 2026, branch claude/fervent-curie-l0c32n)
Done (Verified: tsc, lint, 281/281 tests, production build, anonymous HTTP probe of a running build):
- Merged `elementor-renderer-rebuild` (no conflicts; 233 tests passed after merge).
- `src/middleware.ts`: every page and API route needs a signed-in user with access; pages redirect to `/login?next=…`, APIs return 401/403. Public: `/`, `/login`, `/signup`, `/set-password`.
- Access rule (`src/lib/auth/access.ts`): admin (ADMIN_EMAILS) or allow-listed (ALLOWED_EMAILS) or invited (Supabase `invited_at`). Self-registered accounts are refused.
- `requireUser` / `requireAdmin` (`src/lib/auth/server.ts`). Admin-only: `/api/admin/*`, `/api/debug/*`, `/api/templates/import`, new `/api/admin/invite`.
- `/api/users*`: identity from the session only; users can read/update only themselves (name only).
- `GET /api/generate?projectId=` only for the project owner.
- `safeFetch` (`src/lib/security/safe-url.ts`): blocks private/reserved IPs, internal hostnames, odd ports, credentials in URLs, and unsafe redirects. Used for the WordPress test, the WordPress client, and when saving a site URL. Will be reused by the URL importer (Phase 6).
- WordPress passwords: AES-256-GCM, ENCRYPTION_KEY required (no fallback).
- Invite flow: Admin page "Invite someone" card → Supabase invite email → `/set-password`. `/signup` now explains invite-only.
- CI: added lint + production build. Removed stale `supabase_migration.sql`.
- Probe result: 14 API routes → 401 anonymously; `/dashboard`, `/admin`, `/templates`, editor → redirect to login. Screenshots: `docs/phase1/`.

Fresh review (separate agent, diff only) — 8 findings, all fixed with regression tests (303 tests total):
1. SSRF: IPv4 hidden in IPv6 forms (`[::ffff:a9fe:a9fe]`, NAT64, 6to4, Teredo, site-local) passed → full IPv6 expansion + checks.
2. Invite links would fail (PKCE browser client ignores `#access_token`) → `/set-password` accepts token_hash (recommended), code, and hash links.
3. Allow-listed/admin emails didn't need confirmation (address squatting) → access requires `email_confirmed_at`.
4. Lockout risk if ADMIN_EMAILS empty → server logs a warning; documented go-live step.
5. `safeFetch` forwarded the WordPress password to other sites on redirect and replayed POSTs → strips credentials cross-site, POST→GET on 301/302/303.
6. Login `?next=` open redirect (`/\evil.com`) → same-origin URL check (`src/lib/auth/redirect.ts`).
7. API paths ending in `.png`/`.js` were excluded by the matcher → `/api/:path*` always matched, and every remaining no-auth route now calls `requireUser` too.
8. Re-invited email hit the unique-email constraint; email edits silently dropped; refreshed cookies lost on redirects → all fixed.
Re-probe of a fresh production build: all 10 probed API paths 401 (incl. `/api/templates/x.png`), login keeps `?next=` with query.

Before this can go live (Betel, in Vercel → Project site-forge-ai → Settings → Environment Variables):
- `ADMIN_EMAILS` = Betel's login email (otherwise nobody can get in after deploy).
- `ENCRYPTION_KEY`: already set in Vercel (Verified, names only).
- Supabase → Authentication → URL Configuration: add `<site URL>/set-password` to Redirect URLs.
- Supabase → Authentication → Sign In / Providers: turn off "Allow new users to sign up" (the app refuses them anyway; this stops junk accounts).
- Supabase → Authentication → Emails → "Invite user" template: link to `{{ .SiteURL }}/set-password?token_hash={{ .TokenHash }}&type=invite` (the default link also works now, this one is more robust).

Logged-in tests (Verified, 1 Dec 2026):
- Cloud environment "SiteForge-AI" (personal, approved by Betel): allows only the Supabase project host and this branch's stable preview alias `site-forge-ai-git-claude-fe-4f7542-beteladdisu09-5700s-projects.vercel.app`, plus package registries. Setup script `npm ci` (unproven until a fresh session starts on it).
- Test account `e2e-tester@siteforge.test` created directly in Supabase Auth (confirmed, not admin). Password generated locally and never printed; only its bcrypt hash was sent. Kept in the session scratchpad only — a new session resets it the same way.
- Vercel env `ALLOWED_EMAILS=e2e-tester@siteforge.test`, Preview target, branch `claude/fervent-curie-l0c32n` only (production unaffected; safe to delete).
- `scripts/e2e/preview-smoke.mjs` against the real preview: 11/11 checks passed (anonymous refused, redirect keeps target, login works, non-admin blocked from debug/admin/invite, can't read other users, WordPress test refuses internal address). Screenshot: `docs/phase1/preview-logged-in-projects.png`. ~15 requests per run (free-tier friendly).
- Polish for later: Admin link is shown to non-admins (the page itself refuses them).

Follow-up noted: `src/lib/business-miner/index.ts` uses plain `fetch` on user URLs (not called by any route today) — switch to `safeFetch` when it gets used.

## Phase 2 — Working editor (1 Dec 2026, branch claude/fervent-curie-l0c32n) — PRD: docs/prd/02-editor.md
Done (Verified):
- Canvas = real renderer (same as Preview) in a sandboxed iframe; click any element to select it, hover shows an outline and label; Layers panel follows the selection.
- Correct Elementor fields per widget (heading `title`, button text+link, image url+alt, icon/image box, counter, spacer, icon-list / accordion / tabs items, JKit / ElementsKit text), plus guessed text fields for other widgets. Rich text keeps formatting.
- Undo/redo (typing = one step), duplicate (fresh ids for the whole copy), delete, move up/down, select parent; shortcuts Ctrl+Z / Ctrl+Shift+Z / Ctrl+S / Delete / Esc, also after clicking in the canvas; phone/tablet/desktop widths; Preview mode; unsaved-changes warning; save errors shown.
- Instant text updates while typing, full redraw shortly after.
Tests:
- Unit: 20 editor tests (323 total), incl. every heading in the local kits.
- Browser, local production build, temporary harness: 41/41 kit pages load without errors (before: 7 crashed, none were usable); full sequence (click → real text in panel → type → canvas updates → undo → redo → duplicate → no duplicate ids → delete → save → clean; focus/blur rich text changes nothing; Delete/Ctrl+Z after canvas click; Backspace in Preview does nothing) passes on 37/37 pages with headings, twice in a row. Script: `scripts/e2e/editor-all-kits.cjs`.
- Logged-in on the Vercel preview with real Supabase (`scripts/e2e/preview-editor.mjs`): create project → open editor → click heading on canvas → type → Ctrl+S → reload → edit persisted in the canvas and the database; 8/8; test project deleted afterwards.
- Screenshots: `docs/phase2/` (compare with `docs/phase0/`).
Fresh review: 11 findings, all fixed (rich text silently stripping kit content on blur, guessed fields vanishing while typing, Backspace deleting in Preview, shortcuts dead after canvas click, full redraw per keystroke, duplicate ids, watchdog stale-ready, positioning CSS in rich text, selector escaping, messages from a navigated iframe, minor history cap).
Also fixed: the canvas could stay blank when the browser ignored its first content (now mounted only once HTML exists, with a remount watchdog).
Known / later:
- Renderer accuracy: some kit pages overlap text (e.g. Creato contact "Our Office" over "Send Message"), so the covered element can only be selected via Layers. Renderer fidelity item for Phase 3.
- Kit global colours/fonts are not stored per project yet, so the canvas uses the same fallback as Preview (Phase 3).
- Not yet: adding new widgets/sections (Phase 4 section library), drag-and-drop, version history, inline editing on the canvas.
- Admin link visible to non-admins (page refuses them).

## Phase 3 — Generation that reflects your inputs (1 Dec 2026, in progress) — PRD: docs/prd/03-generation-and-sections.md
Corrections (Verified, 1 Dec 2026):
- Earlier "all tables are empty" was WRONG (it came from Postgres row estimates). Real counts: 5 users, 17 projects (Betel's earlier tests), 169 kits / 1,994 templates from an August import (old format: whole page as one section + a second copy of the content in `metadata`). Users and projects are not touched.
- The library has 267 ZIPs in R2 (not ~100). Some are WordPress themes/HTML templates without a kit manifest and are skipped ("No manifest").
- I created 3 duplicate kits during the first test import (different slug scheme); deleted them (41 rows, all from today) and switched to the original slug scheme so re-imports update existing kits.
Done (Verified):
- Section library import (`src/lib/library/`): kit global styles (incl. theme-style-only kits), pages, one row per section with a role (hero, services, testimonials, … 16 roles). Old whole-page entries of a kit are replaced on re-import. Admin card + `/api/admin/library`; full re-import of all 267 ZIPs running from the preview (3 at a time).
- `Project.kitSettings` column (migration applied).
- Generation v2 (`src/lib/generator/v2.ts`): picks the chosen kit/template or best industry match, the kit's real Home page (+ its header/footer), fills text slots (deterministic first, then AI in parallel batches of 50, max 320 slots), enforces real contact details, never invents people (testimonials/team → marked placeholders), replaces any leftover "lorem ipsum", fills plugin widgets without explicit rules, applies social links, maps the user's colours/fonts onto the kit's global styles (opt-in checkbox in the form; otherwise the designer's colours/fonts are kept).
- New Project form + API now keep every input (services, main service, contact, social, website, fonts, preferences).
- Preview, editor: render with the project's kit styles. Unknown nav menus are drawn as menus; other unsupported widgets are hidden outside the editor; blog sample text is neutral.
- Both generate endpoints share one handler: honest HTTP errors, 409 only for a live run, stale runs (>10 min) restartable, maxDuration 60.
- Real run on the preview with Gemini (florist test business on the Coffeeine kit, 226 slots, 16 s): 12/12 checks (all inputs on the page, brand colour + font applied, 0 lorem ipsum, template wording replaced, no invented names). Script: `scripts/e2e/preview-generate.mjs`.
- Tests: 354 passing.
Known / next:
- Kit images are hot-linked from the kit authors' demo sites (e.g. templatekit.jegtheme.com) — they can disappear. Plan: copy images to R2 on import (free tier is enough) and upload them to WordPress on publish.
- Rendering accuracy vs. the kits' own screenshots not yet measured: the sandbox cannot load the kit images, so visual comparison needs the image hosts allowed in the environment (ask Betel).
- Branch preview has `ADMIN_EMAILS=e2e-tester@siteforge.test` (branch-scoped) for running the import; remove after Phase 3/4.

## Phase 4 — Mixing sections from different kits (1 Dec 2026) — Verified on the preview
- Library import finished: 236 real kits (all ZIPs that are Elementor kits; 31 others are WordPress themes/HTML/plugins and are skipped). ~13,500 labelled sections. Craftis needed >60 s → import endpoint allows 300 s.
- Editor "Add section" panel: filter by type (16 roles), kit, search; live mini-previews; inserts below the selected block with fresh ids; keeps the section's own colours/fonts (baked) or adopts the site's; rewrites the inserted section's text for the business (same rules as generation). Error/coming-soon pages excluded.
- Logged-in test on the preview (`scripts/e2e/preview-mix-sections.mjs`): hero + services + testimonials from 3 different kits, save, reload, preview: 12/12.
- Unconfirmed flake: in that long test Ctrl+S once did not save after inserting; in a focused repro it works. Listed for Betel's feedback round.

## Rendering accuracy (1 Dec 2026) — compared with the kits' own screenshots (`docs/phase3/fidelity/`)
- Fixed: Elementor container defaults (column, no wrap), boxed containers lay out through their inner wrapper, container widths written (incl. per device), flex variables reset per container; kit typography keeps sizes; buttons follow the kit's theme style; default heading sizes. Creato and Digicy home pages now follow the designer layout (hero two columns, grids, counters, cards).
- Remaining (for the feedback round / later): counter prefix/suffix placement, some card backgrounds, icon fonts for some plugins, per-device sizes of kit typography.
- Cloud environment now also allows Google Fonts, cdnjs and the 12 largest kit image hosts (approved by Betel) so screenshots are realistic.

## Phase 5 — Publishing (1 Dec 2026) — built and unit-tested; live test waits on Betel's site
- WordPress client rewritten (`src/lib/wordpress/client.ts`): finds the API root itself (`/wp-json/` or `/?rest_route=` for Plain permalinks), safeFetch everywhere, plain-language errors (header stripping, wrong password, missing plugin, missing Editor role).
- SiteForge Connector plugin (`wordpress-plugin/siteforge-connector/`, download at `/downloads/siteforge-connector.zip`, built by `scripts/build-connector-zip.mjs`): `siteforge/v1/status` and `siteforge/v1/pages` (create/update a page with Elementor data, optional copy of images into the Media Library). Requires a logged-in user who can edit pages. `php -l` clean.
- Publish bakes the project's kit colours/fonts into the page, so the site's own kit/theme isn't changed; drafts by default, "Publish live" optional; re-publishing updates the same page. Settings page shows setup steps, the plugin download and clear test results. "Download HTML" export.
- Old broken path removed (`/wp/v2/pages/{id}/meta`).
- Waiting on Betel: add the `.htaccess` lines (login header) and install the plugin on betsamisdemo.beteladdisu.com; then I run a real publish test (draft, then delete).

## Phase 6 — Copy a website's layout from its URL (1 Dec 2026) — Verified on the preview
- `src/lib/url-import/convert.ts` + `/api/projects/:id/import-url`: safe fetch of the page (+ up to 4 stylesheets, size caps), header/sections/footer found in the HTML, rebuilt as editable Elementor containers (hero text + image, card grids, buttons, section backgrounds), main accent/text colours and fonts → project kit styles. Text is always rewritten for the business (fallback fills every slot when AI is unavailable); images become "Your image" placeholders. Project page → Content tab → "Copy the layout of a website".
- Old Content-tab form removed: its Apply rebuilt the page from the old template and could overwrite a generated site.
- Preview test (`scripts/e2e/preview-copy-layout.mjs`): html5up "Forty" and "Hyperspace" copied in ~8 s (sections + colours/fonts detected, all original text replaced); a page that only frames another page is refused with a clear message.
- Limits: sites that render content with JavaScript only can't be copied without a headless browser (not available on the free Vercel plan); it's a close structural copy, not pixel-perfect.

## AI quota (Verified 1 Dec 2026)
- Gemini free tier for gemini-2.5-flash-lite allows ~20 requests/day per project; today's testing hit it (HTTP 429). Changes: batches of up to 100 slots (1–2 requests per page), optional Groq fallback (`GROQ_API_KEY`, free) on quota errors, and when AI is unavailable every text slot is filled from the user's details (no template/copied wording left). The UI reports "AI daily limit reached" in the generation result.
- To check after the quota resets: in one copy-layout run AI reported success but the visible text matched the fallback; verify AI replacements are applied.

## Fresh review of Phases 3–6 (1 Dec 2026) — 11 findings
Fixed: (1) stored XSS via a copied site's font name → stylesheet guard + plain-name fonts + CSP sandbox on render/section previews; (2) publish could overwrite a page on a different WordPress site → only pages SiteForge created on the same site are updated, plugin marks its pages; (3) section preview could run kit scripts → CSP sandbox; (4) copy-layout read whole responses before capping → streamed cap; (5) partial AI left template wording → full fallback is always the base; (6) quota drain / double-click → atomic generation claim, AI on section insert is opt-in; (7) plugin image import slow/duplicated → 25 images / ~60 s cap, reuse earlier imports; (8) plugin saved raw data without unfiltered_html, cleared all site CSS → capability required, only that page's CSS regenerated; (10) confirm before copying a layout.
Not fixed (low): saveKit not in a transaction (re-import while generating could briefly see a kit without sections); copied nav labels kept in data (not displayed); no per-user daily AI counter yet.
Regression on the preview after fixes: editor 8/8, mix 12/12, generation (no AI) 11/11, copy-layout OK. Smoke 6/11 only because the test account is temporarily admin on this branch preview (branch-scoped `ADMIN_EMAILS`, used for the library import) — admin-only checks pass for it by design; the WordPress-internal-address check reported 404 instead of 400 (fixed: refused addresses are reported as refused).
The earlier "Ctrl+S/Save after insert" flake was the test's loose button locator; with an exact role locator, save after insert passes.

## Betel's first test (1 Dec 2026)
- Sign-in on the branch preview spun forever for beteladdisu09@ and beteladdisu009@ (both confirmed in Supabase; sign-ins succeeded there). Cause: my branch-scoped `ADMIN_EMAILS` (test account only) replaced Betel's admin list on this preview, so the middleware refused her and bounced to /login; the login page never showed the refusal. Fixed: branch `ADMIN_EMAILS` = Betel's two emails; login now checks access right after sign-in and explains refusals. Smoke 11/11 again (test account non-admin).
- WordPress: permalinks fixed (`/wp-json/` works), connector plugin installed (route answers), Editor role set. Still `rest_not_logged_in`: the login header isn't reaching WordPress. Asked Betel to check the `.htaccess` placement/extra LiteSpeed line and to try Settings → WordPress → Test connection on the preview.
- GROQ_API_KEY added in Vercel by Betel (names only; AI fallback active after redeploy).

## Phase 5 prep — WordPress test site (1 Dec 2026)
- Betel's site `betsamisdemo.beteladdisu.com` (LiteSpeed, Elementor + Elementor Pro + ElementsKit). Credential (user `SiteForge`, Application Password) saved as a network secret on the "SiteForge-AI" cloud environment via the secure form; never seen by Claude.
- Note: Betel pasted the WP user's *login* password in chat; advised to change it. It is not used anywhere.
- Verified: REST API only reachable via `/?rest_route=` (Plain permalinks → `/wp-json/` 404). The server strips the `Authorization` header (even a wrong password gives `rest_not_logged_in`). Asked Betel to set permalinks to "Post name" and add the HTTP_AUTHORIZATION rewrite rule to `.htaccess`.
- To do in Phase 5: WordPress client must discover the API root (Link header / `?rest_route=` fallback) instead of assuming `/wp-json/`.


## Phases 7–9 (1 Dec 2026, night) — Betel: "dynamic = database, multiple pages, working features (email, booking, contact), A to D"; Claude chooses the order
Plan: docs/ROADMAP.md (Phases 7–13), docs/prd/04-dynamic-sites.md.
- **Phase 7 AI router** (Verified on preview): `src/lib/ai/router.ts` tries Gemini → Groq → Cloudflare Workers AI → OpenRouter; quota errors cool a provider down (to UTC midnight for daily limits). Reads Betel's Vercel names `GroqAPI`, `OpenRouter`, `CloudflareWorkersAI` (+ account id from `R2_ACCOUNT_ID`/R2 endpoint). Admin "Test AI providers" in Settings. Preview check: Gemini OK, Cloudflare OK; Groq's and OpenRouter's default model names had been retired (404) → router now discovers an available model from their lists (OpenRouter: free models only). To verify after redeploy: Groq/OpenRouter answer with discovered models.
- **Phase 8 motion** (Verified in browser): entrance animations (`_animation`/`animation`, delay, speed), hover animations, sticky sections; start on scroll, paused while editing, replay in editor Preview, reduced-motion respected. Local kits use them a lot (181× fadeInUp in 4 kits).
- **Phase 9 working forms** (Verified: unit + PHP harness + browser; live WordPress To verify): Connector plugin 1.1 adds `[siteforge_form type="contact|booking|newsletter"]`; submissions saved in WordPress (wp-admin → SiteForge messages) and emailed to the page's notify address (business email, set on publish; visitors can never choose the recipient) or the admin email. Spam: honeypot, 3-second minimum, 5 per 10 min per visitor. SiteForge: form preview, "+ Add form…" and form settings in the editor, publish converts kit forms that wouldn't work (no Elementor Pro, demo CF7/WPForms ids), Messages tab. Browser test `scripts/e2e/preview-forms-ai.mjs` 11/11.
- Couldn't run a local WordPress in the sandbox (download blocked by the permission check) → PHP harness with stubbed WordPress (`wordpress-plugin/tests/forms-harness.php`, 18 checks, in CI). Betel needs to upload the new plugin ZIP (Settings → WordPress) to test real forms.
- Temporarily added the test account to the branch-only `ADMIN_EMAILS` to run the AI check (Betel's emails kept); removed again afterwards.
- **Phase 10 multi-page** (Verified: unit + browser on preview; live WordPress To verify): `ProjectPage` table + `Project.siteParts` (additive migration `project_pages_and_site_parts` applied in Supabase). Home stays in `Project.elementorData`. The first extra page moves the home page's header/footer into the shared part (classifier-based). Editor page bar: switch pages, Header/Footer (all pages), add page (matching kit page with your details / contact form / booking form / empty), rename, remove; clicking the shared header on a page explains where to edit it. Preview `/render?page=<slug>` with menus listing the real pages. Publish sends every page (one request each), then connector 1.2 builds a per-project WordPress menu (`siteforge-<id>`) that nav widgets point to. Pages that bring their own header now use the Elementor Canvas template (no double theme header) — changed behaviour, To verify on Betel's site.
- Test-cleanup note: one multi-page test project was left by a failed cleanup and deleted directly in the DB (only that row, by id + name).
- Not done yet (next session): Phase 11 library scale-up, Phase 12 drag and drop, Phase 13 generation v3/AI assistant; generation does not yet create extra pages automatically (pages are added in the editor).


## Betel's test of Phases 7–10 (2 Dec 2026) and fixes
Betel: connection OK; AI check Gemini/Groq/Cloudflare OK, OpenRouter rate-limited upstream (free model busy; it is the last fallback); About page from kit OK; no double header. Problems → causes → fixes:
- Booking form "Sorry, something went wrong", nothing saved → plugin script used `f.action`, which returns the hidden `<input name="action">`, not the URL (Verified: fixed with `getAttribute('action')`, checked in Chromium against the real plugin HTML). Connector 1.2.1.
- Colours differ preview vs WordPress → widgets without their own colour fall back to the WordPress site's own Elementor kit globals. Fix: publish sends the template kit's global colour/font variables + theme styles + Google Fonts URL; plugin stores them per page and prints them scoped to `body.siteforge-page` (beats `.elementor-kit-N`). (To verify on Betel's site.)
- No movement/carousel in the Preview tab → its iframe had `sandbox="allow-same-origin"` (no scripts). Now `allow-scripts allow-forms`. Image carousel had no autoplay → added (Elementor default 5 s, pause on hover/editing). My earlier test opened the render URL directly, so it missed the iframe.
- "youtube" everywhere: project has one service and empty services list; added pages were filled without AI → added pages now use AI (router) on top of the user's details.
- 2nd round (2 Dec): form works on WordPress (message saved), kit colours correct on a new page (Verified by Betel). Re-sent pages looked unchanged although WordPress updated the same page ids (310/313/314, Verified in Deployment rows) → cached copies: connector 1.2.2 clears Elementor's element cache/page assets/CSS meta, the object cache and LiteSpeed/WP Rocket/W3TC/Super Cache for that page (To verify). Publish tab: tick which pages to send (default: new or edited since last send; All / Only changed / None). Editor now uses the whole window (compact top bar with pages), side panels can be hidden.
- 3rd round (2 Dec): Betel confirmed re-sent pages update and the plugin works. Added: editor full-screen button (browser full screen); "Rewrite with AI" box for the selected element (keeps current text as base, optional instruction such as "shorter"/"in Amharic"; uses the AI router; Undo restores).
- **Phase 12 drag and drop** (Verified on preview, `scripts/e2e/preview-dnd.mjs` 6/6): press and move any element on the canvas (blue line = before/after, dashed box = inside a container; auto-scroll at edges; Esc cancels; a click without moving still selects); drag rows in Layers; drag library cards onto the page (lands where the line shows). Tree helpers `moveNodeTo`/`insertAt` refuse drops into an element's own children. Note: the Layers and library drags were tested with dispatched drag events (Chromium automation), the canvas drag with real mouse moves.
- **Phase 13 generation v3** (Verified on preview, `scripts/e2e/preview-plan.mjs` 7/7, uses ~10 AI requests): Project → Overview → "Plan my website": one kit or "mix the best sections from several kits"; the plan shows the kit and why (AI picks from 40 word-ranked kits, related-word matching e.g. salon→beauty), the mixed sections (best of each type across kits, scored by kit + section text relevance + confidence) and the pages (AI-suggested, editable). "Generate this website" builds the home page (mixed sections keep colour/font references → base kit's palette + fonts = one look; hard-coded colours inside a section stay) and each chosen page with AI text; replaces existing pages after a confirm. Leftover lorem ipsum in unknown widget fields is swept. Editor "Design check": free checks (no button/call to action, no contact details, placeholder text, long text, missing/multiple H1, no images, very long page) with "Show" links.
  - First run picked a school kit + a cinema section for a hair salon (no kit name matched; "and" counted as a match) → fixed with related words, stop words and section relevance; second run picked the beauty kit.
  - Known limits: the library has few kits for some industries (e.g. 3 beauty kits, none for hair salons); hard-coded colours in mixed sections; AI design suggestions are rule-based for now.
- Betel's plan test (2 Dec): "Unexpected token 'A', "An error o…" on Generate (Viads kit, creative business) = the host's time-out page (generate route had a 60 s limit; logs already expired, so cause inferred, To verify). Fix: generate/pages routes 300 s (like library import), AI time budget 150 s per page (rest keeps the user's details), plan card shows a clear message instead of raw host errors. Added: choose a kit in the plan (or "AI recommendation"); kit categories (industry) now count in matching — only 53 of 236 kits have one. Re-test (Viads, one kit, all pages): 7/7.
- Betel (2 Dec): logo upload did nothing (the Logo tab was a mock-up) → real logo upload: New Project → Logo tab, and project Overview → "Logo & brand colours" (applies to an existing site without regenerating). The browser resizes to ≤400 px PNG (SVG converted) and extracts the main colours (transparent skipped, colourful favoured) → "From your logo" palette selected; logo replaces the kit logo (Site Logo widgets, *logo* addon settings, logo-named images, first header image); stored in `Project.logo` as a data URL (≤ ~650 KB). Connector 1.3.0 saves such embedded images to the Media Library on publish. Rewrite with AI now shows the suggested text (old → new) and applies only on "Use this". Browser test `scripts/e2e/preview-brand.mjs` 7/7. Note: `GET /api/projects/:id` now returns the logo data URL (egress: up to ~0.6 MB per load; move to R2 later if needed).
- Betel (2 Dec): brand colours "only work on a few templates"; choosing another kit "wouldn't budge". Causes: (1) brand colours only replaced the kit palette, but many kits type colours straight into sections → `recolorLiterals` swaps literal uses of the kit's main colours (primary/secondary/accent/text, alpha kept) for the brand colours in generation, added pages and "Apply to my site" (home, header/footer, all pages). Verified on preview without AI: brand colours now appear as literals in Viads (6), Auren (3), Avix (24). (2) Changing the kit after a plan was shown kept the old plan → choices now clear the plan. Limit: kits' extra designer colours (custom colours) are not mapped yet.
- 2 Dec 2026: Betel approved; Phases 3–13 merged to main (BetelAddisu/SiteForge-AI#25). Production = site-forge-ai-vert.vercel.app.
- Betel's template folder (2 Dec, sorted with `scripts/sort-templates.ps1`, Verified from her report): 745 files / 7.74 GB → 325 Elementor template kits (0.8 GB; 322 after removing 3 older duplicates), 300 full WordPress themes / HTML templates (5 GB, not usable as kits), 94 theme packages with loose Elementor JSON (1.7 GB, not kits; maybe importable later), 16 plugins, 8 themes. Of the 322 kits, 234 are already in the library → 88 new (`public/downloads/new-kits.txt`). Consequence: the library grows ~38%, not 3×; the database storage move (11a) is no longer urgent (~+40 MB). Most-needed plugins: ElementsKit Lite 189 kits, MetForm 171, Elementor Pro 97, Jeg Elementor Kit 78, Elementor Header & Footer Builder 60.
- Deep scan script `scripts/scan-templates.ps1` (also `public/downloads/`): looks inside zips (3 levels) for kit manifests, demo-content XML with `_elementor_data`, loose Elementor JSON, HTML pages, Shopify/WPBakery/design files; decides upload / skip (already in SiteForge via `existing-kits.txt`) / convert / convert (partial: >25% theme-only widgets) / keep (HTML) / rejected (with reason); sizes + upload total vs 10 GB; `-Convert` writes small kit zips (manifest + templates/*.json) to `-Out\upload`; `-Recycle` sends only rejected files marked Recycle=yes (plugins, Shopify, duplicates, unreadable, design files) to the Recycle Bin. Verified: a zip in the converted format imports with the real importer (8 sections + header). Not verified: the script itself on Windows (no PowerShell in the sandbox). Converted themes have no global kit colours (warning; fallback colours + brand colours).
- Betel's run of the fixed scan (2 Dec): 25 themes converted (3,043 pages, 8.5 MB; max 529 for Sweet Cake Bakery — her copy of the script predated the 40-page cap), 74 rejected files recycled (plugins/Shopify/unusable/duplicates). The scan lists 115 "new" kits vs 88 from the sorter: the PowerShell key doesn't split on the en dash "–" → kits are copied with the sorter's 88-list instead. The importer now applies the cap itself for converted kits (`converted_from` in manifest): titles once, Elementor leftovers dropped, headers/footers first, max 40 (`limitConvertedEntries`, tested).
- **Phase 11 (part) section labels** (unit-tested; backfill on preview To verify): `src/lib/library/features.ts` labels each section: tone (light/dark/photo, resolving kit colour references), columns, image side, cards, form, slider, video, button, plugins (widget → plugin map incl. Elementor Pro widgets). New imports store `metadata.features`; kits store `requiredPlugins` (manifest + widgets; new column applied in Supabase). Existing 15k sections: Admin → "Section labels" → Add labels (batches of 250, free).
- **Copy a website, two ways** (Betel 2 Dec: build both to compare): Plan my website → "Copy a website I like" → (a) "Plan: rebuild with my templates": the site's parts (with labels) are matched to the closest library sections (feature match + confidence + same-kit bonus), header/footer/base from the main kit, the site's colours/fonts used unless the user set a brand, pages = the site's menu pages; (b) "Copy directly": the converted layout (image side now kept, dark sections detected, forms become working SiteForge forms, free Unsplash photos instead of placeholders) + up to 4 menu pages. Option "Put the result in a new project" duplicates the project details first (`/api/projects/:id/duplicate`) so versions can be compared. Matching quality depends on the labels backfill.
- Import of Betel's new kits (Verified in DB, 7 Dec): 348 kits (incl. 25 "(from theme)"), 24,185 sections, 9,608 labelled (new imports), DB 147 MB. 31 zips in R2 still unmatched (cause To verify from the import log). "Add labels" failed with 504: 250 separate updates per batch, each a round trip from the US function region to the Stockholm database. Fix: one SQL UPDATE per batch (200) and `vercel.json` regions = ["arn1"] (Stockholm, next to Supabase eu-north-1) — speeds up all database work.
- 7 Dec (Verified in DB): all 24,185 sections labelled; 341 kits have required plugins (ElementsKit Lite 185+, MetForm 170, Elementor Pro 112, Jeg Elementor Kit 70). The 31 unimported R2 zips are not kits (themes, plugins, HTML templates; "No manifest") → import log now shows them as "not a template kit" instead of a failure. Unified the widget-detected "ElementsKit" with the manifest name "ElementsKit Lite" (3,463 section labels + 185 kits renamed in place).
- Seen in the editor: `elementskit-header-offcanvas` shows the "not yet supported" box (editor only). Not fixed yet.
- **Exact copy** (Betel 8–9 Dec: "exact clone… just my writing and being able to edit it", separate from the kit editor; only for sites she owns or has a licence for, e.g. Ingenioso via Envato Elements → the app asks for a rights confirmation and stores it). Plan my website → Copy a website I like → "Exact copy". Up to 6 pages (home + menu pages) are stored as the site's own HTML with its CSS/JS (URLs made absolute, trackers removed) in the new `SnapshotPage` table; your edits are stored separately and applied when showing or publishing. Own editor (`/projects/:id/copy`): click any text or image on the page, Texts/Images lists, "Rewrite all" (AI suggestions, "Use all"), "Photos for my business" + photo search (Unsplash, `UNSPLASH_ACCESS_KEY`), Save, Send as draft / Publish live. Slider texts (Slider Revolution JSON) are editable too. Forms become SiteForge forms (messages in the dashboard). Icons/fonts in the preview load through a signed proxy (`/api/asset`). Publishing uses connector **1.4.1** (`raw-pages.php`: outputs the page as-is, copies the site's stylesheets and fonts into WordPress uploads, links between copied pages). Verified on the preview with ingenioso.themerex.net: 6 pages captured (home: 349 texts, 49 images, 5 forms), 235 AI suggestions, Unsplash photos applied, edits saved; local side-by-side screenshot matches the original. To verify: publishing to WordPress (needs connector 1.4.1 installed), icon fonts on the preview after the proxy.
- Code review (9 Dec, fresh reviewer, 12 findings, all fixed): unsaved edits lost when adding/renaming pages (now guarded); regenerating with kept pages left two different headers (new header becomes the shared one); old pages deleted before generation finished (now in the same transaction); logo/colours on sites without a kit; invalid background colours from copied sites; forms dropped from copied layouts; unsafe values inside overlay styles; a stale home save could overwrite the shared header; page slug clashes; label backfill could loop; `www.` vs no `www.` treated as different sites.
- **New look** (9 Dec, Betel: "I don't like the current UI"): violet theme, Plus Jakarta Sans font, rounder cards; dark sidebar (Build / Manage, "Plan a new site" card, collapsible); search in the top bar filters projects; new dashboard (welcome banner, three starting points, counts from the new `/api/stats`, recent projects with status). Verified: tsc, lint, 428 unit tests. Screenshots To verify after deploy.
- Template library fix (9 Dec, Verified in code; browser check below): the Templates page listed kits by downloading and unzipping **every ZIP in R2 on each visit** (why it stayed on "Loading…"). It now reads the 348 imported kits from the database. Kit pictures and template screenshots open only that kit's ZIP and are cached in the browser for a week. Template previews render from the stored sections (no ZIP). "Use this kit/template" passed IDs that don't exist in the database, so the new project lost the kit. Both now carry real IDs, and the server also accepts a kit slug. The server's ZIP cache is capped at 8 entries (it had no limit).
- Add-on widgets (9 Dec, Verified with unit tests and real samples from the library): 32 common add-on widgets showed a grey "not yet supported" box in previews and the editor (PowerPack, Premium Addons, The Plus, Themesflat, Royal, Jeg Kit, ElementsKit Lite: dual headings, counters, progress bars, accordions, info/image boxes, flip boxes, price lists, team cards, pie charts, image accordion, newsletter, off-canvas menu button…). They now render through the core widget they resemble, or as small HTML. Any other add-on with a title, text, button or picture shows that content. In the editor, list items of unknown widgets (e.g. accordion questions) can be edited.
- Exact copy on the live app (9 Dec, Verified): in the preview deployment the copy editor showed the page **without styles**. Cause: Vercel's login protection. The isolated preview frame doesn't send the login cookie, so the stylesheets and fonts served through `/api/asset` were redirected to the Vercel login page (my earlier check was local, without that protection). Fix: stylesheets load straight from the original site, and the page's fonts are collected on the server and embedded once (about 1.8 MB for the Ingenioso home page, under Vercel's 4.5 MB limit). Checked in Chromium with a sandboxed frame: fully styled, icon fonts load. Theme scripts that read cookies no longer crash in the frame (in-memory stand-in). Browser test: 10/11 before the fix (cookie errors), 11/11 after (screenshot: styled page, icons, AI text). Unsplash photos don't show in my test browser because this sandbox can't reach images.unsplash.com; normal browsers can.
- Browser tests on the preview (9 Dec): smoke 11/11, editor 8/8, drag and drop 6/6, library checks 6/6 (API 1.8 s, 348 kits / 6,006 templates; kit picture 2 s; template preview from the database 0.5 s with no placeholders; phone menu).
- **Brand guideline maker** (9 Dec, Betel: 10 templates, upload logo/fonts, inverted and small versions, T-shirt mock-ups, colours of her choice, hand in hand with the website; PRD `docs/prd/05-brand-guidelines.md`, approved choices: 10 original templates, one brand per project, slides + share link). Project page → **Brand guide** tab (also sidebar → Brand guidelines, which lists every project's brand). Pick one of 10 templates (Minimal, Bold, Editorial, Corporate, Playful, Luxury, Tech, Organic, Monochrome, Retro: our own designs, no Figma files copied, so no licence questions). Upload a logo: the plain background is removed, and white, black and brand-colour versions, favicons (16/32/48) and app icons are made in the browser; "Use the logo's colours" fills the palette. Colours (HEX/RGB/CMYK, tints, WCAG contrast), Google fonts or an uploaded font file (WOFF2/WOFF/TTF/OTF, max 2 MB, stored in R2 behind a signed link), texts written by hand or with "Write with AI". 15 slides: cover, about, values and tone, logo, logo versions, clear space and minimum size, small sizes, don'ts, colours, tints and contrast, typography, 8 mock-ups (T-shirt, tote bag, mug, business card, letterhead, app screen, social post, shop sign), website, thank you. Present full screen (arrow keys), Save as PDF (one slide per page), Logo pack ZIP (logos, icons, colours, fonts). "Use for my website" puts the logo, colours and Google fonts on the site (uploaded fonts stay in the guideline). Share link: read-only page `/share/brand/<token>`, no login, can be switched off. Verified: 444 unit tests (incl. colour maths, background removal, one-colour logos keep holes open), local check of all 10 templates and the PDF (15 pages), browser test on the preview **16/16** (`scripts/e2e/preview-brand-guide.mjs`, screenshots `docs/brand-guide/`). Limit: the share link only opens for people outside the Vercel team once the app has a custom domain or the Vercel login protection is turned off.

- **Betel's feedback on the brand guide and UI (9 Dec)** and what was done:
  - "Very pinky, I want matte, very professional"; the plan box was white text on white. Cause: her computer is in dark mode and the dark theme was never designed, plus hard-coded light panels. New look (her choice "Graphite + deep blue"): graphite sidebar, deep blue (#2F5BD3) for actions, Inter font, no gradients, proper dark mode (all status colours and white panels readable). Verified on the preview (`scripts/e2e/preview-theme-copy.mjs` 14/14): light and dark backgrounds, no pink/violet panels, plan box contrast 15:1 in dark mode. Screenshots `docs/theme/`.
  - "Copy the text, images, background colours" for Copy directly: new box "Copy directly: keep from the original" with three ticks (backgrounds on by default; text and images need the licence box). Backgrounds come from the site's own stylesheets (Elementor CSS first, variables resolved). Verified on the preview with Ingenioso: original images (5) and background colours kept, text kept, AI not used. Hidden "Skip to content" links are no longer copied. Note for Betel: Copy directly rebuilds the page from simple blocks; **Exact copy** is the one that looks exactly like the original.
  - "Download a bunch of aesthetically pleasing, colourful images into the database" (her choice: save links, not files). New `StockPhoto` table (Unsplash links, topic, photographer, colour, score; RLS on). 25 topics (coffee, restaurant, beauty, construction, Ethiopia, colourful…). Admin → Photo library → "Collect photos" (10 topics per click, the free Unsplash limit is 50 searches per hour). New sites, added pages and Copy directly swap the kit's demo pictures for photos that match the business (header/footer, logos, icons and small images are left alone; option in the plan: "Photos for my business instead of the kit's demo pictures"). Unit-tested. **To verify:** collecting on the preview (needs an admin click; the test account is not an admin) and a generated site with library photos.
  - "More realistic T-shirts, phones…": the 8 mock-ups are redrawn like studio product photos (T-shirt on a hanger with folds and stitching, canvas tote, ceramic mug, cards and letterhead on a desk, phone with metal frame, social post, shop front with lightbox sign). The logo switches to its white/black version when the colour one would not show. Checked locally with 3 brands (`docs/brand-guide/mockups-realistic.png`). Real stock photos were not used: I can't see photos from the sandbox to place logos on them precisely, and a server tool to look at them was not allowed by the safety check.
  - Amharic and fonts that are not on Google Fonts (her choice: "Fonts"): bundled Noto Sans Ethiopic (free licence). Pages with Amharic letters get Amharic from Noto and English from the brand font, in the preview, the editor and on WordPress; English pages load nothing extra. The brand guide uses Ethiopic fallback fonts. Uploaded brand fonts now go to the website too ("Use for my website"), load in the preview/editor, and are sent to WordPress with the page: **connector 1.5.0** saves the font files in `uploads/siteforge-fonts` (older connectors still publish and show a note to update). New "Texts in" choice in the plan (English, Amharic, Afaan Oromo, Tigrinya, French, Arabic) for the AI writer. Verified on the preview (`scripts/e2e/preview-amharic.mjs` 7/7: no font on English pages, font on Amharic pages, browser loads it, editor canvas, language saved). Plugin font saving tested with PHP locally. **To verify:** a real WordPress publish with 1.5.0, AI text in Amharic (uses Gemini quota).

- **Status write-up and social import plan (9 Dec)**. Betel asked for: a clear write-up of what has been done; a plan for bringing a client's Instagram (photos and look), LinkedIn, TikTok and possibly Facebook into the website; and an application that isn't "slop".
  - New `docs/STATUS.md`: features with Verified / To verify, code health and an honest debt list. Measured: tsc clean, lint clean, 463 unit tests in 40 files, 55 API routes. Biggest files: `widgets.ts` 3,088 lines, `pipeline.ts` 1,016 lines (old; only `getPipelineProgress` still used).
  - New `docs/prd/06-social-import.md` (ROADMAP Phase 14). Platform facts were checked in Meta's, TikTok's and LinkedIn's developer docs:
    - Instagram's official API covers Business/Creator accounts only, and Business Discovery reads public professional accounts by @handle.
    - Personal accounts have only the data-export ZIP.
    - LinkedIn company data is not available to individuals.
    - TikTok needs app review.
  - Proposed: 14a, which needs no Meta setup (uploads plus the export ZIP opened in the browser so private messages never leave the computer, look analysis without AI, Use photos / colours / texts); then Instagram login, @handle import, and TikTok/LinkedIn/Facebook.
  - The existing connector already saves embedded images to the Media Library (Verified in plugin code), so no plugin update is needed for this.
  - Waiting for Betel's decisions (PRD section 9).

- **Phase 14a, social import: built, reviewed and fixed (9 Dec)**. New **Social** tab on each project. Plan and details: `docs/prd/06-social-import.md` (section "Built in 14a").
  - What it does:
    - Upload client photos, or open an Instagram "Download your information" ZIP in the browser. Private messages are never listed or uploaded, and split exports are read together.
    - The server re-encodes every photo into three sizes in R2, which drops EXIF and GPS.
    - The tab shows the look of the feed (light, warmth, colourfulness, mood, palette) and suggests brand colours.
    - Three separate buttons: Use photos on the site, Use colours (website + brand guide, with undo), Save profile details.
    - New sites use the ticked photos automatically, and in mix mode the plan prefers sections matching the feed's light/dark tone.
    - Photos reach previews, the editor and WordPress as embedded images (the connector already saves those to the Media Library).
  - Independent review: no security holes found (every route checks ownership; photo references can't reach another project). It found 10 defects; all are fixed, plus 3 of mine:
    - undo colours used to turn the site purple;
    - embedded photos could exceed the response size limit;
    - whole ZIP loaded into memory;
    - follower names could be read as the profile;
    - "Use photos" overwrote pictures the user added;
    - double image decode;
    - duplicates not ticked again, and empty imports kept;
    - files left behind when saving failed, and limits only checked in the browser;
    - unstable order and stale UI state;
    - Amharic in the app UI had no font;
    - the brand colour was picked by area alone.
  - Verified:
    - tsc, lint, 494 unit tests and `npm run build` pass;
    - `scripts/e2e/preview-social.mjs` passed 28/28 on the preview with a synthetic two-part export: import, look, details, duplicate handling, generation with the client's photos (12 embedded), Use photos (12 replaced), colours on the built site and undo back to exactly the kit's colours, editor canvas, delete, no page errors;
    - screenshots in `docs/social/`.
  - One earlier run of the same script stopped at step 7 (Social tab not found within 60 s, while a newer deployment was going live). The two runs after it passed. Cause not proven.
  - **To verify:**
    - a real Instagram export (Meta doesn't document the layout; the reader finds photos and texts by shape, not by file name);
    - a WordPress publish with the photos;
    - the template-demo picture check (`src/lib/photos/demo-hosts.ts`) on the full library: it scans section JSON inside the database. Speed on 147 MB not measured.
  - **Found, not caused by this work:** in this run the generator picked the "Coffeeine" kit, and its hero renders badly in the preview and the editor (`docs/social/social-site-generated.png`):
    - the business name goes into two overlapping headings (probably a decorative background heading);
    - a "Featured Image" post-widget placeholder stays;
    - one picture shows "Image unavailable" (the test blocks outside hosts, so this may only be the test).
    - Needs its own look (Phase 13 generation quality).
  - Looked into it (9 Dec, Verified in code and with a rebuilt Coffeeine page; two throwaway test projects, both deleted):
    - The cause is the fallback text fill used when AI is not used (`deterministicFill(..., { replaceAll: true })` in `src/lib/generator/fill.ts`). With no services in the profile, every heading after the first per section becomes the business name and every text the description.
    - That hits decorative "watermark" headings (absolutely positioned, see-through colour, e.g. Coffeeine's "COFFEEINE"), year headings ("1989", "1998") and second lines of a title, so big names overlap.
    - It also treats an option value of the animated-text widget ("underline-zigzag") as text, and turns a phone number into the description when the profile has no phone.
    - All browser tests generate with AI off (to save the Gemini quota), so their screenshots show this worst case. With AI the texts differ (not checked today).
    - Fixed 9 Dec (Betel: "work on your fixes as well"), see the next entry.

## 9 Dec 2026 — Double check of 14a against Betel's request and PRD 06; text fill fix; review fixes
Betel asked: "make sure that you have followed every step. And double check, please. And work on your fixes as well."

- **Checked against her request (Stated, 9 Dec) and PRD 06 step by step.** Gaps found and closed:
  1. PRD step 4 says each "use it" button has Undo. Only colours had it. Now "Use these photos" and "Save details" have Undo too (Verified on the preview).
  2. PRD step 1 has fields for LinkedIn/TikTok/Facebook text. Missing. Now: a paste box (about text, services from bullet lines, email, phone, website, profile links), read in the browser, shown as suggestions (Verified on the preview).
  3. PRD step 3 suggests services from captions. Missing. Now: "Read the captions with AI" (one AI request, only when clicked). Unit-tested; **To verify** live (not clicked in the browser test, to save the Gemini quota).
  4. PRD step 5: the feed's tone should steer kits and sections; only mixed sections used it. Now the kit choice uses it too, as a tie-break (unit-tested; **To verify** that kits' sections carry tone labels across the library).
  5. PRD step 4: square photos to galleries. Missing; now done (unit-tested).
  6. STATUS.md had no row for social import; added. PRD "Built in 14a" updated.
  - Still not built, as planned: Instagram login (14b), @handle import (14c), TikTok video links and Facebook Page login (14d).
- **Text fill without AI (the broken Coffeeine page)** — `src/lib/generator/fill.ts`, `slots.ts`, `widget-fields.ts`, `ai-fill.ts`:
  - decorative words (faint colour, or a single word laid over the design) get one short word and are not sent to AI;
  - years become "Year", prices "$0" (also "$29/mo"), counts stay; letter-less slots are not sent to AI;
  - the business name at most once per section, other headings get phrases for that kind of section;
  - services only in service sections; paragraphs take turns through the description's sentences (one or two each); with no description, a few true sentences from the facts;
  - buttons get "Learn more" / "Contact us"; badges get one word;
  - a template phone/email the user didn't give becomes "Add your phone number" / "Add your email address"; years, dates and opening hours are not taken for phone numbers;
  - option values ("underline-zigzag") and switches ("show_title: yes") are never text.
  - Verified: rebuilt the Coffeeine home page offline (before/after in `docs/social/no-ai-fill-kit-original.png`, `docs/social/no-ai-fill-after.png`) and on the preview (`docs/social/social-site-generated.png`): no overlapping names, phone shown, layout intact.
- **Independent review** (fresh reviewer, code only) found 10 issues in the new code; all fixed:
  - switches read as text; years/hours taken for phones; template paragraphs kept around a phone number; tone outweighing business fit in the kit choice; undo of details cutting long descriptions and service lists; undo of photos mixing a picture's url/id/alt (now per picture); paste reader taking "2010 - 2024" for the phone; services leaking into other sections; Undo lost after a second click (now a stack: each Undo takes back the newest action); positioned badges treated as decoration.
  - Hardening: links saved from the Social tab must be http(s); undo paths refuse `length`. The reviewer confirmed undo can't reach another project and can't pollute prototypes.
- Verified: tsc, lint, **522 unit tests**, `npm run build`; `scripts/e2e/preview-social.mjs` **34/34** on the preview (commit 6ca0acd): adds undo details, paste LinkedIn text → services/email/link saved, undo photos puts the page back exactly. Screenshots in `docs/social/`.
  - First run of the new script failed (17/18): it ran against the previous deployment. My "is it live?" check was wrong (the API answers 401 for any path when logged out, so old and new looked the same). Now I check the Vercel deployment state instead.
- To verify: a real Instagram export; WordPress publish with the photos; "Read the captions with AI" live; generation with AI on the fixed fill (AI replaces most texts anyway).

## 9 Dec 2026 — The plan is kept (Betel's report)
- Problem (Stated by Betel): after "Make a plan" and moving a kit, she went to the Social tab; back on Overview the plan and the kit choice were gone and had to be made again.
- Cause (Verified): the plan lived only in the Plan card's memory; switching tabs unmounts the card.
- Fix: the plan card's choices (mode, kit, URL, use photos), the plan itself and the page ticks are saved to the project (new column `Project.planDraft`, JSONB, checked with zod in `src/lib/generator/plan-draft.ts`; GET/PUT on `/api/projects/[id]/plan`, 100 KB cap, own projects only). Saved 0.6 s after each change and at once when leaving the tab. Coming back shows "Your plan from before is kept" with a "Discard this plan" button. After a successful generate the plan is cleared (the choices stay).
- Tokens (Verified from code): "Make a plan" with a kit chosen in the list uses no AI. "AI recommendation" uses one small AI request. So re-making a plan with a chosen kit cost nothing; with the AI recommendation it cost one request.
- Also fixed: when the kit is picked in the list, the plan no longer says "(AI was not available, so the kit was chosen by matching words)". That was wrong, because no AI is asked in that case (seen in the screenshot `docs/social/plan-kept.png`).
- Verified: tsc, lint, **524 unit tests**, `npm run build`; `scripts/e2e/preview-plan-draft.mjs` **9/9** on the preview (commit e5d3d21): plan made with a chosen kit, a page unticked, Social tab and back → plan, kit and ticks kept, "kept" note shown; reload → still kept; Discard → gone after reload. Rerun after the note fix (commit 65c7a46): 9/9, and the plan no longer shows the AI note.

## 10 Dec 2026 — Second website in a project; plain ZIP of photos
- Problem (Stated by Betel): after making another website, "preview" showed nothing new, and the Preview tab still showed the first website. She wasn't sure if it was replaced or not.
- Cause (Verified, reproduced on the preview): once a project had a website, the "Put the result in a new project" box was **ticked by default**, so the second website silently went into a new project ("… (Agenze)") and the open project kept the old one. After generating, there was no preview link.
- Fix: the box is gone. When the project already has a website, a visible choice appears: "Replace the website in this project" (default, still asks to confirm) or "Go into a new project, and keep this one as it is". The button says what will happen ("Generate and replace the current website" / "Generate into a new project"). Afterwards, "See the preview" opens the Preview tab (fresh); for a new project, "See the new website" opens that project's Preview tab, and the message says this project still shows the old one.
- Instagram photos the quick way (Betel's idea: a bulk downloader): the ZIP upload in the Social tab now also takes **any ZIP of photos** (not only Instagram's own export). It only uses those loose photos when the ZIP has no Instagram "media/" folder, and still never reads message photos. No direct link to InstaBulkDownloader: I couldn't open its site from here (the network doesn't allow it), and tools like it work by scraping Instagram, which breaks Instagram's terms, so the app shouldn't call one itself. Betel downloads the ZIP herself and uploads it. Such a ZIP has photos only, no captions or profile details (those still need Instagram's own export or the paste box).
- Verified: tsc, lint, **525 unit tests**, `npm run build`; e2e `scripts/e2e/preview-second-site.mjs` **11/11** on the preview (commit a1c7367): no choice for a first site; "See the preview" shows it; second site: choice shown with Replace chosen, asks first, preview changes; new project: message + link opens its Preview tab with the new site; a plain ZIP of 2 photos lists "Found 2 photos". Screenshots `docs/social/plan-replace-or-new.png`, `docs/social/social-plain-zip.png`. The screenshot showed the choice under the Generate button, so I moved it above the button; rerun on commit 05325a7: 11/11, choice now above the button.

## 10 Dec 2026 — Keeping work is the default
- Stated by Betel: "losing something should not be a default". When the project already has a website, the plan now defaults to "Go into a new project, and keep this one as it is"; "Replace" must be chosen (it says the current pages are lost, and still asks). A Replace choice is not remembered for next time. Added as a rule in CLAUDE.md.
- Checked the other destructive actions (Verified, grep of confirm()): remove page, delete import, delete project, copy layout, exact-copy publish all ask first; photos/details from Social have Undo. Missing: an undo for Replace itself (needs page versions), now in the architecture plan.

## 10 Dec 2026 — Two security fixes from the independent security review
- **Connector 1.5.1 (High, Verified):** exact-copy publishing copied files named in the site's CSS into `wp-content/uploads`. The type check looked at the whole URL, so `https://evil/x.php?a=.png` passed and was saved as a `.php` file (code execution on hosts that run PHP in uploads); SVG/HTML files could carry script. Now the extension comes from the path only, must be a font or PNG/JPG/GIF/WebP, and the first bytes must match; SVG stays remote. New harness `wordpress-plugin/tests/raw-assets-harness.php` (in CI): old code fails 5/6, new code passes 6/6. Plugin ZIP rebuilt. **Betel: install 1.5.1 instead of 1.5.0.**
- **Kit preview (Medium, Verified):** the templates page loaded kit previews with `allow-scripts allow-same-origin` and no CSP, so a script in a kit's HTML widget would have run with the app's login. Now `sandbox="allow-scripts"` plus a `Content-Security-Policy: sandbox` header on `/api/templates/preview`, like the project preview.
- Verified on the preview (commit eef4f9b): a kit preview in a `sandbox="allow-scripts"` frame renders (Avix home 01), the response carries the CSP sandbox header, no page errors. `scripts/e2e/preview-second-site.mjs` 13/13 on commit cd944b5 (keep-old-site default).
- Side finding (To verify): some templates (e.g. a Kingho footer) have stored sections without `elType`, so their rendered preview says "This template has no sections". Belongs to Phase 11 (library health).
- Database (Verified with SQL): RLS is on for all 17 tables with no policies, so the public anon key can't read any table; only the server (Prisma) can. The reviewer's "to verify" is closed.

## 10 Dec 2026 — Architecture and security review (approved 10 Dec: Phases A, B, C; Instagram = our own browser extension)
- Two independent reviews (security, structure), main claims checked by me. Written up with a phased plan and the Instagram options in `docs/ARCHITECTURE-REVIEW.md`.
- Proposed: Phase A "safe to share" (per-user limits, headers, Next patch, sign-up off, dead code, env check) before new features; Phase B sturdy base (Prisma Migrate, page versions with restore, home page into ProjectPage, route wrapper); Phase C durability (job table, split big components, CI e2e).
- Instagram: recommended official Business Discovery API first, then our own small browser extension; not server scraping.
- Open questions for Betel: see "Decisions for Betel" in that file.

## 10 Dec 2026 — Phase A "safe to share" (approved by Betel: "can you work on fixing all the problems that you listed?")
- **Daily limits per account (Verified):** new `UsageEvent` table (migration `20261210130000_usage_limits`, RLS on, applied to Supabase and recorded in `_prisma_migrations`). Rolling 24 h; defaults site 5, kit pages 30, AI 20, copies 3, photos 200, fonts 20, projects 50; admins exempt; change with `USAGE_LIMITS` / `MAX_PROJECTS_PER_USER` (Betel didn't pick numbers, so these are my defaults). A use is given back when the action fails on our side or didn't run (duplicate photo, AI unavailable, generation already running). Applied to generate, kit pages, AI plan, brand/copy/section AI, captions, copy + layout import, photo and font uploads, project create/duplicate. Real-Postgres test: 8 requests at once against a limit of 3 → exactly 3 pass (`npm run test:db`, also in CI). Settings → Account shows a "Daily limits" card.
- **Security headers (Verified locally with curl):** app pages DENY framing (X-Frame-Options + frame-ancestors 'none'), nosniff, Referrer-Policy, HSTS, Permissions-Policy, no X-Powered-By; /api may be framed by our own pages only (preview iframes).
- **Packages (Verified with npm audit):** Next 15.5.29 (security patch), sharp 0.35.6 as a direct dependency, dompurify 3.5.1, nanoid fixed; Vercel installs with `npm ci`. Left (To do in Phase B): zod 3 → 4 and @google/genai major upgrades (breaking changes), postcss inside Next (build time only), css-what/uuid (moderate, not reachable with our inputs).
- **Dead code removed (Verified, ~3,160 lines):** public `/api/asset` proxy (links never expired), legacy `/generator` page, `/api/generate`, old pipeline, business-miner, template-matcher, `/api/demo/render`, `apply-content` (could overwrite a site), React Query. The project page's Generate button now calls `/api/projects/:id/generate`.
- **One auth check everywhere (Verified):** the last routes that read the Supabase session directly now use `requireUser`, so the invite check applies to every API route. Unused `signUp` removed. **Betel: turn off "Allow new users to sign up" in Supabase → Authentication → Sign In / Providers** (the app is invite-only, but Supabase itself still accepts sign-ups).
- **Exact copy (Verified by unit tests):** publishing to WordPress now removes the original site's scripts, on… handlers, javascript: links, plugins and refresh redirects by default; a "Keep the original site's scripts" box opts back in. The in-app preview is unchanged (sandboxed).
- **Smaller fixes (Verified):** uploaded brand fonts must be in the project's own folder; project list returns only list fields (and now shows the live WordPress link, which never appeared because the field didn't exist); project details no longer load unused tables; environment variables are checked at start-up and logged by name (`src/lib/env.ts`); `.env.example` complete.
- **DNS rebinding closed (Verified):** `safeFetch` checks the address again when the connection opens. Test: a name mapped to 127.0.0.1 passed the first check (lying DNS), plain fetch read the local server, safeFetch refused (EUNSAFE).
- Checks: tsc, lint, 547 unit tests, 5 DB tests, build. On the preview (commit 97e91a1): new `scripts/e2e/preview-phase-a.mjs` 13/13 (headers, removed routes gone, slim list, blank page free, kit page counts 1, Settings card `docs/security/usage-card.png`, render framable by us only); `preview-second-site.mjs` 13/13 again (generate route change didn't break anything).
- Phase B started: index on `SocialMedia.sourceId` (Supabase advisor), migration `20261210150000_social_media_source_index`, applied and recorded.

## Decisions log
- 1 Dec 2026: keep the lighter architecture (one coding session, PRD per milestone, fresh reviewer once per milestone).
- 1 Dec 2026 (proposed): editor canvas = real renderer in an iframe with click-to-select via `data-id` + postMessage.

- 1 Dec 2026 (Stated, Betel's answers):
  - Build on `elementor-renderer-rebuild` (merge it into the working branch first).
  - URL copy = layout + style only; text and images replaced with AI or the user's own content.
  - Accounts: invite-only while testing; Betel is admin; admins listed by email in an environment setting.
  - OK to create one clearly named test account in Supabase for automated browser tests (password kept as a secret, never in code or chat).

- 9 Dec 2026 (Stated): besides "layout only", an exact copy mode for sites Betel owns or has a licence for; it lives apart from the kit editor.
- 9 Dec 2026 (Stated): brand guidelines: 10 original templates, one brand per project, output as slides and a share link.
- 9 Dec 2026 (Stated): app look "Graphite + deep blue"; photo library stores Unsplash links only (no copies of the files); fonts not on Google Fonts (English or Amharic) are uploaded once and used in the guideline and on the WordPress site.
- 9 Dec 2026 (Stated): social import: build 14a (photo upload + Instagram export ZIP, look analysis, use on site/brand) now; Instagram login for clients (14b) kept as a later option; Betel will set up an Instagram professional account + Facebook Page for @handle import (14c); photos embedded in previews for now (public R2 bucket later).

## Open questions for Betel
- Daily limit numbers: defaults in use (site 5, pages 30, AI 20, copies 3, photos 200, fonts 20, projects 50). Change any time with USAGE_LIMITS.
