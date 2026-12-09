import { describe, it, expect } from 'vitest';
import JSZip from 'jszip';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { parseKitZip, type ParsedKit } from '../library/import-kit';
import { collectSlots, applySlots, formatForSlot, isDecorative } from './slots';
import { deterministicFill, enforceFacts, applySocialLinks, PLACEHOLDER, decorativeWord, type BusinessProfile } from './fill';
import { applyBrandToKitSettings, bakeGlobals, resolvedKit } from './kit-style';
import { buildPrompt } from './ai-fill';
import { profileFromProject, brandFromProject, scoreKit, isStaleGeneration } from './v2';
import { renderElementorToHtml, type ElementorNode } from '../preview/render';
import type { EditorNode } from '../editor/tree';

async function loadKit(dir: string): Promise<ParsedKit> {
  const zip = new JSZip();
  const root = join(process.cwd(), 'templates', dir);
  const walk = (d: string) => readdirSync(d).forEach((f) => {
    const p = join(d, f);
    if (statSync(p).isDirectory()) walk(p);
    else if (f.endsWith('.json')) zip.file(relative(root, p), readFileSync(p));
  });
  walk(root);
  return parseKitZip(zip, `${dir}.zip`);
}

const profile: BusinessProfile = {
  businessName: 'Addis Bloom Florists',
  industry: 'Florist',
  description: 'Fresh flower arrangements and event decoration in Addis Ababa, delivered the same day.',
  mainService: 'Wedding flowers',
  services: ['Event decoration', 'Same-day delivery'],
  contact: { email: 'hello@addisbloom.et', phone: '+251 911 223344', address: 'Bole Road 12', city: 'Addis Ababa' },
  socialLinks: { instagram: 'https://instagram.com/addisbloom' },
};

const allText = (nodes: EditorNode[]) => JSON.stringify(nodes);

describe('generation v2 on a real kit (no AI)', () => {
  it('fills business facts into the Creato home page and keeps its structure', async () => {
    const kit = await loadKit('creato');
    const home = kit.pages.find((p) => p.kind === 'home')!;
    const footer = kit.pages.find((p) => p.kind === 'footer')!;
    const sections = [...home.sections, ...footer.sections].map((s) => ({ node: s.node, role: s.role }));
    const slots = collectSlots(sections);
    expect(slots.length).toBeGreaterThan(15);

    const filled = applySlots(sections.map((s) => s.node), slots, deterministicFill(slots, profile, 2026));
    const text = allText(filled);
    expect(text).toContain('Addis Bloom Florists');
    expect(text).toContain('Fresh flower arrangements');
    expect(text).toContain('Wedding flowers');
    expect(text).toContain('Bole Road 12, Addis Ababa'); // footer address block
    expect(text).not.toContain('Amphitheater Parkway');
    // same number of elements and same ids: only text changed
    const ids = (ns: EditorNode[]): string[] => ns.flatMap((n) => [n.id, ...ids(n.elements ?? [])]);
    expect(ids(filled)).toEqual(ids(sections.map((s) => s.node)));
    // original tree untouched
    expect(allText(sections.map((s) => s.node))).not.toContain('Addis Bloom Florists');
  });

  it('applies the brand through kit globals so the rendered page uses the new colours and fonts', async () => {
    const kit = await loadKit('creato');
    const home = kit.pages.find((p) => p.kind === 'home')!;
    const before = renderElementorToHtml(home.elements as ElementorNode[], { globalKitPageSettings: kit.globalSettings ?? undefined });
    const branded = applyBrandToKitSettings(kit.globalSettings, { primary: '#AA1155', headingFont: 'Fraunces' });
    const after = renderElementorToHtml(home.elements as ElementorNode[], { globalKitPageSettings: branded });
    expect(after.toUpperCase()).toContain('#AA1155');
    expect(before.toUpperCase()).not.toContain('#AA1155');
    expect(after).toContain('Fraunces');
    // kit settings not mutated
    expect(JSON.stringify(kit.globalSettings)).not.toContain('#AA1155');
  });
});

