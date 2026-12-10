import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { analysePixels, chroma, deltaE, hexToLab, kMeans, labToHex, moodOf, paletteToBrand, rgbToLab, summariseFeed } from './aesthetic';
import { collectMediaRefs, mediaRef, MISSING_PHOTO, parseMediaRef, resolveMediaRefs } from './media-ref';
import { finishPlan, fixMojibake, isProfileFile, mediaKey, openInstagramExport, planExport, readExportJson, type ExportJsonFindings } from './sources/instagram-export';
import { altFromCaption, asLibraryPhotos, mergeDetails, otherImageHosts, photoQuality, placeSocialPhotos, profileSuggestions } from './apply';
import { contrast } from '../brand/guide';
import type { EditorNode } from '../editor/tree';

/** A w×h RGB picture split into vertical bands of the given colours. */
function bands(colours: [number, number, number][], w = 30, h = 10): Uint8Array {
  const out = new Uint8Array(w * h * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const c = colours[Math.floor((x / w) * colours.length)];
    out.set(c, (y * w + x) * 3);
  }
  return out;
}

describe('colour space', () => {
  it('converts sRGB to CIELAB and back', () => {
    const white = rgbToLab(255, 255, 255);
    expect(white[0]).toBeCloseTo(100, 0);
    expect(Math.abs(white[1]) + Math.abs(white[2])).toBeLessThan(0.5);
    expect(rgbToLab(0, 0, 0)[0]).toBeCloseTo(0, 1);
    for (const hex of ['#2f5bd3', '#c0392b', '#f5e6c8', '#111111']) expect(labToHex(hexToLab(hex))).toBe(hex);
  });
});

describe('kMeans', () => {
  it('is deterministic and finds the main colours with their share', () => {
    const red = rgbToLab(200, 30, 30), blue = rgbToLab(30, 60, 200);
    const pts = [...Array(30)].map(() => ({ lab: red, w: 1 })).concat([...Array(10)].map(() => ({ lab: blue, w: 1 })));
    const a = kMeans(pts, 3), b = kMeans(pts, 3);
    expect(a).toEqual(b);
    expect(a).toHaveLength(2); // only two distinct colours
    expect(a[0].weight).toBeCloseTo(0.75, 2);
    expect(deltaE(hexToLab(a[0].hex), red)).toBeLessThan(1);
  });
  it('handles empty input', () => expect(kMeans([], 5)).toEqual([]));
});

describe('analysePixels', () => {
  it('measures light, contrast, colour and warmth', () => {
    const bright = analysePixels(bands([[250, 248, 244], [236, 230, 220]]), 3);
    expect(bright.stats.lightness).toBeGreaterThan(88);
    expect(bright.stats.colourfulness).toBeLessThan(8);
    const dark = analysePixels(bands([[20, 22, 30], [45, 40, 38]]), 3);
    expect(dark.stats.lightness).toBeLessThan(20);
    const orange = analysePixels(bands([[230, 120, 40]]), 3);
    const sea = analysePixels(bands([[30, 110, 200]]), 3);
    expect(orange.stats.warmth).toBeGreaterThan(30);
    expect(sea.stats.warmth).toBeLessThan(-20);
    const stripes = analysePixels(bands([[0, 0, 0], [255, 255, 255]]), 3);
    expect(stripes.stats.contrast).toBeGreaterThan(45);
  });
  it('skips transparent pixels', () => {
    const rgba = new Uint8Array([255, 0, 0, 255, 0, 0, 255, 0]);
    const r = analysePixels(rgba, 4);
    expect(r.colors).toHaveLength(1);
    expect(r.colors[0].weight).toBe(1);
  });
  it('returns empty stats for no pixels', () => expect(analysePixels(new Uint8Array(), 3).colors).toEqual([]));
});

