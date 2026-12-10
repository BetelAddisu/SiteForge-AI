=== SiteForge Connector ===
Requires at least: 5.6
Tested up to: 6.7
Requires PHP: 7.4
Stable tag: 1.5.1
License: GPLv2 or later

Lets SiteForge AI publish Elementor pages to this site.

== Changelog ==
= 1.5.1 =
* Security: files copied from a site's CSS (exact copy) are saved only as fonts and PNG/JPG/GIF/WebP whose bytes match the type; SVG and anything else stay remote. Before, a crafted address could save a .php file in uploads.
= 1.5.0 =
* Fonts: uploaded brand fonts and the Amharic (Ethiopic) font are saved in the site and used on SiteForge pages.

= 1.4.1 =
* "Send as draft" keeps pages that are already live online.

= 1.4.0 =
* Exact-copy pages: full pages shown as captured (own CSS/JS), stylesheets and fonts copied into the site, forms connected.

= 1.3.0 =
* Logos and other images embedded by SiteForge are saved to the Media Library on publish.

= 1.2.2 =
* Fix: re-sent pages could keep showing the old version (Elementor element cache, LiteSpeed and other page caches are now cleared for that page).

= 1.2.1 =
* Fix: forms sent to the wrong address (said "Sorry, something went wrong").
* Pages keep the template kit's colours, fonts and theme styles instead of taking the site's own kit look.

= 1.2.0 =
* Multi-page sites: SiteForge keeps a menu per project; pages with their own header use the Elementor Canvas template.
= 1.1.0 =
* Working contact, booking-request and newsletter forms.

== Installation ==
1. In WordPress: Plugins → Add New → Upload Plugin → choose siteforge-connector.zip → Install → Activate.
2. Create a user for SiteForge with the Editor role, then Users → Profile → Application Passwords → add one named "SiteForge".
3. In SiteForge: Settings → WordPress → enter your site address, that username and the Application Password → Test connection.

== Notes ==
* All REST endpoints require a logged-in user who can edit pages.
* Working forms (1.1): the [siteforge_form type="contact|booking|newsletter"] shortcode. Messages are saved under "SiteForge messages" in wp-admin and emailed to the address SiteForge set for the page (else the site admin email). This is the only public entry point: spam-protected (hidden field, minimum fill time, 5 per 10 minutes per visitor), and visitors can never choose the recipient.
* If form emails don't arrive, install an SMTP plugin (e.g. WP Mail SMTP); messages are saved either way.
* Pages are published with the design baked in, so your site's own theme/kit settings are not changed.
* Optional: images used by the page can be copied into your Media Library on publish.
* Some hosts strip the login header. If "Test connection" says you are not logged in, add these two lines at the top of .htaccess:
  RewriteEngine On
  RewriteRule .* - [E=HTTP_AUTHORIZATION:%{HTTP:Authorization}]
