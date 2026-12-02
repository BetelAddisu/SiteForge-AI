/**
 * Immutable helpers for an Elementor element tree. Every function returns a
 * new tree and never mutates its input, so undo/redo snapshots stay intact.
 */

export interface EditorNode {
  id: string;
  elType: string;
  widgetType?: string;
  settings?: Record<string, unknown>;
  elements?: EditorNode[];
  [key: string]: unknown;
}

export interface NodeLocation {
  node: EditorNode;
  parent: EditorNode | null;
  siblings: EditorNode[];
  index: number;
  /** Ancestors from the root down to (not including) the node. */
  ancestors: EditorNode[];
}

export function findNode(tree: EditorNode[], id: string): NodeLocation | null {
  const walk = (list: EditorNode[], parent: EditorNode | null, ancestors: EditorNode[]): NodeLocation | null => {
    for (let i = 0; i < list.length; i++) {
      const node = list[i];
      if (node.id === id) return { node, parent, siblings: list, index: i, ancestors };
      if (node.elements?.length) {
        const found = walk(node.elements, node, [...ancestors, node]);
        if (found) return found;
      }
    }
    return null;
  };
  return walk(tree, null, []);
}

/** Map over the tree, replacing the node with `id` by `fn(node)` (or removing it if fn returns null). */
function mapNode(tree: EditorNode[], id: string, fn: (node: EditorNode) => EditorNode | EditorNode[] | null): EditorNode[] {
  let changed = false;
  const walk = (list: EditorNode[]): EditorNode[] => {
    const out: EditorNode[] = [];
    let listChanged = false;
    for (const node of list) {
      if (!changed && node.id === id) {
        changed = true;
        listChanged = true;
        const result = fn(node);
        if (Array.isArray(result)) out.push(...result);
        else if (result) out.push(result);
        continue;
      }
      if (!changed && node.elements?.length) {
        const children = walk(node.elements);
        if (children !== node.elements) {
          listChanged = true;
          out.push({ ...node, elements: children });
          continue;
        }
      }
      out.push(node);
    }
    return listChanged ? out : list;
  };
  return walk(tree);
}

/** Set one setting by dotted path, e.g. "title", "link.url", "space.size", "icon_list.2.text". */
export function setSettingPath(settings: Record<string, unknown> | undefined, path: string, value: unknown): Record<string, unknown> {
  const keys = path.split('.');
  const root: Record<string, unknown> = { ...(settings ?? {}) };
  let cursor: Record<string, unknown> | unknown[] = root;
  for (let i = 0; i < keys.length - 1; i++) {
    const k = keys[i];
    const nextKey = keys[i + 1];
    const current: unknown = (cursor as Record<string, unknown>)[k];
    let copy: Record<string, unknown> | unknown[];
    if (Array.isArray(current)) copy = [...current];
    else if (current && typeof current === 'object') copy = { ...(current as Record<string, unknown>) };
    else copy = /^\d+$/.test(nextKey) ? [] : {};
    (cursor as Record<string, unknown>)[k] = copy;
    cursor = copy;
  }
  (cursor as Record<string, unknown>)[keys[keys.length - 1]] = value;
  return root;
}

export function getSettingPath(settings: Record<string, unknown> | undefined, path: string): unknown {
  let cursor: unknown = settings;
  for (const k of path.split('.')) {
    if (cursor == null || typeof cursor !== 'object') return undefined;
    cursor = (cursor as Record<string, unknown>)[k];
  }
  return cursor;
}

export function updateSetting(tree: EditorNode[], id: string, path: string, value: unknown): EditorNode[] {
  return mapNode(tree, id, (node) => ({ ...node, settings: setSettingPath(node.settings, path, value) }));
}

export function deleteNode(tree: EditorNode[], id: string): EditorNode[] {
  return mapNode(tree, id, () => null);
}

/** Elementor-style id: 7 lowercase hex characters, unique within `taken`. */
export function newElementId(taken: Set<string>, random: () => number = Math.random): string {
  for (;;) {
    const id = Math.floor(random() * 0xfffffff).toString(16).padStart(7, '0');
    if (!taken.has(id)) {
      taken.add(id);
      return id;
    }
  }
}

export function collectIds(tree: EditorNode[], into = new Set<string>()): Set<string> {
  for (const n of tree) {
    into.add(n.id);
    if (n.elements) collectIds(n.elements, into);
  }
  return into;
}

/** Deep copy with fresh ids for the node and all of its children. */
export function cloneWithNewIds(node: EditorNode, taken: Set<string>): EditorNode {
  const copy = JSON.parse(JSON.stringify(node)) as EditorNode;
  const reassign = (n: EditorNode) => {
    n.id = newElementId(taken);
    n.elements?.forEach(reassign);
  };
  reassign(copy);
  return copy;
}

/** Insert a copy right after the original. Returns the new tree and the copy's id. */
export function duplicateNode(tree: EditorNode[], id: string): { tree: EditorNode[]; newId: string | null } {
  const taken = collectIds(tree);
  let newId: string | null = null;
  const next = mapNode(tree, id, (node) => {
    const copy = cloneWithNewIds(node, taken);
    newId = copy.id;
    return [node, copy];
  });
  return { tree: next, newId };
}

export function moveNode(tree: EditorNode[], id: string, direction: 'up' | 'down'): EditorNode[] {
  const loc = findNode(tree, id);
  if (!loc) return tree;
  const target = direction === 'up' ? loc.index - 1 : loc.index + 1;
  if (target < 0 || target >= loc.siblings.length) return tree;
  const reordered = [...loc.siblings];
  [reordered[loc.index], reordered[target]] = [reordered[target], reordered[loc.index]];
  if (!loc.parent) return reordered;
  return mapNode(tree, loc.parent.id, (parent) => ({ ...parent, elements: reordered }));
}