describe('fill rules', () => {
  const slot = (over: Partial<ReturnType<typeof collectSlots>[number]>) => ({
    key: 'k', nodeId: 'n', path: 'title', kind: 'heading' as const, html: false, original: 'x', plain: 'x', sectionIndex: 0, role: 'hero' as const, widgetType: 'heading', ...over,
  });

  it('never invents testimonials', () => {
    const r = deterministicFill([
      slot({ key: 'q', kind: 'testimonial', plain: 'Amazing service!', role: 'testimonials' }),
      slot({ key: 'n', kind: 'name', plain: 'Jane Doe', role: 'testimonials' }),
    ], profile);
    expect(r.q).toBe(PLACEHOLDER.quote);
    expect(r.n).toBe(PLACEHOLDER.name);
  });

  it('replaces template contact details with the real ones', () => {
    const r = deterministicFill([slot({ key: 'c', kind: 'text', plain: 'Mail us at info@template.com or call +1 (555) 010-2030', role: 'contact' })], profile);
    expect(r.c).toBe('Mail us at hello@addisbloom.et or call +251 911 223344');
    expect(enforceFacts('call 555-0100', { businessName: 'x' })).toBe('call 555-0100'); // no phone given → unchanged
  });

  describe('without AI (fill every slot)', () => {
    const bare: BusinessProfile = { businessName: 'Coffeeine Roasters', industry: 'Coffee shop', description: 'Small-batch coffee roasted in Addis. Brewed fresh every morning. Beans to take home.' };
    const all = (slots: ReturnType<typeof slot>[], p = bare) => deterministicFill(slots, p, 2026, { replaceAll: true });

    it('gives decorative words one short word, cased like the original', () => {
      const r = all([slot({ key: 'w', plain: 'COFFEEINE', decorative: true }), slot({ key: 'y', plain: '1989', decorative: true })]);
      expect(r.w).toBe('COFFEEINE');
      expect(r.y).toBe(PLACEHOLDER.year);
      expect(decorativeWord('Brew', 'Coffeeine Roasters')).toBe('Coffeeine');
    });

    it('keeps the shape of numbers but not the template years and prices', () => {
      const r = all([
        slot({ key: 'a', plain: '1989' }), slot({ key: 'b', kind: 'subheading', plain: '$13.35' }),
        slot({ key: 'c', kind: 'item-title', plain: '100+' }), slot({ key: 'd', kind: 'label', plain: '24/7' }),
      ]);
      expect(r).toEqual({ a: PLACEHOLDER.year, b: '$0' }); // counts like 100+ and 24/7 stay
    });

    it('uses the business name at most once per section', () => {
      const r = all([
        slot({ key: 'h1', role: 'about', sectionIndex: 1 }), slot({ key: 'h2', role: 'about', sectionIndex: 1 }), slot({ key: 'h3', role: 'about', sectionIndex: 1 }),
        slot({ key: 'o1', role: 'other', sectionIndex: 2 }), slot({ key: 'o2', role: 'other', sectionIndex: 2 }),
      ]);
      const values = Object.values(r);
      expect(values.filter((v) => v.includes('Coffeeine')).length).toBe(2); // one per section
      expect(new Set([r.h2, r.h3, r.o2]).size).toBe(3); // the rest are different phrases
      expect(r.h2).toBe('Our story');
    });

    it('does not put the same paragraph in every text', () => {
      const r = all([slot({ key: 't1', kind: 'text', role: 'other', plain: 'x'.repeat(40), sectionIndex: 1 }), slot({ key: 't2', kind: 'text', role: 'other', plain: 'x'.repeat(40), sectionIndex: 2 })]);
      expect(r.t1).not.toBe(r.t2);
      expect(r.t1.startsWith('Brewed fresh')).toBe(true); // the first sentence is for hero/about
      expect(r.t2.startsWith('Beans to take home')).toBe(true);
    });

    it('without a description, writes a few true sentences instead of the name everywhere', () => {
      const r = all([slot({ key: 't1', kind: 'text', role: 'other', plain: 'x'.repeat(40) }), slot({ key: 't2', kind: 'text', role: 'other', plain: 'x'.repeat(40), sectionIndex: 1 })], { businessName: 'Acme Bakery', industry: 'Bakery' });
      expect(r.t1).toBe('Acme Bakery — bakery.');
      expect(r.t2).toBe('Get in touch with Acme Bakery to find out more.');
    });

    it('does not take years, dates or opening hours for phone numbers', () => {
      const r = all([
        slot({ key: 'y', kind: 'subheading', plain: '1998 - 2024' }),
        slot({ key: 'h', kind: 'text', plain: 'Mon - Fri: 09.00 - 18.00', sectionIndex: 1 }),
        slot({ key: 'd', kind: 'label', plain: '12.05.2024', sectionIndex: 2 }),
      ]);
      expect(r.y ?? '').not.toContain(PLACEHOLDER.phone);
      expect(r.h ?? '').not.toContain(PLACEHOLDER.phone);
      expect(r.d ?? '').not.toContain(PLACEHOLDER.phone);
    });

    it('does not keep a template paragraph just because it has a phone number', () => {
      const r = all([slot({ key: 'p', kind: 'text', role: 'other', plain: 'Lorem ipsum dolor sit amet, call us at +1 555 123 4567 today' })]);
      expect(r.p).not.toMatch(/lorem/i);
      expect(r.p).not.toContain('555');
    });

    it('treats prices with a unit as prices, and keeps services out of other sections', () => {
      const r = all([
        slot({ key: 'pr', kind: 'heading', plain: '$29/mo', role: 'pricing' }),
        slot({ key: 'f', kind: 'item-title', plain: 'Opening hours', role: 'footer', sectionIndex: 4 }),
        slot({ key: 'a', kind: 'item-text', plain: 'x'.repeat(50), role: 'about', sectionIndex: 5 }),
      ], { ...bare, services: ['Espresso'] });
      expect(r.pr).toBe('$0/mo');
      expect(r.f).not.toBe('Espresso');
      expect(r.a).not.toContain('Espresso');
    });

    it('labels buttons as buttons, not with the description', () => {
      const r = all([slot({ key: 'b', kind: 'button', plain: 'Order now' }), slot({ key: 'c', kind: 'button', plain: 'Send', role: 'contact' })]);
      expect(r).toEqual({ b: 'Learn more', c: 'Contact us' });
    });

    it('puts a clear placeholder where the template has a phone or email the user did not give', () => {
      const r = all([
        slot({ key: 'p', kind: 'subheading', plain: '+1 (555) 010-2030' }),
        slot({ key: 'm', kind: 'text', plain: 'Write to info@template.com today', sectionIndex: 3 }),
      ]);
      expect(r.p).toBe(PLACEHOLDER.phone);
      expect(r.m).toBe(`Write to ${PLACEHOLDER.email} today`);
    });

    it('spreads services only over service sections', () => {
      const r = all([slot({ key: 'a', role: 'about', sectionIndex: 1 }), slot({ key: 'a2', role: 'about', sectionIndex: 1 }), slot({ key: 's', role: 'services', sectionIndex: 2 }), slot({ key: 's2', role: 'services', sectionIndex: 2 })], { ...bare, services: ['Espresso'] });
      expect(r.a2).not.toBe('Espresso');
      expect(r.s2).toBe('Espresso');
    });
  });

  it('marks headings laid over the design or drawn see-through as decoration', () => {
    expect(isDecorative({ _position: 'absolute' }, 'COFFEEINE')).toBe(true);
    expect(isDecorative({ _position: 'absolute' }, '25 Years Experience')).toBe(false); // a badge is content
    expect(isDecorative({ title_color: '#FFFFFF1A' })).toBe(true);
    expect(isDecorative({ title_color: 'rgba(0,0,0,0.08)' })).toBe(true);
    expect(isDecorative({ title_color: '#222222' })).toBe(false);
    expect(isDecorative({ title_color: 'rgba(0,0,0,0.9)' })).toBe(false);
    const slots = collectSlots([{ role: 'hero', node: { id: 's', elType: 'container', settings: {}, elements: [
      { id: 'w', elType: 'widget', widgetType: 'heading', settings: { title: 'COFFEEINE', title_color: '#FFFFFF14' }, elements: [] },
      { id: 'h', elType: 'widget', widgetType: 'heading', settings: { title: 'Fresh coffee' }, elements: [] },
    ] } as unknown as EditorNode }]);
    expect(slots.find((x) => x.nodeId === 'w')?.decorative).toBe(true);
    expect(slots.find((x) => x.nodeId === 'h')?.decorative).toBeUndefined();
  });

  it('cycles services through service boxes', () => {
    const r = deterministicFill([
      slot({ key: 'h', role: 'services', kind: 'heading', sectionIndex: 1 }),
      slot({ key: 'a', role: 'services', kind: 'item-title', sectionIndex: 1 }),
      slot({ key: 'b', role: 'services', kind: 'item-title', sectionIndex: 1 }),
      slot({ key: 'c', role: 'services', kind: 'item-title', sectionIndex: 1 }),
      slot({ key: 'd', role: 'services', kind: 'item-title', sectionIndex: 1 }),
    ], profile);
    expect([r.a, r.b, r.c, r.d]).toEqual(['Wedding flowers', 'Event decoration', 'Same-day delivery', 'Wedding flowers']);
  });

  it('escapes and paragraphs text for HTML slots', () => {
    expect(formatForSlot(slot({ html: true }), 'A & B\n\n<script>')).toBe('<p>A &amp; B</p><p>&lt;script&gt;</p>');
  });

  it('points social icons at the user profiles and drops unused networks', () => {
    const tree: EditorNode[] = [{ id: 's', elType: 'widget', widgetType: 'social-icons', settings: { social_icon_list: [
      { social_icon: { value: 'fab fa-instagram' }, link: { url: '#' } },
      { social_icon: { value: 'fab fa-facebook' }, link: { url: '#' } },
    ] } }];
    const list = applySocialLinks(tree, profile.socialLinks)[0].settings!.social_icon_list as { link: { url: string } }[];
    expect(list).toHaveLength(1);
    expect(list[0].link.url).toBe('https://instagram.com/addisbloom');
  });
});

