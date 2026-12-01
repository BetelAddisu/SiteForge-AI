=== SiteForge Connector ===
Requires at least: 5.6
Tested up to: 6.7
Requires PHP: 7.4
Stable tag: 1.0.0
License: GPLv2 or later

Lets SiteForge AI publish Elementor pages to this site.

== Installation ==
1. In WordPress: Plugins → Add New → Upload Plugin → choose siteforge-connector.zip → Install → Activate.
2. Create a user for SiteForge with the Editor role, then Users → Profile → Application Passwords → add one named "SiteForge".
3. In SiteForge: Settings → WordPress → enter your site address, that username and the Application Password → Test connection.

== Notes ==
* All endpoints require a logged-in user who can edit pages. Nothing is public.
* Pages are published with the design baked in, so your site's own theme/kit settings are not changed.
* Optional: images used by the page can be copied into your Media Library on publish.
* Some hosts strip the login header. If "Test connection" says you are not logged in, add these two lines at the top of .htaccess:
  RewriteEngine On
  RewriteRule .* - [E=HTTP_AUTHORIZATION:%{HTTP:Authorization}]
