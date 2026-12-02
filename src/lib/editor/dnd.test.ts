import { describe, it, expect } from 'vitest';
import { insertAt, moveNodeTo } from './tree';

const t = () => [
  { id: 'A', elType: 'container', elements: [{ id: 'a1', elType: 'widget' }, { id: 'a2', elType: 'widget' }] },
  { id: 'B', elType: 'container', elements: [{ id: 'b1', elType: 'widget' }] },
] as never;
const shape = (tree: { id: string; elements?: unknown[] }[]): unknown => tree.map((n) => (n.elements ? { [n.id]: shape(n.elements as never) } : n.id));

describe('drag and drop', () => {
  it('moves within and across containers', () => {
    expect(shape(moveNodeTo(t(), 'a2', 'a1', 'before'))).toEqual([{ A: ['a2', 'a1'] }, { B: ['b1'] }]);
    expect(shape(moveNodeTo(t(), 'a1', 'b1', 'after'))).toEqual([{ A: ['a2'] }, { B: ['b1', 'a1'] }]);
    expect(shape(moveNodeTo(t(), 'B', 'A', 'before'))).toEqual([{ B: ['b1'] }, { A: ['a1', 'a2'] }]);
    expect(shape(moveNodeTo(t(), 'a1', 'B', 'inside'))).toEqual([{ A: ['a2'] }, { B: ['b1', 'a1'] }]);
  });
  it('refuses impossible drops', () => {
    const tree = t();
    expect(moveNodeTo(tree, 'A', 'a1', 'after')).toBe(tree); // into its own children
    expect(moveNodeTo(tree, 'a1', 'a1', 'before')).toBe(tree);
    expect(moveNodeTo(tree, 'a1', 'b1', 'inside')).toBe(tree); // widgets hold nothing
    expect(moveNodeTo(tree, 'zz', 'a1', 'before')).toBe(tree);
  });
  it('drops a library section at a target with fresh ids', () => {
    const { tree, id } = insertAt(t(), { id: 'A', elType: 'container', elements: [] } as never, 'B', 'before');
    expect(id).not.toBe('A');
    expect((tree as { id: string }[]).map((n) => n.id)).toEqual(['A', id, 'B']);
  });
});