export function countNodes(tree: EditorNode[]): number {
  return tree.reduce((n, el) => n + 1 + (el.elements ? countNodes(el.elements) : 0), 0);
}

/**
 * Give any repeated id a fresh one (first occurrence keeps its id). Pages
 * assembled from several sources can contain duplicates, which would make
 * selection and edits hit the wrong copy. Returns the same array if no
 * duplicates exist.
 */
export function ensureUniqueIds(tree: EditorNode[]): EditorNode[] {
  const all: string[] = [];
  const gather = (list: EditorNode[]) => list.forEach((n) => { all.push(n.id); if (n.elements) gather(n.elements); });
  gather(tree);
  const taken = new Set(all);
  if (taken.size === all.length && all.every((id) => typeof id === 'string' && id)) return tree;
  const seen = new Set<string>();
  const fix = (list: EditorNode[]): EditorNode[] =>
    list.map((n) => {
      let id = n.id;
      if (typeof id !== 'string' || !id || seen.has(id)) id = newElementId(taken);
      seen.add(id);
      const elements = n.elements ? fix(n.elements) : n.elements;
      return id === n.id && elements === n.elements ? n : { ...n, id, ...(elements ? { elements } : {}) };
    });
  return fix(tree);
}

/**
 * Insert a section at the top level of the page: right after the top-level
 * block that contains `afterId` (or at the end when not given/found).
 * Returns the new tree and the inserted node's id.
 */
export function insertSection(tree: EditorNode[], section: EditorNode, afterId?: string | null): { tree: EditorNode[]; id: string } {
  const copy = cloneWithNewIds(section, collectIds(tree));
  let index = tree.length;
  if (afterId) {
    const loc = findNode(tree, afterId);
    if (loc) {
      const topId = loc.ancestors[0]?.id ?? loc.node.id;
      const top = tree.findIndex((n) => n.id === topId);
      if (top !== -1) index = top + 1;
    }
  }
  return { tree: [...tree.slice(0, index), copy, ...tree.slice(index)], id: copy.id };
}

/** Replace the element with the same id (e.g. after an AI rewrite). */
export function replaceNode(tree: EditorNode[], node: EditorNode): EditorNode[] {
  return tree.map((n) => (n.id === node.id ? node : n.elements?.length ? { ...n, elements: replaceNode(n.elements, node) } : n));
}

export type DropPosition = 'before' | 'after' | 'inside';

/** Can `node` hold children (a drop "inside")? Widgets can't. */
export const canContain = (node: EditorNode) => node.elType === 'container' || node.elType === 'section' || node.elType === 'column';

/** Put `node` next to / inside `targetId`. Unknown target → returns the tree unchanged. */
function placeNode(tree: EditorNode[], node: EditorNode, targetId: string, position: DropPosition): EditorNode[] | null {
  const loc = findNode(tree, targetId);
  if (!loc) return null;
  if (position === 'inside') {
    if (!canContain(loc.node)) return null;
    return replaceNode(tree, { ...loc.node, elements: [...(loc.node.elements ?? []), node] });
  }
  const at = position === 'before' ? loc.index : loc.index + 1;
  const siblings = [...loc.siblings.slice(0, at), node, ...loc.siblings.slice(at)];
  if (!loc.parent) return siblings;
  return replaceNode(tree, { ...loc.parent, elements: siblings });
}

/**
 * Drag and drop: move element `id` before/after/inside `targetId`.
 * Refuses (returns the same tree) to drop an element onto itself or into its own children.
 */
export function moveNodeTo(tree: EditorNode[], id: string, targetId: string, position: DropPosition): EditorNode[] {
  if (id === targetId) return tree;
  const loc = findNode(tree, id);
  const target = findNode(tree, targetId);
  if (!loc || !target) return tree;
  if (target.ancestors.some((a) => a.id === id)) return tree; // into its own children
  const without = deleteNode(tree, id);
  return placeNode(without, loc.node, targetId, position) ?? tree;
}

/** Drop a new section (e.g. from the library) at a target; fresh ids. */
export function insertAt(tree: EditorNode[], section: EditorNode, targetId: string, position: DropPosition): { tree: EditorNode[]; id: string } {
  const copy = cloneWithNewIds(section, collectIds(tree));
  const next = placeNode(tree, copy, targetId, position);
  return next ? { tree: next, id: copy.id } : { tree: [...tree, copy], id: copy.id };
}

/** Text that differs between two versions of an element (for "Rewrite with AI" previews). */
export function textChanges(before: EditorNode, after: EditorNode): { before: string; after: string }[] {
  const plain = (v: string) => v.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
  const out: { before: string; after: string }[] = [];
  const cmp = (a: unknown, b: unknown, key = '') => {
    if (typeof a === 'string' && typeof b === 'string') {
      if (a !== b && !/url|link|id$|_id|css|class|color|image/i.test(key)) {
        const [x, y] = [plain(a), plain(b)];
        if (x !== y && (x || y)) out.push({ before: x, after: y });
      }
      return;
    }
    if (Array.isArray(a) && Array.isArray(b)) { a.forEach((v, i) => cmp(v, b[i], key)); return; }
    if (a && b && typeof a === 'object' && typeof b === 'object') for (const k of Object.keys(a as object)) cmp((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], k);
  };
  const walk = (x: EditorNode, y: EditorNode | undefined) => {
    if (!y) return;
    cmp(x.settings, y.settings);
    (x.elements ?? []).forEach((c, i) => walk(c, y.elements?.[i]));
  };
  walk(before, after);
  return out;
}
