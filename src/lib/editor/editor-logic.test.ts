import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import {
  findNode, updateSetting, deleteNode, duplicateNode, moveNode, collectIds, setSettingPath, getSettingPath,
  newElementId, countNodes, type EditorNode,
} from './tree';
import { historyReducer, initHistory, isDirty, HISTORY_LIMIT } from './history';
import { getFieldsFor, guessTextFields, nodeLabel } from './widget-fields';

const tree = (): EditorNode[] => [
  {
    id: 'c1', elType: 'container', settings: {}, elements: [
      { id: 'h1', elType: 'widget', widgetType: 'heading', settings: { title: 'Hello', link: { url: '#' } } },
      { id: 't1', elType: 'widget', widgetType: 'text-editor', settings: { editor: '<p><b>Bold</b> text</p>' } },
      { id: 'c2', elType: 'container', elements: [{ id: 'b1', elType: 'widget', widgetType: 'button', settings: { text: 'Go' } }] },
    ],
  },
  { id: 'c3', elType: 'container', elements: [] },
];

describe('tree helpers', () => {
  it('finds nested nodes with their parent and position', () => {
    const loc = findNode(tree(), 'b1')!;
    expect(loc.parent?.id).toBe('c2');
    expect(loc.index).toBe(0);
    expect(loc.ancestors.map((a) => a.id)).toEqual(['c1', 'c2']);
  });

  it('updates a nested setting without touching the original tree', () => {
    const original = tree();
    const snapshot = JSON.stringify(original);
    const next = updateSetting(original, 'h1', 'link.url', 'https://x.test');
    expect(JSON.stringify(original)).toBe(snapshot);
    expect(getSettingPath(findNode(next, 'h1')!.node.settings, 'link.url')).toBe('https://x.test');
    // untouched branches are shared, changed branch is new
    expect(next[1]).toBe(original[1]);
    expect(next[0]).not.toBe(original[0]);
  });

  it('setSettingPath creates objects and arrays as needed', () => {
    expect(setSettingPath({}, 'space.size', 40)).toEqual({ space: { size: 40 } });
    expect(setSettingPath({ list: [{ text: 'a' }, { text: 'b' }] }, 'list.1.text', 'B')).toEqual({ list: [{ text: 'a' }, { text: 'B' }] });
  });

  it('deletes nested nodes immutably', () => {
    const original = tree();
    const snapshot = JSON.stringify(original);
    const next = deleteNode(original, 'b1');
    expect(findNode(next, 'b1')).toBeNull();
    expect(JSON.stringify(original)).toBe(snapshot);
  });

  it('duplicates with fresh ids for the whole subtree', () => {
    const original = tree();
    const { tree: next, newId } = duplicateNode(original, 'c2');
    const ids = [...collectIds(next)];
    expect(new Set(ids).size).toBe(ids.length); // all unique
    expect(countNodes(next)).toBe(countNodes(original) + 2);
    const copy = findNode(next, newId!)!;
    expect(copy.index).toBe(3); // right after the original
    expect(copy.node.elements![0].id).not.toBe('b1');
    expect(copy.node.elements![0].settings).toEqual({ text: 'Go' });
    // editing the copy does not change the original
    const edited = updateSetting(next, copy.node.elements![0].id, 'text', 'Copy');
    expect(findNode(edited, 'b1')!.node.settings!.text).toBe('Go');
  });

  it('moves within siblings and stops at the ends', () => {
    const next = moveNode(tree(), 't1', 'up');
    expect(findNode(next, 't1')!.index).toBe(0);
    expect(moveNode(tree(), 'h1', 'up')).toEqual(tree());
    const top = moveNode(tree(), 'c3', 'up');
    expect(top[0].id).toBe('c3');
  });

  it('generates Elementor-style unique ids', () => {
    const taken = new Set<string>();
    for (let i = 0; i < 500; i++) expect(newElementId(taken)).toMatch(/^[0-9a-f]{7}$/);
    expect(taken.size).toBe(500);
  });
});