describe('moods', () => {
  const s = (lightness: number, contrast: number, colourfulness: number, warmth: number) => ({ lightness, contrast, colourfulness, warmth });
  it('names a feed by light and colour', () => {
    expect(moodOf(s(80, 15, 10, 4))).toBe('airy');
    expect(moodOf(s(30, 20, 20, 5))).toBe('moody');
    expect(moodOf(s(55, 30, 5, 0))).toBe('monochrome');
    expect(moodOf(s(55, 30, 40, 0))).toBe('vibrant');
    expect(moodOf(s(55, 30, 22, 18))).toBe('earthy');
    expect(moodOf(s(60, 30, 16, 2))).toBe('soft');
    expect(moodOf(s(48, 30, 24, -6))).toBe('balanced');
  });
  it('summarises a feed', () => {
    const photos = [bands([[245, 240, 232], [214, 180, 140]]), bands([[250, 246, 240], [190, 140, 100]]), bands([[238, 232, 222], [120, 90, 70]])].map((p) => analysePixels(p, 3));
    const look = summariseFeed(photos)!;
    expect(look.photoCount).toBe(3);
    expect(look.tone).toBe('light');
    expect(look.temperature).toBe('warm');
    expect(look.palette.length).toBeGreaterThan(1);
    expect(look.palette.length).toBeLessThanOrEqual(5);
    expect(look.palette.reduce((t, p) => t + p.weight, 0)).toBeCloseTo(1, 1);
    expect(look.moodLabel).toBeTruthy();
    expect(summariseFeed([])).toBeNull();
  });
});

describe('paletteToBrand', () => {
  it('picks a readable primary and distinct roles', () => {
    const b = paletteToBrand([
      { hex: '#f4efe7', weight: 0.45 },
      { hex: '#e8a33d', weight: 0.25 }, // light orange: needs darkening for white text
      { hex: '#2e6f5e', weight: 0.15 },
      { hex: '#1b1b1f', weight: 0.1 },
      { hex: '#c2412d', weight: 0.05 },
    ])!;
    expect(contrast(b.primary, '#ffffff')).toBeGreaterThanOrEqual(3);
    expect(deltaE(hexToLab(b.primary), hexToLab('#e8a33d'))).toBeLessThan(25); // still the orange family
    expect(deltaE(hexToLab(b.secondary), hexToLab(b.primary))).toBeGreaterThanOrEqual(20);
    expect(b.dark).toBe('#1b1b1f');
    expect(hexToLab(b.light)[0]).toBeGreaterThan(90);
  });
  it('works for a feed without colour', () => {
    const b = paletteToBrand([{ hex: '#f2f2f2', weight: 0.6 }, { hex: '#777777', weight: 0.3 }, { hex: '#222222', weight: 0.1 }])!;
    expect(contrast(b.primary, '#ffffff')).toBeGreaterThanOrEqual(3);
    expect(chroma(hexToLab(b.accent))).toBeLessThan(10);
    expect(paletteToBrand([])).toBeNull();
  });
  it('takes the colour that stands out, not just the most common one', () => {
    const b = paletteToBrand([
      { hex: '#f3eee6', weight: 0.4 },
      { hex: '#b9a27f', weight: 0.35 }, // muted beige: common, but not what the brand looks like
      { hex: '#d22630', weight: 0.15 }, // strong red
      { hex: '#20e0ff', weight: 0.02 }, // a speck: ignored
      { hex: '#1a1a1a', weight: 0.08 },
    ])!;
    expect(deltaE(hexToLab(b.primary), hexToLab('#d22630'))).toBeLessThan(15);
  });
});

describe('media references', () => {
  const id = 'ckabc123def456';
  const tree = [{ id: 'a', elType: 'widget', widgetType: 'image', settings: { image: { url: mediaRef(id), id: 12 } } }, { id: 'b', elType: 'widget', widgetType: 'image', settings: { image: { url: 'https://x.test/a.jpg' } } }];
  it('parses only valid references', () => {
    expect(parseMediaRef(mediaRef(id))).toBe(id);
    expect(parseMediaRef('siteforge-media:../../etc')).toBeNull();
    expect(parseMediaRef('https://x.test/a.jpg')).toBeNull();
  });
  it('collects and resolves references, leaving other branches untouched', () => {
    expect([...collectMediaRefs(tree)]).toEqual([id]);
    const out = resolveMediaRefs(tree, (x) => (x === id ? 'data:image/webp;base64,AAA' : null));
    expect(out[0].settings.image).toEqual({ url: 'data:image/webp;base64,AAA', id: '' });
    expect(out[1]).toBe(tree[1]);
    expect(tree[0].settings.image.url).toBe(mediaRef(id)); // input not changed
    expect(resolveMediaRefs(tree, () => null)[0].settings.image.url).toBe(MISSING_PHOTO);
    expect(resolveMediaRefs(tree, () => null, null)).toBe(tree); // left for a later pass
  });
});

