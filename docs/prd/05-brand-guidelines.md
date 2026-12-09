# PRD 05 — Brand guideline maker

Status: **built** (9 Dec 2026; browser test 16/16 on the preview). Approved with choices (9 Dec 2026): 10 original templates; one brand per project; output as a **slide deck** (16:9, present full screen, PDF of the slides) **and a share link**.

## Goal (Stated, Betel 9 Dec)
Pick one of 10 brand guideline templates, upload a logo, and get a complete brand guideline in the colours and fonts you choose. It includes logo versions (inverted, small), mock-ups (e.g. a T-shirt), and your own fonts if they aren't in the list. It goes hand in hand with the website: the same brand drives both.

## What exists today (Verified in code)
- Logo upload with colour extraction: `src/lib/brand/logo.ts` (`extractLogoColors`, `mix`, `validLogo`) and `src/components/brand/LogoPicker.tsx`. The logo is stored in `Project.logo` (data URL, up to about 650 KB).
- Brand colours: `Project.brandColors`. They are applied to the site by `apply-brand` (palette and literal colours, header logo).
- Fonts: `src/components/font/font-manager.tsx` (Google Fonts list, heading + body) in New Project.
- Project Overview card "Logo & brand colours": `src/components/project/BrandCard.tsx`.

## Templates
We make **10 original templates** ourselves. We don't copy files from Figma Community. Those are usually shared under a CC BY licence, which needs credit on every guideline, and they are Figma files that would have to be rebuilt by hand anyway. Our own templates have no licence questions and recolour and re-font automatically.

Each template is one layout style (cover, page grid, type treatment), and the content sections are the same in all:

1. Minimal (lots of white, thin lines)
2. Bold (big colour blocks, huge type)
3. Editorial (magazine-like, serif headings)
4. Corporate (structured, numbered sections)
5. Playful (rounded shapes, bright accents)
6. Luxury (dark background, gold/foil style accents, wide spacing)
7. Tech (grid, monospace labels, dark mode)
8. Organic (soft colours, natural shapes)
9. Monochrome (black and white with one accent)
10. Retro (warm tones, badge shapes)

## Sections of every guideline
1. Cover: logo, brand name, tagline, year.
2. About the brand: mission, values, tone of voice (typed in, or written by AI from the project details).
3. Logo
   - Main logo; inverted (white on the brand colour); black; white on a photo.
   - Small versions: favicon 16/32/48 px and an app icon, with a check that the logo is still readable when small.
   - Clear space and minimum size diagram.
   - "Don'ts": stretched, rotated, wrong colours, on a busy background, with a drop shadow.
4. Colours: main, secondary and accent, plus neutrals. HEX, RGB and CMYK values, tints (80/60/40/20 %), and contrast checks (which text colours are readable on which backgrounds).
5. Typography: heading and body font, a type scale (H1–H6, body, caption) and example text. Fonts come from Google Fonts or an **uploaded font file** (WOFF2, WOFF, TTF or OTF).
6. Mock-ups (our own drawings, logo and colours placed automatically): T-shirt, business card (front and back), letterhead, email signature, social media profile and post, phone app screen, shop sign, tote bag, mug.
7. Website: a screenshot-style preview of the project's home page in the brand. If the project has a site, the guideline links to it.

## How it works
- New tab on each project: **Brand**. It replaces the "Logo & brand colours" card, so logo, colours and fonts live in one place.
- Sidebar: "Brand guidelines" lists the guidelines of all projects.
- Steps:
  1. Choose a template (gallery with previews).
  2. Upload a logo (colours are suggested from it, as today).
  3. Choose the colours (from the logo, a preset, or your own).
  4. Choose the fonts (Google or upload).
  5. Optional texts (mission, values, tone; "Write with AI").
  6. See the guideline live and switch templates at any time without losing anything.
- **Downloads** (free, no paid services):
  - PDF of the whole guideline (made in the browser).
  - A ZIP "logo pack" with all logo versions as PNG (and SVG when the uploaded logo is SVG), favicons and the app icon.
  - Each mock-up as PNG.
- **One brand for site and guideline:**
  - "Use for my website" sends the colours, fonts and logo to the site (the existing apply-brand flow, extended with fonts).
  - Changing colours or fonts in the website plan updates the guideline too.

## Technical plan
- Data: new `Project.brand` JSON: template, colours, fonts (Google family, or uploaded file key), texts, logo variants settings. Uploaded fonts go to R2 (already used for kits), not the database (keeps Supabase egress low).
- Logo versions are made in the browser with `<canvas>` (inverted, mono, white, sizes) from the existing logo, so no server cost.
- Templates are React components that take the brand as input. The PDF is made by the browser's print-to-PDF with page-sized sections (A4 landscape).
- An uploaded font is used in the app through `@font-face` from a signed R2 link. Publishing uploaded fonts to WordPress is step 2 (the connector would need to host them).
- Tests: unit tests (colour maths, CMYK, contrast, tints, logo variants on sample pixels) plus a Playwright run that makes a guideline with each template, with screenshots, a PDF and a ZIP.

## Order of work
1. Brand data, Brand tab (logo, colours, fonts incl. upload), logo versions, "Use for my website".
2. Guideline sections plus the first 3 templates (Minimal, Bold, Corporate), PDF and logo-pack ZIP.
3. The other 7 templates, mock-ups, AI texts, sidebar list.

Estimate: 3 working sessions. I'll report after each step with a test link.

## Decisions (Betel, 9 Dec)
- 10 original templates.
- One brand per project.
- Shared "as a slide as well as a link": the guideline is a 16:9 slide deck (present full screen, download as PDF), plus a read-only share link. Note: vercel.app addresses are behind the Vercel login, so a client can only open the link once the app has its own domain (or the protection is turned off for production).
