import { describe, it, expect } from 'vitest';
import { analyseSite, describeFeatures } from './rebuild';
import { menuLinks } from './fetch-site';
import { htmlToSections } from './convert';

const page = `<html><body>
<header><a class="logo">Acme</a><nav><a href="/">Home</a><a href="/about/">About us</a><a href="/services">Services</a><a href="https://other.example/x">Out</a><a href="/wp-admin">Admin</a><a href="/about">About again</a></nav></header>
<section class="hero dark"><img src="a.jpg"><h1>We build things</h1><p>Long enough paragraph text for the hero block here.</p><a class="btn">Start</a></section>
<section><h2>Services</h2><div class="cards"><div class="card"><h3>One</h3><p>First service text here</p></div><div class="card"><h3>Two</h3><p>Second service text here</p></div><div class="card"><h3>Three</h3><p>Third service text here</p></div></div></section>
<section><h2>Contact us</h2><form><input name="a"><textarea name="b"></textarea><button>Send</button></form></section>
<footer>© 2026 Acme. All rights reserved.</footer></body></html>`;

describe('website analysis', () => {
  it('keeps same-site menu pages only, once', () => {
    expect(menuLinks(page, new URL('https://acme.example/'))).toEqual([
      { url: 'https://acme.example/about/', label: 'About us' },
      { url: 'https://acme.example/services', label: 'Services' },
    ]);
  });
  it('finds the parts with layout labels (image side kept, dark, cards, form)', () => {
    const parts = analyseSite(page);
    expect(parts.map((p) => p.role)[0]).toBe('hero');
    expect(parts[0].features).toMatchObject({ imageSide: 'left', tone: 'dark' });
    expect(parts.some((p) => p.features.cards === 3)).toBe(true);
    expect(parts.some((p) => p.features.hasForm)).toBe(true);
    expect(describeFeatures({ cards: 3, tone: 'dark' })).toBe('3 cards · dark');
  });
  it('turns a copied form into a working SiteForge form', () => {
    expect(JSON.stringify(htmlToSections(page))).toContain('[siteforge_form type=\\"contact\\"]');
  });
});

import { guessRole } from './rebuild';
describe('guessRole', () => {
  it('names unclassified parts from their layout', () => {
    const f = { tone: 'light', columns: 1, imageSide: 'none', cards: 0, hasImage: false, hasForm: false, hasSlider: false, hasVideo: false, hasButton: false, plugins: [] as string[] } as import('../library/features').SectionFeatures;
    expect(guessRole('other', { ...f, cards: 3 })).toBe('services');
    expect(guessRole('other', { ...f, hasForm: true })).toBe('contact');
    expect(guessRole('other', { ...f, imageSide: 'left' })).toBe('about');
    expect(guessRole('hero', { ...f })).toBe('hero');
  });
});