describe('kit styles', () => {
  const kit = {
    system_colors: [{ _id: 'primary', title: 'Primary', color: '#111111' }, { _id: 'accent', title: 'Accent', color: '#222222' }],
    system_typography: [{ _id: 'primary', title: 'Primary', typography_typography: 'custom', typography_font_family: 'Roboto', typography_font_weight: '700' }],
    custom_colors: [{ _id: 'abc1234', title: 'Brand teal', color: '#00AAAA' }],
  };

  it('maps brand colours/fonts onto kit slots and ignores invalid values', () => {
    const s = applyBrandToKitSettings(kit, { primary: '#FF0000', secondary: 'not-a-colour', bodyFont: 'Inter' });
    const colors = s.system_colors as { _id: string; color: string }[];
    expect(colors.find((c) => c._id === 'primary')!.color).toBe('#FF0000');
    expect(colors.find((c) => c._id === 'secondary')).toBeUndefined();
    expect((s.system_typography as { _id: string; typography_font_family: string }[]).find((t) => t._id === 'text')!.typography_font_family).toBe('Inter');
  });

  it("bakes a section's kit references into plain values", () => {
    const node: EditorNode = { id: 'w', elType: 'widget', widgetType: 'heading', settings: {
      title: 'Hi',
      __globals__: { title_color: 'globals/colors?id=abc1234', typography_typography: 'globals/typography?id=primary', other: 'globals/colors?id=missing' },
    } };
    const baked = bakeGlobals(node, kit).settings!;
    expect(baked.title_color).toBe('#00AAAA');
    expect(baked.typography_font_family).toBe('Roboto');
    expect(baked.typography_font_weight).toBe('700');
    expect(baked.__globals__).toEqual({ other: 'globals/colors?id=missing' });
    expect(node.settings!.title_color).toBeUndefined(); // input untouched
    expect(resolvedKit(kit).colors.abc1234).toBe('#00AAAA');
  });
});

