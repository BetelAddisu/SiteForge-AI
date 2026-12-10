import { describe, it, expect } from 'vitest';
import { capture } from './capture';
import { applyEdits } from './apply';

const page = `<!doctype html><html><head><title>Ingenioso – Home</title><base href="/demo/">
<link rel="stylesheet" href="wp-content/themes/x/style.css"><style>.hero{background:url('img/bg.jpg')}</style>
<script src="https://www.googletagmanager.com/gtag/js?id=1"></script><script>gtag('config')</script>
<script src="wp-includes/js/jquery.js"></script></head><body>
<div id="wpadminbar">admin</div>
<header><nav><a href="/demo/">Home</a><a href="/demo/about/">About us</a><a href="/demo/shop/">Shop</a><a href="https://twitter.com/x">X</a></nav></header>
<section class="elementor-section"><h1 class="elementor-heading-title">We enjoy <strong>building</strong> incredible things.</h1>
<p>Some <a href="/demo/blog/">link</a> inside text</p>
<img src="data:image/gif;base64,R0" data-src="img/team.jpg" data-srcset="img/team-2x.jpg 2x" alt="Team">
<a class="elementor-button" href="/demo/contact/"><span>Get started</span></a></section>
<form class="elementor-form wpcf7-form"><input type="text" name="your-name" placeholder="Your name"><input type="email" name="your-email"><textarea name="msg"></textarea><button type="submit">Send</button></form>
</body></html>`;

describe('snapshot capture', () => {
  const c = capture(page, 'https://ingenioso.example/demo/');
  it('makes links absolute (incl. base, css, lazy images) and removes trackers + admin bar', () => {
    expect(c.html).toContain('href="https://ingenioso.example/demo/wp-content/themes/x/style.css"');
    expect(c.html).toContain("url('https://ingenioso.example/demo/img/bg.jpg')");
    expect(c.html).toContain('src="https://ingenioso.example/demo/img/team.jpg"');
    expect(c.html).not.toMatch(/googletagmanager|gtag\(|wpadminbar|<base/);
    expect(c.html).toContain('src="https://ingenioso.example/demo/wp-includes/js/jquery.js"');
    expect(c.title).toBe('Ingenioso – Home');
  });
  it('marks texts as units, images and forms', () => {
    const t = c.texts.map((x) => x.text);
    expect(t).toContain('We enjoy building incredible things.');
    expect(t).toContain('Get started');
    expect(t).toContain('About us');
    expect(c.texts.find((x) => x.text.startsWith('We enjoy'))?.kind).toBe('heading');
    expect(c.images).toEqual([{ id: 1, src: 'https://ingenioso.example/demo/img/team.jpg', alt: 'Team' }]);
    expect(c.forms).toBe(1);
  });
  it('applies edits, links copied pages, makes forms work', () => {
    const h1 = c.texts.find((x) => x.text.startsWith('We enjoy'))!;
    const out = applyEdits(c.html, { texts: { [h1.id]: 'Fresh <bread> daily' }, images: { 1: { src: 'https://images.unsplash.com/p.jpg', alt: 'Bread' } } }, {
      mode: 'publish', pages: [{ slug: '', sourceUrl: 'https://ingenioso.example/demo/' }, { slug: 'about', sourceUrl: 'https://ingenioso.example/demo/about/' }], linkFor: (s) => `{{SF_PAGE:${s}}}`,
    });
    expect(out).toContain('Fresh &lt;bread&gt; daily');
    expect(out).toContain('src="https://images.unsplash.com/p.jpg"');
    expect(out).not.toContain('team-2x.jpg');
    expect(out).toContain('href="{{SF_PAGE:about}}"');
    expect(out).toContain('href="{{SF_PAGE:}}"');
    expect(out).toMatch(/href="#"[^>]*>Shop|<a href="#">Shop/);
    expect(out).toContain('href="https://twitter.com/x"');
    expect(out).toContain('name="sf_name"');
    expect(out).toContain('name="sf_email"');
    expect(out).toContain('name="sf_message"');
    expect(out).toContain('action="{{SF_FORM_ACTION}}"');
    expect(out).toContain('value="siteforge_submit"');
  });
  it('edit mode adds the click bridge and storage shim; rejects unsafe image urls', () => {
    const out = applyEdits(c.html, { images: { 1: { src: 'javascript:alert(1)' } } }, { mode: 'edit', pages: [], linkFor: () => '#', nonce: 'n1' });
    expect(out).toContain('sfs-select');
    expect(out).toContain("Object.defineProperty(window,s");
    expect(out).not.toContain('javascript:alert');
  });
});

describe('publishing removes the original site\'s scripts by default', () => {
  const page = `<html><head><script src="https://x.example/theme.js"></script><script type="application/ld+json">{"@type":"Organization"}</script><meta http-equiv="refresh" content="0;url=https://evil.example"><meta http-equiv="content-type" content="text/html"></head>
<body><a href="javascript:alert(1)" onclick="steal()">Go</a><img src="https://x.example/a.jpg" onerror="steal()"><iframe srcdoc="<script>x()</script>"></iframe><object data="x.swf"></object><script>window.slider()</script><p style="color:red">Hi</p></body></html>`;
  const ctx = { pages: [], linkFor: () => '#' };
  it('strips scripts, handlers, javascript: links, plugins and refresh redirects; keeps JSON-LD and content', () => {
    const out = applyEdits(page, {}, { ...ctx, mode: 'publish' });
    expect(out).not.toMatch(/theme\.js|slider\(|steal|javascript:|srcdoc|<object|refresh/);
    expect(out).toContain('application/ld+json');
    expect(out).toContain('content-type');
    expect(out).toContain('<p style="color:red">Hi</p>');
    expect(out).toContain('src="https://x.example/a.jpg"');
  });
  it('keeps them when the user asks to', () => {
    const out = applyEdits(page, {}, { ...ctx, mode: 'publish', keepScripts: true });
    expect(out).toContain('theme.js');
    expect(out).toContain('window.slider()');
  });
  it('the in-app preview keeps scripts (it runs in a sandbox)', () => {
    expect(applyEdits(page, {}, { ...ctx, mode: 'preview' })).toContain('theme.js');
  });
});
