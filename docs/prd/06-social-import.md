# PRD 06: Social import (Instagram first, then TikTok, LinkedIn, Facebook)

Status: **14a built** (9 Dec 2026), waiting for Betel's check on the preview. Betel's answers to section 9: (1) client Instagram login later, keep the option; (2) yes, she will set up her professional account + Facebook Page for @handle import; (3) start with 14a; (4) embed photos in previews now, public bucket later.

## 1. Goal (Stated, Betel 9 Dec)
> "Extract information, pictures from their Instagram, their LinkedIn, their TikTok… For Instagram, I basically want to bring the picture, the aesthetics back to the website that they want, because that's usually what they ask. … Facebook replicated … as an idea."

In practice, a client's social accounts should feed three things, so Betel stops copying photos and colours by hand:
1. **Photos.** The client's own pictures replace the kit's demo photos on the website, the right picture in the right place.
2. **Look.** The colours, light and mood of their feed become the website's brand colours and section style, and a starting point for the brand guide.
3. **Facts.** Name, bio, website, contact details and what they sell become the project's business details, which the AI then writes from.

It must be dependable and easy to maintain: no scraping that breaks every month, no paid tools, no client data kept longer than needed.

## 2. How we can get the data (Verified from the platforms' own docs, 9 Dec 2026)

| Platform | Official way | What it needs | Fits us? |
|---|---|---|---|
| Instagram, client logs in | "Instagram API with Instagram Login" (graph.instagram.com, scope `instagram_business_basic`): profile, bio, website, latest posts with image links and captions | Client has a **Business or Creator** account (not personal). Betel creates a free Meta developer app. While the app is in *Development* mode, only accounts Betel adds as testers can log in. For any client without that step, Meta **App Review** plus business verification is needed. | Good, after setup. |
| Instagram, type a @handle | "Business Discovery": read another professional account's public profile and posts | Betel's own Instagram professional account linked to a Facebook Page, logged in through "Facebook Login for Business". Doesn't work for age-restricted accounts, and some reels are left out. Whether it works in Development mode for accounts without a role is **To verify**. | Most convenient for Betel's workflow (no client login), if Meta allows it. |
| Instagram, personal accounts | No API. The client can download their data ("Download your information" in Accounts Center → JSON) and send Betel the ZIP. | Nothing from Meta. The ZIP's exact folder layout is **To verify** with a real export, so the reader must be tolerant. | Works for everyone today. |
| TikTok | Login Kit + Display API (`user.info.basic`, `video.list`) | App review with a demo video, and each client logs in | Later. For now, the public oEmbed link (`tiktok.com/oembed?url=<video>`) gives a video's cover picture and author name. That it works without a key is **To verify** live. |
| LinkedIn | Company page data needs the Community Management API | A registered company with a verified website. Not granted to individuals. | No. Use pasted text, logo and banner upload instead. |
| Facebook Page | Graph API with a Page token (`pages_show_list`, `pages_read_engagement`) through the same Meta app | The client is an admin of the Page and logs in. App Review for non-testers. | Later (same app as Instagram). |
| Any platform | Upload photos or screenshots by hand | Nothing | Always there as the fallback. |

Not used: scraping services (Apify and others). They are paid, against the platforms' terms, and break without warning.

## 3. User flow (Project → new "Social" tab)

1. **Add a source.** Four buttons:
   - "Connect Instagram" (client logs in, needs decision 9.1);
   - "Import @handle" (Business Discovery, needs decision 9.2);
   - "Upload an Instagram export (ZIP)";
   - "Upload photos".

   Plus fields for the TikTok video links and LinkedIn/Facebook text (bio, about, services).
2. **Rights check.** One tick: "The client agreed that their photos and texts are used for their website." It is stored with a date, as in Exact copy.
3. **Review.** A grid of the photos, each with a tick (all ticked by default, with the newest first), plus the look that was found:
   - a palette of 5 colours;
   - light/dark;
   - warm/cool;
   - vivid/muted;
   - a mood name such as "bright and airy" or "dark and moody";
   - suggested texts (bio, services from captions, website, phone, email).
