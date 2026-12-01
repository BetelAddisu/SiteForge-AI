# PRD 04 — Dynamic sites (Phases 7–13)

Betel, 1 Dec 2026: "Dynamic in terms of having a database, having multiple pages as well, working features… sending email, booking, contact… from A to D." Claude chooses the order.

## What "dynamic" means here (a–d)
- a. **Multiple pages** with a shared header/footer and a real menu (Phase 10).
- b. **A database behind the site**: form submissions and bookings are stored (Phase 9).
- c. **Working features**: contact form sends email, booking requests, newsletter sign-up (Phase 9).
- d. **Movement**: animations, sliders, counters, sticky header (Phase 8).

## Key decision: where the database lives
The published site runs on the customer's WordPress, not on SiteForge. So forms post to the **SiteForge Connector plugin** on that WordPress: it stores each submission in WordPress's own database (a private "SiteForge submission" post type) and emails the site owner with `wp_mail`. Reasons: works even when SiteForge is offline, no extra paid service, no cross-site calls to our Vercel app, the data stays with the site owner. Elementor's own Form widget needs Elementor Pro; ours works with free Elementor (shortcode `[siteforge_form]`).
SiteForge reads submissions back through the plugin's REST route (logged in with the Application Password) to show them in the project.
Email deliverability depends on the host's mail setup; the plugin works with any SMTP plugin.

## AI router (Phase 7)
Providers, in order: Gemini → Groq → Cloudflare Workers AI → OpenRouter (free models). A provider that returns 429/quota is skipped for the rest of the day on that server. Key names accepted: `GEMINI_API_KEY`; `GROQ_API_KEY` or `GroqAPI`; `CLOUDFLARE_API_TOKEN` or `CloudflareWorkersAI` (+ account id from `CLOUDFLARE_ACCOUNT_ID` or `R2_ACCOUNT_ID`); `OPENROUTER_API_KEY` or `OpenRouter`.

## Out of scope for now
Payments, user accounts on the published site, a full CMS for blog posts.