describe('project inputs', () => {
  it('builds the profile from everything stored on the project', () => {
    const p = profileFromProject({
      businessName: 'X', industry: 'Bakery', description: 'Bread', stylePreset: 'modern',
      businessInfo: { services: ['Cakes', 3], mainService: 'Bread', contact: { email: 'a@b.co', phone: '' }, socialLinks: { facebook: 'https://fb.com/x', twitter: '' } },
    });
    expect(p.services).toEqual(['Cakes']);
    expect(p.mainService).toBe('Bread');
    expect(p.contact?.email).toBe('a@b.co');
    expect(p.contact?.phone).toBeUndefined();
    expect(p.socialLinks).toEqual({ facebook: 'https://fb.com/x' });
  });

  it('only brands when the user chose colours or fonts', () => {
    expect(brandFromProject({ brandColors: null, businessInfo: {} })).toBeNull();
    expect(brandFromProject({ brandColors: { primary: '#123456' }, businessInfo: { fonts: { heading: 'Lora' } } })).toEqual({ primary: '#123456', headingFont: 'Lora' } as never);
  });

  it('scores kits by industry words', () => {
    expect(scoreKit('Tasty Meals - Restaurant & Cafe Elementor Template Kit', { businessName: 'x', industry: 'Restaurant' })).toBeGreaterThan(0);
    expect(scoreKit('Truder - CCTV Security Service', { businessName: 'x', industry: 'Restaurant' })).toBe(0);
  });

  it('treats long-running generations as stale', () => {
    expect(isStaleGeneration({ status: 'GENERATING', updatedAt: new Date(0) })).toBe(true);
    expect(isStaleGeneration({ status: 'GENERATING', updatedAt: new Date() })).toBe(false);
    expect(isStaleGeneration({ status: 'PREVIEW', updatedAt: new Date(0) })).toBe(false);
  });

  it('builds an AI prompt with the facts and without testimonial slots', () => {
    const prompt = buildPrompt([
      { key: 'a:title', nodeId: 'a', path: 'title', kind: 'heading', html: false, original: 'Old', plain: 'Old', sectionIndex: 0, role: 'hero', widgetType: 'heading' },
      { key: 'b:q', nodeId: 'b', path: 'q', kind: 'testimonial', html: false, original: 'Great!', plain: 'Great!', sectionIndex: 1, role: 'testimonials', widgetType: 'testimonial' },
    ], profile);
    expect(prompt).toContain('Addis Bloom Florists');
    expect(prompt).toContain('hello@addisbloom.et');
    expect(prompt).toContain('a:title');
    expect(prompt).not.toContain('b:q');
  });
});