4. **Use it.** Three separate buttons, each with Undo:
   - **Use photos on my site:** the client's photos replace demo photos. Wide photos go to heroes and banners, portraits to about/team, squares to galleries. Logos, icons, header and footer are left alone, the same rules as the photo library.
   - **Use the colours:** the palette goes into the brand (primary, secondary, accent, with the existing contrast checks) and then into the site through the existing "Apply to my site".
   - **Use the texts:** the suggestions fill empty business details. Nothing the user typed is overwritten without asking.
5. The plan ("Plan my website") also uses the look: when choosing kits and sections, it prefers ones whose tone (light, dark, photo) fits the feed. Sections already carry these labels (Phase 11 labels).

## 4. Architecture

```
src/lib/social/
  types.ts            ImportedProfile, ImportedMedia, Aesthetic (platform-neutral)
  sources/
    instagram-export.ts   reads an export (in the browser), returns profile + media list
    instagram-api.ts      Instagram Login + Business Discovery client (fetch injected)
    tiktok-oembed.ts      cover picture + author from a video link
  images.ts           server: check real image type, fix rotation, remove EXIF/GPS, resize, re-encode (sharp)
  aesthetic.ts        pure colour maths: dominant colours, lightness, contrast, warmth, mood
  placement.ts        which photo goes where (aspect, role, quality); reuses photos/replace.ts
  apply.ts            photos → tree, palette → brand, profile → business details (pure)
  store.ts            database access
src/app/api/projects/[id]/social/…   upload, list, select, apply, delete
src/app/api/social/instagram/…       OAuth start + callback (decision 9.1)
src/components/social/               Social tab, review grid, palette card
```

Main design choices and why:

- **The export ZIP is opened in the browser, never uploaded.** An Instagram export also contains private messages, contacts and searches. The browser reads it (JSZip, already a dependency), shows only the photos, and uploads only the photos the user ticks, one by one, downsized to at most 1,600 px. This also avoids Vercel's 4.5 MB request limit and big server memory use.
- **The server never trusts what it receives.** Every photo is checked by its real bytes (not its name), re-encoded with sharp (already installed), stripped of EXIF and GPS data, and limited in size. Hard limits: 60 photos per source, 8 MB per photo before downsizing, 20 MB per request.
- **Photos are stored in R2 under the project** (`social/<projectId>/<sha256>.webp`), de-duplicated by hash. The page stores a stable reference, `siteforge-media:<id>`, not a temporary link. Instagram's own image links expire, which is why we copy the photo once.
- **One place resolves those references** (`resolveMedia(elements, resolver)`), used by the preview, the editor and publishing. How a photo is delivered can then change (decision 9.4) without touching the editor or generator code. On publish, photos are sent embedded, and the existing connector already saves embedded images to the WordPress Media Library and skips duplicates. **No plugin update is needed.**
- **No social login tokens are kept.** The Instagram login is used once to import and then thrown away. "Refresh" means logging in again. Storing nothing means nothing can leak. Business Discovery is the exception: it needs Betel's own token, stored encrypted with the existing `ENCRYPTION_KEY` code and renewed before its 60 days run out.
- **Platform code is separate from the rest.** Each source turns its data into the same `ImportedProfile` + `ImportedMedia` shape. The colour analysis, photo placement and "use it" steps don't know where a photo came from, so adding Facebook or TikTok later is one new file in `sources/`.
- **Look analysis is plain maths, no AI** (no quota, same result every time, testable):
  - pixels are converted to the Lab colour space;
  - colours are grouped with a k-means that always starts the same way;
  - lightness, contrast, colourfulness and warmth are averaged over the feed.

  Mood names come from simple, documented thresholds. AI is used only to read captions for services and tone (one request per import, through the router).