describe('history', () => {
  it('undoes and redoes', () => {
    const a = tree();
    let s = initHistory(a);
    const b = updateSetting(a, 'h1', 'title', 'B');
    s = historyReducer(s, { type: 'change', tree: b });
    expect(isDirty(s)).toBe(true);
    s = historyReducer(s, { type: 'undo' });
    expect(s.present).toBe(a);
    expect(isDirty(s)).toBe(false);
    s = historyReducer(s, { type: 'redo' });
    expect(s.present).toBe(b);
  });

  it('merges typing in the same field into one step', () => {
    let s = initHistory(tree());
    let t = s.present;
    for (const [i, title] of ['H', 'He', 'Hel'].entries()) {
      t = updateSetting(t, 'h1', 'title', title);
      s = historyReducer(s, { type: 'change', tree: t, mergeKey: 'h1:title', now: 1000 + i * 200 });
    }
    expect(s.past.length).toBe(1);
    // a pause starts a new step
    t = updateSetting(t, 'h1', 'title', 'Hello!');
    s = historyReducer(s, { type: 'change', tree: t, mergeKey: 'h1:title', now: 5000 });
    expect(s.past.length).toBe(2);
  });

  it('clears redo after a new change and caps the stack', () => {
    let s = initHistory(tree());
    for (let i = 0; i < HISTORY_LIMIT + 20; i++) {
      s = historyReducer(s, { type: 'change', tree: updateSetting(s.present, 'h1', 'title', `v${i}`) });
    }
    expect(s.past.length).toBe(HISTORY_LIMIT);
    s = historyReducer(s, { type: 'undo' });
    expect(s.future.length).toBe(1);
    s = historyReducer(s, { type: 'change', tree: updateSetting(s.present, 'h1', 'title', 'new') });
    expect(s.future.length).toBe(0);
  });

  it('marks clean after save', () => {
    let s = initHistory(tree());
    s = historyReducer(s, { type: 'change', tree: updateSetting(s.present, 'h1', 'title', 'x') });
    s = historyReducer(s, { type: 'saved' });
    expect(isDirty(s)).toBe(false);
  });
});

describe('widget fields', () => {
  it('uses the real Elementor keys', () => {
    const h = getFieldsFor({ id: '1', elType: 'widget', widgetType: 'heading', settings: {} });
    expect(h.fields[0].path).toBe('title');
    const sp = getFieldsFor({ id: '1', elType: 'widget', widgetType: 'spacer', settings: {} });
    expect(sp.fields[0]).toMatchObject({ path: 'space.size', unitPath: 'space.unit' });
  });

  it('exposes repeater items such as icon-list entries', () => {
    const r = getFieldsFor({ id: '1', elType: 'widget', widgetType: 'icon-list', settings: { icon_list: [{ text: 'A' }, { text: 'B' }] } });
    expect(r.repeater!.items).toHaveLength(2);
    expect(r.repeater!.items[1].fields[0].path).toBe('icon_list.1.text');
  });

  it('guesses readable text fields for unknown widgets and skips style options', () => {
    const f = guessTextFields({ sg_member_name: 'Isla Ivy', sg_member_style: 'title-horizontal', sg_popup_phone: '+1 (234) 567', _margin: 'x', st_title_open_background: 'classic' });
    expect(f.map((x) => x.path).sort()).toEqual(['sg_member_name', 'sg_popup_phone']);
  });

  it('labels nodes with their own text', () => {
    expect(nodeLabel({ id: '1', elType: 'widget', widgetType: 'heading', settings: { title: '<b>Hi</b> there' } })).toBe('Heading: Hi there');
    expect(nodeLabel({ id: '1', elType: 'container' })).toBe('Container');
  });
});

