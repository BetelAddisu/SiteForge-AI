/**
 * Undo/redo for the editor. Typing into the same field within `mergeWindowMs`
 * becomes one undo step instead of one step per keystroke.
 */
import type { EditorNode } from './tree';

export interface HistoryState {
  past: EditorNode[][];
  present: EditorNode[];
  future: EditorNode[][];
  /** Identifies the last change for merging, e.g. "abc1234:title". */
  lastKey: string | null;
  lastAt: number;
  /** The tree as last saved; undoing back to it makes the editor clean again. */
  saved: EditorNode[];
}

export type HistoryAction =
  | { type: 'change'; tree: EditorNode[]; mergeKey?: string; now?: number }
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'saved'; tree?: EditorNode[] }
  | { type: 'reset'; tree: EditorNode[] };

export const HISTORY_LIMIT = 100;
export const MERGE_WINDOW_MS = 1000;

export function initHistory(tree: EditorNode[]): HistoryState {
  return { past: [], present: tree, future: [], lastKey: null, lastAt: 0, saved: tree };
}

export function historyReducer(state: HistoryState, action: HistoryAction): HistoryState {
  switch (action.type) {
    case 'change': {
      if (action.tree === state.present) return state;
      const now = action.now ?? Date.now();
      const merge =
        action.mergeKey != null &&
        action.mergeKey === state.lastKey &&
        now - state.lastAt < MERGE_WINDOW_MS &&
        state.past.length > 0;
      const past = merge ? state.past : [...state.past, state.present].slice(-HISTORY_LIMIT);
      return {
        ...state,
        past,
        present: action.tree,
        future: [],
        lastKey: action.mergeKey ?? null,
        lastAt: now,
      };
    }
    case 'undo': {
      if (!state.past.length) return state;
      const previous = state.past[state.past.length - 1];
      return {
        ...state,
        past: state.past.slice(0, -1),
        present: previous,
        future: [state.present, ...state.future],
        lastKey: null,
      };
    }
    case 'redo': {
      if (!state.future.length) return state;
      const [next, ...rest] = state.future;
      return {
        ...state,
        past: [...state.past, state.present].slice(-HISTORY_LIMIT),
        present: next,
        future: rest,
        lastKey: null,
      };
    }
    case 'saved':
      return { ...state, saved: action.tree ?? state.present, lastKey: null };
    case 'reset':
      return initHistory(action.tree);
  }
}

export const isDirty = (s: HistoryState) => s.present !== s.saved;