## 5. Data model (new tables)

```prisma
model SocialSource {
  id          String   @id @default(cuid())
  projectId   String
  platform    String   // instagram | tiktok | linkedin | facebook | upload
  method      String   // export | login | discovery | oembed | manual
  handle      String?
  profile     Json?    // name, bio, website, contact (as imported)
  rightsConfirmedAt DateTime
  createdAt   DateTime @default(now())
  media       SocialMedia[]
  project     Project  @relation(fields: [projectId], references: [id], onDelete: Cascade)
  @@index([projectId])
}

model SocialMedia {
  id        String   @id @default(cuid())
  sourceId  String
  projectId String
  keyBase   String   // R2 key without size: social/<projectId>/<sha256> (+ -full.jpg, -preview.webp, -thumb.webp)
  sha256    String
  width     Int
  height    Int
  caption   String?
  takenAt   DateTime?
  permalink String?
  colors    Json     // dominant colours of this photo
  stats     Json     // lightness, contrast, colourfulness, warmth
  selected  Boolean  @default(true)
  position  Int      @default(0)
  createdAt DateTime @default(now())
  source    SocialSource @relation(fields: [sourceId], references: [id], onDelete: Cascade)
  @@unique([projectId, sha256])
  @@index([projectId])
}
```

Deleting a project deletes its sources and photo rows. A cleanup step deletes the R2 files too. RLS is on, as for `StockPhoto`.

### Built in 14a, and how it differs from this plan (9 Dec)
- **The look is computed, not stored.** It is worked out from the ticked photos each time, so ticking or unticking changes it at once. The `aesthetic` column was dropped. Each photo stores its own colours and measurements.
- **Each of the three buttons has Undo** (added 9 Dec after checking 14a against this plan):
  - "Undo colours" puts back a snapshot of the brand colours and the guide's own colours, on the site and in the guide, in one transaction (a site with no brand colours goes back to exactly the kit's colours).
  - "Undo" for photos puts back only the picture values that "Use these photos" changed (link, id, alt), and only where they are still unchanged: a picture edited or moved since is kept. The changes are held in the page until it is reloaded; there is no page history yet (ROADMAP "Later").
  - "Undo saved details" puts back the earlier value of each saved field, unless it was edited since.
- **"Use these photos" is careful by default.** It replaces template demo pictures (their web hosts are looked up in the template library, inside the database), stock photos, placeholders and photos from an earlier import. Pictures Betel added herself or copied from a website stay, unless she ticks "Also replace pictures I added myself or copied from a website".
- **The export is never loaded whole.** zip.js reads only the ZIP's directory (at the end of the file), then the small JSON files, then each ticked photo when it is uploaded. Exports that Instagram splits into several ZIPs are chosen together. Profile fields come only from the export's `personal_information` / `profile_information` files (follower and search files have the same shape).
- **Photos are processed once.** The header is checked first (at most 25 megapixels, at least 200 px a side), then one decode makes all three sizes. The same photo again is not stored twice: it is ticked again. An import that adds nothing new is removed.
- **Embedded photo budget.** Previews embed up to about 2.5 MB of photos (counted as encoded text, once per use); WordPress publishes get full-size photos up to about 3 MB, then the smaller size, about 4.5 MB in all. Photos past the budget show as a grey box in the preview.
- **Captions are read by AI only on request.** Bio, website, phone, email and the Instagram link come from the profile without AI. "Read the captions with AI" (one request, only when clicked) suggests services and a short about text from the ticked photos' captions; the captions are cleaned (no hashtags, mentions, links) and treated as data, and the answer is filtered (no links, emails, long numbers). Tone is not read yet.
- **Text from LinkedIn, TikTok or Facebook is pasted.** Their APIs are closed to us (section 2), so the Social tab has a box for the "About"/bio text and the profile link. The browser picks out the about text, services (lines starting with a dash or bullet), email, phone, website and social links; they show as suggestions, ticked and saved like the Instagram profile. Services and TikTok/LinkedIn/Facebook links are new business-detail fields. TikTok video links (oEmbed) stay in 14d.
- **Galleries take square photos** (near-square, 4:5 to 5:4); wide spots take landscape photos, image boxes portrait ones.
- **The plan uses the feed's tone for the kit too**, not only for mixed sections: a kit whose home page sections are clearly light (or dark) ranks a little higher when the ticked photos are, and the AI that picks the kit is told which kits match. Whether every kit's sections carry a tone label is **To verify** (kits without labels are simply not affected).
- **Limits:** 120 photos and 12 imports per project; 60 photos per import (also enforced on the server); the export picker ticks the 30 newest posts.