describe('every local kit page', () => {
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const f of readdirSync(dir)) {
      const p = join(dir, f);
      if (statSync(p).isDirectory()) walk(p);
      else if (f.endsWith('.json')) files.push(p);
    }
  };
  walk(join(process.cwd(), 'templates'));

  const pages = files
    .map((f) => {
      try {
        const d = JSON.parse(readFileSync(f, 'utf8'));
        const c = Array.isArray(d?.content) ? d.content : d?.content?.content;
        return Array.isArray(c) ? { f, c: c as EditorNode[] } : null;
      } catch {
        return null;
      }
    })
    .filter(Boolean) as { f: string; c: EditorNode[] }[];

  it('finds the kit pages', () => {
    expect(pages.length).toBeGreaterThan(40);
  });

  it('can compute fields and labels for every element without throwing', () => {
    let headings = 0;
    for (const { c } of pages) {
      const visit = (n: EditorNode) => {
        const { fields } = getFieldsFor(n);
        nodeLabel(n);
        if (n.widgetType === 'heading') {
          headings++;
          expect(getSettingPath(n.settings, fields[0].path)).toBeTypeOf('string');
        }
        n.elements?.forEach(visit);
      };
      c.forEach(visit);
    }
    expect(headings).toBeGreaterThan(200);
  });
});

import { ensureUniqueIds } from './tree';
import { livePatchFor } from './live-patch';

describe('review fixes', () => {
  it('ensureUniqueIds renames repeated ids and keeps unique trees untouched', () => {
    const t = tree();
    expect(ensureUniqueIds(t)).toBe(t);
    const dup: EditorNode[] = [
      { id: 'a', elType: 'container', elements: [{ id: 'x', elType: 'widget', widgetType: 'heading' }] },
      { id: 'a', elType: 'container', elements: [{ id: 'x', elType: 'widget', widgetType: 'heading' }] },
    ];
    const fixed = ensureUniqueIds(dup);
    const ids = [...collectIds(fixed)];
    expect(ids).toHaveLength(4);
    expect(new Set(ids).size).toBe(4);
    expect(fixed[0].id).toBe('a');
    expect(fixed[0].elements![0].id).toBe('x');
  });

  it('livePatchFor targets the rendered text element', () => {
    const h = { id: '1', elType: 'widget', widgetType: 'heading' } as EditorNode;
    expect(livePatchFor(h, 'title', 'Hi')).toEqual({ selector: '.elementor-heading-title', text: 'Hi' });
    expect(livePatchFor(h, 'link.url', 'x')).toBeNull();
    const t = { id: '2', elType: 'widget', widgetType: 'text-editor' } as EditorNode;
    expect(livePatchFor(t, 'editor', '<p>a</p>')).toBeNull(); // needs a sanitizer
    expect(livePatchFor(t, 'editor', '<p>a</p><script>x</script>', (h) => h.replace(/<script.*<\/script>/, ''))).toEqual({ selector: '.elementor-text-editor', html: '<p>a</p>' });
  });

  it('redo never grows the stack past the limit', () => {
    let s = initHistory(tree());
    for (let i = 0; i < HISTORY_LIMIT; i++) s = historyReducer(s, { type: 'change', tree: updateSetting(s.present, 'h1', 'title', `v${i}`) });
    s = historyReducer(s, { type: 'undo' });
    s = historyReducer(s, { type: 'redo' });
    expect(s.past.length).toBeLessThanOrEqual(HISTORY_LIMIT);
  });
});

import { insertSection } from './tree';
describe('insertSection', () => {
  const section: EditorNode = { id: 'h1', elType: 'container', elements: [{ id: 't1', elType: 'widget', widgetType: 'heading', settings: { title: 'New' } }] };
  it('inserts after the top-level block containing the selection, with fresh ids', () => {
    const { tree: next, id } = insertSection(tree(), section, 'b1'); // b1 is inside c1
    expect(next.map((n) => n.id).slice(0, 1)).toEqual(['c1']);
    expect(next[1].id).toBe(id);
    expect(id).not.toBe('h1');
    expect(next[1].elements![0].id).not.toBe('t1');
    expect(next).toHaveLength(3);
  });
  it('appends when nothing is selected', () => {
    const { tree: next, id } = insertSection(tree(), section, null);
    expect(next[next.length - 1].id).toBe(id);
  });
});
