# PRD 02 — A working visual editor

Status: approved to build by Betel ("continue with phase 2"), 1 Dec 2026.

## Problem (Verified in Phase 0, see PROGRESS.md)
The editor crashes on pages with spacers, canvas clicks never select, headings read the wrong field, typing is broken, the canvas does not look like the site, undo/redo and duplicate are unreliable, rich text is destroyed.

## Goal
Open a project → see the real page → click anything → edit it → save → reload shows the edit. No crashes on any local kit page.

## Design
- **Canvas = real renderer** (`renderElementorToHtml`, same as Preview) inside a sandboxed `<iframe srcdoc>` (`sandbox="allow-scripts"`, no same-origin: template code can't touch the app). Re-rendered in the browser on every change (debounced), scroll position kept.
- **Bridge script** injected into the iframe: hover outline + label, click selects (`data-id` → `postMessage`), selected element outlined, links/forms disabled while editing. Parent accepts messages only from that iframe.
- **Single source of truth**: tree + `selectedId`; the selected element is looked up from the tree on every render (fixes stale panel).
- **Pure tree helpers** (`src/lib/editor/tree.ts`, unit-tested): find / update settings / delete / duplicate (fresh Elementor-style ids for the whole copy) / move up-down; all immutable.
- **History reducer** (`src/lib/editor/history.ts`): undo/redo stacks, typing in the same field merges into one step, capped at 100 steps. Keyboard: Ctrl/Cmd+Z, Shift+Ctrl/Cmd+Z, Ctrl/Cmd+S.
- **Widget field map** (`src/lib/editor/widget-fields.ts`): correct Elementor keys — heading `title`, text-editor `editor` (rich text), button `text` + `link.url`, image `image.url` + alt, icon-box / image-box `title_text` + `description_text`, counter `ending_number` + `title`, spacer `space.size`, plus common text color / alignment. Unknown widgets: list their plain-text settings so nothing is uneditable.
- **Rich text**: small editor (bold, italic, link, bullet list) producing sanitized HTML (DOMPurify), never stripping formatting.
- **Device toggle**: desktop 1280 / tablet 768 / phone 390 (renderer already emits responsive CSS).
- **Preview mode**: hides panels and selection.
- **Unsaved-changes warning** on leaving the page.

## Out of scope (later phases)
Drag-and-drop, adding new widgets/sections (Phase 4 section library), version history in the database, inline editing on the canvas, kit global colours in editor (Phase 3 stores kit settings; editor will use them automatically).

## Done when
- Unit tests for tree/history/fields.
- Browser test on every local kit page: loads without errors; click a heading on the canvas → panel shows its real text → typing updates the canvas → undo/redo → duplicate/delete/move work.
- Logged-in test on the Vercel preview: open a project's editor, edit, save, reload, edit persisted.
- Screenshots before/after in `docs/phase2/`.
