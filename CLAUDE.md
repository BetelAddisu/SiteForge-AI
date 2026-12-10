# Project: SiteForge AI
Purpose: a tool for website editors (Betel first, then others) to build sites from Elementor template kits — mix sections from different kits, copy a real website's layout from its URL, fill it with AI content, edit visually, publish to WordPress.
Stack (verified from code): Next.js 15 App Router + TypeScript, Tailwind + shadcn/ui, Supabase Auth, Prisma on Supabase Postgres (project "SiteForge-AI", eu-north-1), Cloudflare R2 for template ZIPs, Google Gemini via @google/genai (Groq optional via AI_PROVIDER), Vitest.
Run / Build / Test: `npm ci` · `npm run dev` · `npm run build` · `npx tsc --noEmit` · `npm test` · `npm run lint` · `npm run test:phase0`
Deploy: Vercel project `site-forge-ai` (team beteladdisu09-5700s-projects). Merge to main → production (site-forge-ai-vert.vercel.app); every branch gets a preview. vercel.app URLs are behind Vercel login (SSO protection).

Key code:
- Editor UI: `src/components/editor/ElementorEditor.tsx` (+ `fields.tsx`; logic in `src/lib/editor/`: tree, history, widget-fields, bridge, live-patch), page `src/app/(dashboard)/projects/[id]/editor/page.tsx`, API `src/app/api/projects/[id]/editor/route.ts`
- Real renderer (Elementor JSON → HTML, emits `data-id` per element): `src/lib/preview/render.ts`
- Multi-page: `src/lib/pages/` (site.ts pure, store.ts DB, publish.ts menus); forms: `src/lib/forms/siteforge-form.ts` + plugin `forms.php`; motion: `src/lib/preview/engine/motion.ts`; AI: `src/lib/ai/router.ts`
- Generation: `src/lib/generator/v2.ts` (+ slots, fill, ai-fill, kit-style); library import `src/lib/library/`; copy-a-layout `src/lib/url-import/`; exact copy `src/lib/snapshot/` (capture, apply edits, signed asset proxy `/api/asset`) + editor `src/components/copy/CopyEditor.tsx` + plugin `raw-pages.php`; brand guidelines `src/lib/brand/` (guide.ts, logo-variants.ts, server.ts) + `src/components/brand/` (BrandStudio, deck/) + public `/share/brand/[token]`; photo library `src/lib/photos/` (Unsplash links in `StockPhoto`, admin collect); website fonts `src/lib/fonts/` (Amharic/Noto Sans Ethiopic in `public/fonts`, uploaded brand fonts, sent to WordPress); social import (Phase 14a) `src/lib/social/` (aesthetic.ts look + colours, sources/instagram-export.ts zip.js reader in the browser, images.ts sharp, store.ts DB/R2 + embedding, service.ts use cases; photos referenced as `siteforge-media:<id>`) + `src/components/social/` (Social tab) + routes `/api/projects/[id]/social/*`; WordPress `src/lib/wordpress/client.ts` + plugin `wordpress-plugin/siteforge-connector/`. Old `pipeline.ts` is no longer called by the generate routes.
- Local sample kits: `templates/` (4 kits); the full library (~100+ kits) lives in R2.

Rules:
- Never invent facts about the code. Read it first. Tag claims Verified / To verify in PROGRESS.md.
- Show a plan (docs/ROADMAP.md, PRD in docs/prd/) and wait for Betel's approval before big changes. Ask before building when unsure.
- Update PROGRESS.md after every task. Maximum 3 attempts at one problem, then ask.
- Test like Betel can't: unit tests + real browser (Playwright) + screenshots before reporting done. Merge only when Betel says so.
- Losing work is never the default (Stated by Betel, 10 Dec 2026): any action that replaces or deletes something defaults to the option that keeps it, says what will be lost, and asks first.
- No paid services before the grant. Never paste secrets in chat.
- Playwright in the cloud sandbox: launch with `executablePath: '/opt/pw-browsers/chromium'` (project pins its own Playwright version).

Secrets (names only, see .env.example): NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY, DATABASE_URL, DIRECT_URL, R2_ENDPOINT, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET_NAME, GEMINI_API_KEY, AI_PROVIDER, GroqAPI (or GROQ_API_KEY), OpenRouter, CloudflareWorkersAI (+ R2_ACCOUNT_ID as the Cloudflare account) — AI router in `src/lib/ai/router.ts`, UNSPLASH_ACCESS_KEY, NEXT_PUBLIC_APP_URL, APP_URL, ENCRYPTION_KEY (WordPress passwords).

Testing logged-in: `scripts/e2e/preview-smoke.mjs` (needs a Vercel share link + local test-account file; see PROGRESS.md). Mind free tiers (Supabase egress): keep automated runs small.
Current status: Phases 1–10, 12, 13 merged to main (PR #25, approved by Betel 2 Dec 2026) (7 AI router, 8 motion, 9 forms, 10 multi-page, 12 drag and drop, 13 plan/mix/design check; see PROGRESS.md). Next: 11 library at scale. Connector plugin is 1.5.1 (fonts; 1.5.1 security fix for exact-copy assets). Vercel functions run in arn1 (Stockholm, next to the database). Phase 5 live WordPress test waits on Betel's .htaccess + plugin install. Gemini free tier ≈ 20 requests/day: test generation sparingly.