## 6. Phases

| Step | What | Needs from Betel |
|---|---|---|
| **14a** | Foundation + uploads: tables, R2 storage, image checks, look analysis, "Upload photos", "Upload an Instagram export", review grid, Use photos / colours / texts, plan prefers matching tone, publish | Nothing (can start right after approval) |
| 14b | "Connect Instagram" (client logs in) | Meta developer app (free), app ID + secret as Vercel secrets, client accounts added as testers |
| 14c | "Import @handle" (Business Discovery) | Her Instagram professional account linked to a Facebook Page. Then we check that Meta allows it. |
| 14d | TikTok links (oEmbed), LinkedIn/Facebook text and images, Facebook Page login (same Meta app) | For Facebook Page login: the same Meta app |
| Later | "Instagram feed" gallery section on the website; App Review so any client can log in | App Review is Betel's application to Meta |

## 7. Quality plan

- **Tests first for the pure parts:**
  - export reader (with ZIPs built in the test from generated images, no real client data in the repo);
  - colour analysis (known colour fields → known palette and mood);
  - placement (wide → hero, portrait → about, logos untouched);
  - `resolveMedia`;
  - API client (recorded responses, fetch injected);
  - limits (too many files, fake images, ZIP bombs refused).
- **Browser test on the preview** (`scripts/e2e/preview-social.mjs`):
  1. upload a synthetic export ZIP;
  2. review;
  3. apply;
  4. check the photos in the preview and editor, and the palette in the brand;
  5. take screenshots in light and dark mode.
- **Types at the edges:** zod checks every API input. Each source returns typed errors ("not a business account", "export has no photos", "token expired") that the UI shows in plain words.
- **No new paid services.** R2, sharp and JSZip are already in use. The AI uses one request per import.
- **A fresh code review** by a separate reviewer once 14a is built, then fixes, then Betel's check on the preview. Merge only on Betel's word.

## 8. Risks

- Meta changes scopes and rules often (scope names changed in January 2025). The API code is in one file, and uploads keep working whatever Meta does.
- Export layout may change. The reader looks for image files and any JSON with captions/timestamps, rather than one fixed path.
- Privacy: client photos are personal data. We keep only ticked photos, strip location data, store no tokens, and delete them with the project.
- Copyright: photos are the client's. The rights tick records the client's agreement.

## 9. Decisions for Betel

1. **Instagram login for clients (14b):** can you create a free Meta developer app now (Development mode, clients added as testers), or should we wait until App Review is worth it?
2. **Business Discovery (14c):** do you have, or are you willing to set up, an Instagram professional account linked to a Facebook Page? That is what lets you type a client's @handle without them logging in.
3. **Start with 14a** (uploads + export ZIP + look analysis + use on site/brand), which needs nothing from Meta? (Recommended.)
4. **How photos reach previews:** (a) embed them in the preview page (works now, with heavier previews and about 12 photos per page at most), or (b) a free public R2 bucket only for website photos (a 2-minute switch in Cloudflare) that makes previews lighter and faster. Recommended: (a) now, (b) later when you have time.