describe('Instagram export reader', () => {
  it('lists post photos and never private message photos', () => {
    const plan = planExport([
      'instagram-me-2026/media/posts/202601/a.jpg',
      'instagram-me-2026/media/stories/202512/s.webp',
      'instagram-me-2026/your_instagram_activity/messages/inbox/friend_1/photos/secret.jpg',
      'instagram-me-2026/media/other/x.png',
      'instagram-me-2026/your_instagram_activity/content/posts_1.json',
      'instagram-me-2026/personal_information/personal_information/personal_information.json',
      '__MACOSX/media/posts/202601/._a.jpg',
      'random/elsewhere.jpg',
    ]);
    expect(plan.photos.map((p) => p.key)).toEqual(['media/posts/202601/a.jpg', 'media/stories/202512/s.webp', 'media/other/x.png']);
    expect(plan.photos.map((p) => p.folder)).toEqual(['posts', 'stories', 'other']);
    expect(plan.skippedPrivate).toBe(1);
    expect(plan.jsonPaths).toHaveLength(2);
    expect(mediaKey('media/posts/1.jpg')).toBe('media/posts/1.jpg');
    expect(mediaKey('a\\media\\posts\\1.jpg')).toBe('media/posts/1.jpg');
  });

  it('fixes Meta’s byte-escaped text (including Amharic) and leaves real text alone', () => {
    const asBytes = (s: string) => String.fromCharCode(...new TextEncoder().encode(s));
    expect(fixMojibake(asBytes('Café ☕'))).toBe('Café ☕');
    expect(fixMojibake(asBytes('ቡና በጣም ጥሩ'))).toBe('ቡና በጣም ጥሩ');
    expect(fixMojibake('Plain text')).toBe('Plain text');
    expect(fixMojibake('ቡና')).toBe('ቡና');
    expect(fixMojibake('Ã(')).toBe('Ã('); // not valid UTF-8: unchanged
  });

  it('reads captions, dates and profile fields by shape', () => {
    const found: ExportJsonFindings = { meta: new Map(), profile: {} };
    readExportJson([{ media: [{ uri: 'media/posts/202601/a.jpg', creation_timestamp: 1767225600, title: '' }], title: 'New menu! #coffee', creation_timestamp: 1767225600 }], found);
    const profileJson = { profile_user: [{ string_map_data: { Username: { value: 'addis.coffee' }, Name: { value: 'Addis Coffee' }, Bio: { value: 'Fresh roasts daily' }, Website: { value: 'addiscoffee.et' }, 'Phone Number': { value: '+251 911 000000' } } }] };
    // Not a profile file (followers, searches… use the same shape): no profile fields from it.
    readExportJson(profileJson, found);
    expect(found.profile).toEqual({});
    readExportJson(profileJson, found, { profile: true });
    expect(found.meta.get('media/posts/202601/a.jpg')).toEqual({ caption: 'New menu! #coffee', takenAt: '2026-01-01T00:00:00.000Z' });
    expect(found.profile).toMatchObject({ username: 'addis.coffee', name: 'Addis Coffee', bio: 'Fresh roasts daily', website: 'addiscoffee.et', phone: '+251 911 000000' });
    const sorted = finishPlan(planExport(['x/media/stories/1/s.jpg', 'x/media/posts/1/old.jpg', 'x/media/posts/2/a.jpg']), { meta: new Map([['media/posts/2/a.jpg', { takenAt: '2026-01-01T00:00:00.000Z' }], ['media/posts/1/old.jpg', { takenAt: '2020-01-01T00:00:00.000Z' }]]), profile: {} });
    expect(sorted.map((p) => p.key)).toEqual(['media/posts/2/a.jpg', 'media/posts/1/old.jpg', 'media/stories/1/s.jpg']);
    expect(isProfileFile('x/personal_information/personal_information/personal_information.json')).toBe(true);
    expect(isProfileFile('x/connections/followers_and_following/followers_1.json')).toBe(false);
  });

  const blobOf = async (zip: JSZip) => new Blob([await zip.generateAsync({ type: 'arraybuffer', compression: 'DEFLATE' })]);

  it('opens a real ZIP (built here) and loads photos lazily', async () => {
    const zip = new JSZip();
    zip.file('export/media/posts/202601/a.jpg', new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]));
    zip.file('export/your_instagram_activity/messages/inbox/x/photos/p.jpg', new Uint8Array([0xff, 0xd8, 0xff]));
    zip.file('export/your_instagram_activity/content/posts_1.json', JSON.stringify([{ media: [{ uri: 'media/posts/202601/a.jpg', creation_timestamp: 1767225600, title: 'Hello' }] }]));
    zip.file('export/personal_information/personal_information/personal_information.json', JSON.stringify({ profile_user: [{ string_map_data: { Username: { value: 'addis.coffee' } } }] }));
    zip.file('export/connections/followers_and_following/followers_1.json', JSON.stringify([{ string_map_data: { Username: { value: 'someone.else' } } }]));
    const opened = await openInstagramExport(await blobOf(zip));
    expect(opened.photos).toHaveLength(1);
    expect(opened.skippedPrivate).toBe(1);
    expect(opened.photos[0].meta.caption).toBe('Hello');
    expect(opened.profile).toEqual({ username: 'addis.coffee' });
    const photo = await opened.photos[0].load();
    expect(photo.size).toBe(7);
    expect(photo.type).toBe('image/jpeg');
  });

  it('opens an export split into several ZIPs', async () => {
    const part1 = new JSZip();
    part1.file('export/your_instagram_activity/content/posts_1.json', JSON.stringify([{ media: [{ uri: 'media/posts/202601/b.png', creation_timestamp: 1767225600, title: 'From part 2' }] }]));
    part1.file('export/media/posts/202601/a.jpg', new Uint8Array([0xff, 0xd8, 0xff, 0xe0]));
    const part2 = new JSZip();
    part2.file('export/media/posts/202601/b.png', new Uint8Array([0x89, 0x50, 0x4e, 0x47]));
    const opened = await openInstagramExport([await blobOf(part2), await blobOf(part1)]);
    expect(opened.photos.map((p) => p.key).sort()).toEqual(['media/posts/202601/a.jpg', 'media/posts/202601/b.png']);
    const b = opened.photos.find((p) => p.key.endsWith('b.png'))!;
    expect(b.meta.caption).toBe('From part 2');
    expect((await b.load()).type).toBe('image/png');
  });

  it('opens a plain ZIP of photos (e.g. from a bulk downloader), still skipping message photos', async () => {
    expect(planExport(['client_photos/IMG_1.jpg', 'client_photos/IMG_2.PNG', 'notes.txt', 'messages/inbox/a/p.jpg']).photos.map((p) => p.key)).toEqual(['client_photos/IMG_1.jpg', 'client_photos/IMG_2.PNG']);
    const zip = new JSZip();
    zip.file('addis.coffee/post_1.jpg', new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 9]));
    zip.file('addis.coffee/post_2.webp', new Uint8Array([0x52, 0x49, 0x46, 0x46]));
    const opened = await openInstagramExport(await blobOf(zip));
    expect(opened.photos).toHaveLength(2);
    expect(opened.photos.every((p) => p.folder === 'posts')).toBe(true);
    expect((await opened.photos[0].load()).size).toBeGreaterThan(0);
  });

  it('explains what went wrong', async () => {
    await expect(openInstagramExport(new Blob([new Uint8Array([1, 2, 3])]))).rejects.toMatchObject({ code: 'not-zip' });
    const empty = new JSZip();
    empty.file('export/readme.txt', 'x');
    await expect(openInstagramExport(await blobOf(empty))).rejects.toMatchObject({ code: 'no-photos' });
  });
});

