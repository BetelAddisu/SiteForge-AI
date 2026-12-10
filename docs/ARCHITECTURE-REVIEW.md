# Architecture and security review — 10 Dec 2026

Two independent reviewers (one for security, one for structure) read the code. They saw only the code, not my opinions. I checked their main claims myself (database settings with SQL, the plugin bug with a test). Status tags: **Verified** = checked; **Reviewer** = from a review, not re-checked line by line.

## How it is built today

```
Browser (Next.js pages, React)
   │  fetch /api/...   (Supabase login cookie)
   ▼
Next.js route handlers on Vercel (63 routes, Stockholm)
   ├─ middleware: login + invite check on every page and API path ........ Verified
   ├─ lib/* : renderer, editor logic, generator, pages, brand, social, AI router
   ├─ Prisma ──► Supabase Postgres (one database for production AND previews)
   ├─ R2 (private bucket): template ZIPs, client photos, fonts
   ├─ AI: Gemini / Groq / OpenRouter / Cloudflare via lib/ai/router.ts
   └─ WordPress REST ──► SiteForge Connector plugin on the client's site
```

## Verdict

**Not slop yet, but drifting.** The core is solid and tested: the renderer, editor logic, pages, plan, AI router and social import (525 unit tests; CI runs types, lint, tests, PHP checks and the build). The risk is around that core:
- old layers that were never removed;
- route handlers that each do things their own way;
- a data model with no migration history;
- long jobs that run inside a single request or a browser loop.

All of this can be fixed step by step, without a rewrite.

## Security

### Done well (Reviewer, spot-checked)
- **No user can reach another user's data.** Every project route looks the project up by `id` and `userId`. Photos, pages and imports are also checked against their project.
- **Login fails closed.** It needs a confirmed email plus an invite or the allow-list. Admin rights come from the session.
- **Database (Verified with SQL).** Row-level security is on for all 17 tables with no policies, so the public key in the browser can't read any table.
- **Fetching user-given URLs is guarded** (`safeFetch`). Private IP ranges, odd ports and redirects are blocked; every redirect is checked again.
- **Untrusted HTML** (previews, copied sites) runs sandboxed in its own origin and can't reach the app's login.
- **WordPress passwords** are encrypted with AES-256-GCM. Signed links use a timing-safe compare.
- **Uploads** are checked by their first bytes, size and pixel count. Photo metadata is stripped. The R2 bucket is private.

### Fixed today (Verified)
| Was | Now |
|---|---|
| **High:** exact-copy publishing could save a `.php` file in the client's WordPress uploads from a crafted CSS link (`x.php?a=.png`). | Connector **1.5.1**: only fonts and PNG/JPG/GIF/WebP whose first bytes match are saved. A PHP test in CI shows the old code failing and the new code passing. |
| **Medium:** kit previews ran kit scripts with the app's login. | They are sandboxed like the project preview. |

### Still open, in order
| Severity | Problem | Fix |
|---|---|---|
| **Must fix before sharing** | **No usage limits.** One friend, or a stolen login, can use up the shared Gemini quota and the free tiers of Vercel and Supabase. | Per-user daily limits on AI, generation, copying and uploads; a cap on projects per user. The `AIUsage` table already exists for this. |
| Medium | No security headers on the app (protection against being framed, a basic CSP, nosniff). | One `headers()` block in `next.config.js`. |
| Medium | Next.js 15.5.20 has published advisories. | Patch update to the latest 15.5.x. |
| Medium | An exact copy republishes the copied site's own scripts on the client's WordPress. This is by design, but those scripts run when a logged-in admin visits. | Remove scripts by default; keep them only when you tick a box. |
| Low | The old `/api/asset` proxy is public, its links never expire, and nothing uses it any more. | Delete it. |
| Low | The public sign-up page still creates Supabase users, even though they can't get in. | Turn off sign-up in Supabase and remove the page. |
| Low | Password leak check (HaveIBeenPwned) is off. | Supabase setting. To verify: it may need a paid plan. |
| Low | DNS rebinding in `safeFetch` (the address is checked, then looked up again). | Pin the checked IP. |
| Low | A brand font key isn't tied to its project. | Require the `brand-fonts/<projectId>/` prefix. |

## Architecture: the 8 problems that matter