import { pickHomeTemplate } from './v2';
describe('home page choice', () => {
  const t = (name: string, category = 'home', sectionCount = 5) => ({ name, category, metadata: { sectionCount } });
  it('prefers a real "Home" page over blocks that mention home', () => {
    const pick = pickHomeTemplate([t('Templates Block Testimonial Home 02', 'home', 3), t('Home', 'home', 8), t('About', 'about', 6)]);
    expect(pick!.name).toBe('Home');
    expect(pickHomeTemplate([t('Home 02', 'home', 9), t('Block Hero Home', 'home', 2)])!.name).toBe('Home 02');
  });
  it('never picks a header/footer as the page', () => {
    expect(pickHomeTemplate([t('Header', 'header', 1), t('Footer', 'footer', 1)])).toBeNull();
  });
});

describe('no template filler text', () => {
  it('replaces every lorem ipsum slot even without AI', async () => {
    const kit = await loadKit('acatrade');
    for (const page of kit.pages) {
      const sections = page.sections.map((s) => ({ node: s.node, role: s.role }));
      const slots = collectSlots(sections);
      const filled = applySlots(sections.map((s) => s.node), slots, deterministicFill(slots, profile));
      const leftover = collectSlots(filled.map((node, i) => ({ node, role: sections[i].role }))).filter((s) => /lorem ipsum/i.test(s.plain));
      expect(leftover.map((s) => `${page.name}: ${s.widgetType}.${s.path}`)).toEqual([]);
    }
  });
});

describe('plugin widgets without explicit rules', () => {
  it('collects text from unknown JKit widgets', () => {
    const node: EditorNode = { id: 'c', elType: 'container', elements: [
      { id: 'b', elType: 'widget', widgetType: 'jkit_button', settings: { sg_content_label: 'Testy Coffee', sg_content_link: { url: '#' } } },
      { id: 'f', elType: 'widget', widgetType: 'jkit_fun_fact', settings: { sg_content_title: 'Coffee Lovers' } },
    ] };
    const slots = collectSlots([{ node, role: 'hero' }]);
    expect(slots.map((s) => [s.path, s.kind])).toEqual([['sg_content_label', 'button'], ['sg_content_title', 'heading']]);
  });
});

describe('lists inside unknown widgets', () => {
  it('collects text from repeater items of plugin widgets', () => {
    const node: EditorNode = { id: 'w', elType: 'widget', widgetType: 'some_plugin_list', settings: { list: [{ _id: 'a', list_title: 'Lorem ipsum dolor sit amet', badge_title: 'New' }] } };
    const slots = collectSlots([{ node, role: 'features' }]);
    expect(slots.map((s) => s.path)).toContain('list.0.list_title');
  });
});
