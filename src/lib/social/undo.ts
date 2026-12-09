/**
 * Undo for "Use photos on my site": the exact values that changed (path → before/after), so undo
 * puts back only what the action changed and keeps everything edited since. A change whose value
 * was edited again afterwards (or whose element was moved or deleted) is left alone.
 * Pure, unit-tested.
 */

export type Path = (string | number)[];

export interface ValueChange {
  /** 'home', or the id of an added page. */
  page: string;
  /** Id of the element the value belongs to (checked on undo, so a moved element is not touched). */
  element?: string;
  /** Where in that page's element list. */
  path: Path;
  before: unknown;
  after: unknown;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** The id of an Elementor element (an object with an id and an elType), else undefined. */
function elementId(v: unknown): string | undefined {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return undefined;
  const o = v as { id?: unknown; elType?: unknown };
  return typeof o.id === 'string' && o.elType !== undefined ? o.id : undefined;
}

/**
 * Smallest differing values between two trees of the same shape (photo placement only changes
 * values; it never adds or removes elements). An object value that only changed some keys is
 * recorded key by key, so an image's url/id/alt are three small changes, not the whole widget.
 */
export function diffValues(before: unknown, after: unknown, page: string, path: Path = [], out: ValueChange[] = [], element?: string): ValueChange[] {
  if (before === after) return out;
  const id = elementId(before) ?? element;
  const bothArrays = Array.isArray(before) && Array.isArray(after);
  const bothObjects = !bothArrays && before && after && typeof before === 'object' && typeof after === 'object' && !Array.isArray(before) && !Array.isArray(after);
  if (bothArrays && before.length === after.length) {
    before.forEach((b, i) => diffValues(b, (after as unknown[])[i], page, [...path, i], out, id));
  } else if (bothObjects) {
    const keys = new Set([...Object.keys(before as object), ...Object.keys(after as object)]);
    for (const k of keys) diffValues((before as Record<string, unknown>)[k], (after as Record<string, unknown>)[k], page, [...path, k], out, id);
  } else if (!same(before, after)) {
    out.push({ page, path, before, after, ...(id ? { element: id } : {}) });
  }
  return out;
}

function getAt(root: unknown, path: Path): unknown {
  let cur = root;
  for (const k of path) {
    if (cur === null || typeof cur !== 'object') return undefined;
    cur = (cur as Record<string | number, unknown>)[k];
  }
  return cur;
}

/** Id of the innermost element on the path (as diffValues records it). */
function elementAt(root: unknown, path: Path): string | undefined {
  let cur = root;
  let id: string | undefined;
  for (const k of path) {
    id = elementId(cur) ?? id;
    if (cur === null || typeof cur !== 'object') return id;
    cur = (cur as Record<string | number, unknown>)[k];
  }
  return id;
}

/** Copy of `root` with `value` at `path` (copies only the objects on the way). `undefined` removes the key. */
function setAt(root: unknown, path: Path, value: unknown): unknown {
  if (!path.length) return value;
  const [k, ...rest] = path;
  const node = (root ?? (typeof k === 'number' ? [] : {})) as Record<string | number, unknown>;
  const copy: Record<string | number, unknown> | unknown[] = Array.isArray(node) ? [...node] : { ...node };
  const next = setAt((node as Record<string | number, unknown>)[k], rest, value);
  if (next === undefined && !Array.isArray(copy)) delete (copy as Record<string | number, unknown>)[k];
  else (copy as Record<string | number, unknown>)[k] = next;
  return copy;
}

/**
 * Put back the "before" values on one page. Values of one object (a picture's url, id and alt)
 * are undone together or not at all: only when all of them are still what the action set, so a
 * picture changed since keeps its own url, id and alt. Counts are per object (per picture).
 */
export function undoChanges<T>(tree: T, changes: ValueChange[]): { tree: T; undone: number; skipped: number } {
  const groups = new Map<string, ValueChange[]>();
  for (const c of changes) {
    const key = `${c.element ?? ''}|${JSON.stringify(c.path.slice(0, -1))}`;
    groups.set(key, [...(groups.get(key) ?? []), c]);
  }
  let out: unknown = tree;
  let undone = 0;
  let skipped = 0;
  for (const group of groups.values()) {
    const ok = group.every((c) => {
      if (!c.path.length) return false;
      // The element must still be there (an index path into a moved/deleted element finds something else or nothing).
      const parent = getAt(out, c.path.slice(0, -1));
      return parent !== null && typeof parent === 'object' && (!c.element || elementAt(out, c.path) === c.element) && same(getAt(out, c.path), c.after);
    });
    if (!ok) { skipped++; continue; }
    for (const c of group) out = setAt(out, c.path, c.before);
    undone++;
  }
  return { tree: out as T, undone, skipped };
}