1. **Database changes have no history, and previews share the production database (Verified).** Columns are added by hand, so a branch's change is live before merge. *Fix:* turn on Prisma Migrate (record the current schema as the baseline), commit every change as SQL, add a CI check that the database matches, and only make additive changes while previews share the database.
2. **One website is stored in three places.** The home page is in `Project.elementorData`, the header and footer in `siteParts`, the other pages in `ProjectPage`. Exact copy is a fourth. Several routes write the home page around the page store. *Fix:* the home page becomes a `ProjectPage` row, and the page store is the only writer. Also one zod schema per JSON column.
3. **Replace can't be undone.** This is the root of today's issue. *Fix:* **page versions.** Every replace, generate or copy first saves the old pages as a version, and you can restore it. Then "Replace" is safe too.
4. **Long jobs run in the browser.** A multi-page site is built by the browser calling the server page by page. A closed tab or a timeout leaves a half-built site. *Fix:* a `Job` table. The server runs the steps, each step can safely be repeated, and the page shows progress. No paid queue needed.
5. **Dead and duplicate code** (about 2,500 lines). The old pipeline, a legacy generator page, a third generate route, an unused "save content" flow that could overwrite the home page, an unused demo route, a duplicate validator, and React Query installed but unused. *Fix:* one deletion pass.
6. **Routes are inconsistent (Verified roughly).** About half of the routes that read a body don't check it with a schema. There are two ways of checking login and three error formats. *Fix:* one `route()` wrapper that checks login, checks project ownership, validates the input, and gives one error format and one place for logs.
7. **Huge client components.** The project page has 24 pieces of state and 7 tabs in one file; there are 74 raw `fetch` calls; there's no shared error display. *Fix:* one component per tab, a small typed API client, and hooks for the flows.
8. **Little visibility.** No error reporting. Settings aren't checked at startup (`.env.example` lists 11 of 19 variables). Browser tests aren't in CI. *Fix:* `env.ts` with zod, the free error-reporting tier or Vercel logs, and one CI job that runs the smoke test against the preview.

Also: the WordPress connection is one per user, not one per client site. The list endpoint sends every project with all its data, which costs Supabase egress. Four database tables are unused. The logo is stored as a 650 KB text value in the database.

## Proposed plan (each phase reviewed and tested before the next)

**Phase A — safe to share (about 1 week)**
- per-user limits;
- security headers;
- Next.js patch;
- sign-up off;
- delete `/api/asset` and the dead code;
- `env.ts` and a complete `.env.example`;
- the list endpoint sends only what the list needs.

**Phase B — a sturdy base (1–2 weeks)**
- Prisma Migrate baseline and a CI drift check;
- **page versions with restore**;
- the home page into `ProjectPage`;
- the `route()` wrapper on the project, editor and page routes first;
- zod schemas for the JSON columns;
- WordPress connection per project.

**Phase C — durability and clean UI (1–2 weeks)**
- the `Job` table for generation and copying (progress, resume);
- split the project page, PlanCard and the editor;
- shared API client;
- route tests on a throwaway database;
- the smoke test in CI;
- error reporting.

New features wait until Phase A is done. Phase B goes alongside the Instagram feature.

## Instagram photos without paying for a downloader

The goal: type the client's @handle and get their photos (and captions) into the Social tab, for free.

| Option | How | Good | Bad |
|---|---|---|---|
| **A. Our server scrapes the public profile** (what such sites do) | Our server calls Instagram's internal web endpoints. | Nothing to install. | Instagram blocks cloud servers (Vercel) quickly. Without a login you get only the latest ~12 posts; more needs an Instagram login cookie, which risks that account. It's against Instagram's terms and breaks whenever they change something. With friends using it, the risk is shared. |
| **B. A small browser extension of our own** | You open the client's profile on instagram.com in your own browser and click "Send to SiteForge". The extension reads the posts you can see (scrolling loads more) and sends the photos and captions to the project. | Free. Works for any public account, personal ones too. Gets captions. It runs as you, from your connection, at human speed, so there's nothing on our server for Instagram to block. | Has to be installed (one click for you and friends, as an unpacked extension or later the Chrome Web Store). Needs updating when Instagram changes its page. Automated collection is still a grey area in Instagram's terms, though low-risk at this speed. |
| **C. Instagram's official API, "Business Discovery"** (the 14c plan) | With your own Instagram professional account and Facebook Page, plus a free Meta app, the app asks the official API for any business or creator account's public posts by @handle. | Free, official and stable. No scraping. Meant for exactly this. | Only business/creator accounts (most client businesses are). Needs the Meta setup you planned. Rate limits are generous for our use. (To verify: works in development mode without app review.) |

**My recommendation: C first, B for the rest.** C is the sturdy, legitimate route and fits "well thought out". It covers most business clients and needs the setup you already said you'd do. B covers personal accounts and the cases where C can't. I advise against A: it would be the least reliable and the most likely to get blocked, and it puts your accounts at risk once friends use it. The ZIP upload stays as the always-works fallback.

## Decisions for Betel
1. Approve the order: Phase A before new features?
2. Instagram: C, then B (recommended)? Or B first, since it needs no Meta setup?
3. Usage limits before sharing: what feels right per friend per day? (Suggestion: 5 AI generations, 20 AI text requests, 3 site copies, 200 photos.)