describe('using an import on the site', () => {
  const stats = (lightness: number, contrast: number) => ({ lightness, contrast, colourfulness: 20, warmth: 0 });
  const photos = [
    { id: 'p1aaaaaaaa', width: 640, height: 640, caption: 'small dark', stats: stats(20, 10) },
    { id: 'p2aaaaaaaa', width: 1440, height: 1080, caption: 'Our new shop is open! #addis @friend', stats: stats(60, 25) },
    { id: 'p3aaaaaaaa', width: 1080, height: 1350, caption: null, stats: stats(55, 20) },
  ];
  it('scores photos and orders the best first', () => {
    expect(photoQuality(photos[1])).toBeGreaterThan(photoQuality(photos[0]));
    expect(asLibraryPhotos(photos, 'Addis Coffee').map((p) => p.url)).toEqual(['siteforge-media:p2aaaaaaaa', 'siteforge-media:p3aaaaaaaa', 'siteforge-media:p1aaaaaaaa']);
  });
  it('writes alt text from captions', () => {
    expect(altFromCaption('Our new shop is open! #addis @friend More text.', 'X')).toBe('Our new shop is open!');
    expect(altFromCaption('#only #tags', 'Addis Coffee')).toBe('Addis Coffee');
    expect(altFromCaption('a'.repeat(200), 'X')).toHaveLength(118);
  });
  const img = (id: string, url: string): EditorNode => ({ id, elType: 'widget', widgetType: 'image', settings: { image: { url } } } as EditorNode);
  const urlsOf = (n: EditorNode) => (n.elements ?? []).map((x) => (x.settings?.image as { url: string }).url);
  it('replaces template demo, stock and placeholder pictures but keeps headers, logos, own pictures and other links', () => {
    const body: EditorNode = { id: 's', elType: 'section', settings: {}, elements: [img('demo', 'https://kit.test/demo.jpg'), img('stock', 'https://images.unsplash.com/photo-1?w=1080'), img('old', 'siteforge-media:oldphoto123'), img('logo', 'https://kit.test/logo.png'), img('page', 'https://example.com/page'), img('own', 'https://client.example/shop.jpg')] } as EditorNode;
    const header: EditorNode = { id: 'h', elType: 'section', settings: {}, elements: [img('hdr', 'https://kit.test/hero.jpg')] } as EditorNode;
    expect(otherImageHosts([body])).toEqual(['kit.test', 'client.example']);
    const r = placeSocialPhotos([{ node: header, role: 'header' }, { node: body, role: 'hero' }], photos, 'Addis', { demoHosts: new Set(['kit.test']) });
    const urls = urlsOf(r.nodes[1]);
    expect(urls.slice(0, 3).every((u) => u.startsWith('siteforge-media:p'))).toBe(true);
    expect(urls.slice(3)).toEqual(['https://kit.test/logo.png', 'https://example.com/page', 'https://client.example/shop.jpg']);
    expect(r.nodes[0]).toBe(header);
    expect(r.replaced).toBe(3);
  });
  it('replaces the user\'s own pictures too only when asked', () => {
    const body: EditorNode = { id: 's', elType: 'section', settings: {}, elements: [img('own', 'https://client.example/shop.jpg'), img('ph', 'https://via.placeholder.com/600')] } as EditorNode;
    expect(urlsOf(placeSocialPhotos([{ node: body }], photos, 'Addis').nodes[0])[0]).toBe('https://client.example/shop.jpg');
    expect(urlsOf(placeSocialPhotos([{ node: body }], photos, 'Addis').nodes[0])[1]).toMatch(/^siteforge-media:/);
    expect(urlsOf(placeSocialPhotos([{ node: body }], photos, 'Addis', { replaceOwn: true }).nodes[0]).every((u) => u.startsWith('siteforge-media:'))).toBe(true);
  });
  it('suggests only valid, changed details and merges accepted ones', () => {
    const s = profileSuggestions({ bio: 'Fresh roasts', email: 'not-an-email', phone: '+251 911 000000', website: 'addiscoffee.et', links: { instagram: 'https://www.instagram.com/addis.coffee/' } }, { description: 'Fresh roasts', phone: '' });
    expect(s.map((x) => x.field)).toEqual(['phone', 'website', 'instagram']);
    expect(s.find((x) => x.field === 'website')!.value).toBe('https://addiscoffee.et');
    const merged = mergeDetails({ contact: { email: 'a@b.co' }, services: ['x'] }, [{ field: 'phone', value: '+251 911 000000' }, { field: 'instagram', value: 'https://www.instagram.com/addis.coffee/' }, { field: 'description', value: 'Hi' }]);
    expect(merged.businessInfo).toEqual({ contact: { email: 'a@b.co', phone: '+251 911 000000' }, services: ['x'], socialLinks: { instagram: 'https://www.instagram.com/addis.coffee/' } });
    expect(merged.description).toBe('Hi');
  });
});

describe('runPool', () => {
  it('keeps order and never runs more than the limit at once', async () => {
    const { runPool } = await import('./browser-upload');
    let running = 0, peak = 0;
    const out = await runPool([5, 1, 4, 2, 3], 2, async (n) => {
      running++; peak = Math.max(peak, running);
      await new Promise((r) => setTimeout(r, n));
      running--;
      return n * 10;
    });
    expect(out).toEqual([50, 10, 40, 20, 30]);
    expect(peak).toBe(2);
    expect(await runPool([], 3, async () => 1)).toEqual([]);
  });
});
