/**
 * Script injected into the editor canvas iframe (the real rendered page).
 *
 * The iframe is sandboxed without same-origin, so the page can't touch the
 * app; it talks to the editor only through postMessage:
 *   iframe → editor: sf-ready, sf-select {id}, sf-scrolled {y}, sf-key {key, mod, shift},
 *                    sf-drop {id, targetId, position}, sf-hit-result {targetId, position}
 *   editor → iframe: sf-highlight {id, scroll}, sf-mode {mode}, sf-scroll {y},
 *                    sf-patch {id, selector, text | html}, sf-hit {x, y} | sf-hit-clear
 * Every message from the iframe carries a per-render nonce; the editor ignores
 * messages without it (e.g. from a page that navigated the iframe away).
 * Messages carry element ids only, nothing sensitive.
 */

export const BRIDGE_MARKER = 'data-sf-bridge';

const BRIDGE_SOURCE = String.raw`
(function () {
  var NONCE = __SF_NONCE__;
  var mode = 'edit';
  var hoverEl = null, selectedEl = null, selectedId = null;
  var style = document.createElement('style');
  style.textContent =
    '[data-id].sf-hover{outline:1px dashed #3b82f6 !important;outline-offset:-1px;cursor:pointer}' +
    '[data-id].sf-selected{outline:2px solid #2563eb !important;outline-offset:-2px}' +
    '#sf-label{position:fixed;z-index:2147483647;pointer-events:none;background:#2563eb;color:#fff;font:600 11px/1.6 system-ui,sans-serif;padding:0 6px;border-radius:3px;display:none;white-space:nowrap}' +
    'html.sf-preview [data-id]{outline:none !important;cursor:auto}' +
    '#sf-drop{position:fixed;z-index:2147483646;pointer-events:none;display:none;border-radius:2px}' +
    '#sf-drop.line{height:4px;background:#2563eb;box-shadow:0 0 0 2px #fff}' +
    '#sf-drop.box{background:rgba(37,99,235,.12);outline:2px dashed #2563eb}' +
    'html.sf-dragging, html.sf-dragging *{cursor:grabbing !important;user-select:none !important}' +
    '.sf-drag-source{opacity:.35}';
  document.head.appendChild(style);
  document.documentElement.classList.add('sf-editing');
  var label = document.createElement('div');
  label.id = 'sf-label';
  document.documentElement.appendChild(label);
  var dropBox = document.createElement('div');
  dropBox.id = 'sf-drop';
  document.documentElement.appendChild(dropBox);

  function post(msg) { msg.nonce = NONCE; try { parent.postMessage(msg, '*'); } catch (e) {} }
  function byId(id) {
    if (!id) return null;
    var sel = '[data-id="' + (window.CSS && CSS.escape ? CSS.escape(String(id)) : String(id).replace(/["\\]/g, '')) + '"]';
    try { return document.querySelector(sel); } catch (e) { return null; }
  }
  function target(ev) {
    var el = ev.target && ev.target.closest ? ev.target.closest('[data-id]') : null;
    return el;
  }
  function nameOf(el) {
    var w = el.getAttribute('data-widget_type');
    if (w) return w.replace(/\.default$/, '');
    return el.getAttribute('data-element_type') || 'element';
  }
  function showLabel(el) {
    var r = el.getBoundingClientRect();
    label.textContent = nameOf(el);
    label.style.display = 'block';
    label.style.left = Math.max(0, r.left) + 'px';
    label.style.top = Math.max(0, r.top - 18) + 'px';
  }

  document.addEventListener('mouseover', function (ev) {
    if (mode !== 'edit' || dragging) return;
    var el = target(ev);
    if (hoverEl && hoverEl !== el) hoverEl.classList.remove('sf-hover');
    hoverEl = el;
    if (el) { el.classList.add('sf-hover'); showLabel(el); } else { label.style.display = 'none'; }
  }, true);
  document.addEventListener('mouseleave', function () { label.style.display = 'none'; }, true);

  document.addEventListener('click', function (ev) {
    if (mode !== 'edit') {
      // In preview, still never leave the page.
      var a = ev.target && ev.target.closest ? ev.target.closest('a[href]') : null;
      if (a) ev.preventDefault();
      return;
    }
    ev.preventDefault();
    ev.stopPropagation();
    if (suppressClick) return;
    var el = target(ev);
    if (el) post({ type: 'sf-select', id: el.getAttribute('data-id') });
    else post({ type: 'sf-select', id: null });
  }, true);
  document.addEventListener('submit', function (ev) { ev.preventDefault(); }, true);

  // Keyboard focus is inside the iframe after a click: forward editor shortcuts.
  document.addEventListener('keydown', function (ev) {
    var k = ev.key;
    var mod = ev.ctrlKey || ev.metaKey;
    var lower = (k || '').toLowerCase();
    var shortcut = (mod && (lower === 'z' || lower === 'y' || lower === 's')) || k === 'Delete' || k === 'Backspace' || k === 'Escape';
    if (!shortcut) return;
    var t = ev.target;
    if (t && t.closest && t.closest('input, textarea, select, [contenteditable="true"]')) return;
    ev.preventDefault();
    post({ type: 'sf-key', key: k, mod: mod, shift: ev.shiftKey });
  }, true);

  // ---- Drag and drop -------------------------------------------------------
  // Press on an element and move it: a blue line (before/after) or a dashed box
  // (inside a container) shows where it lands. A click without moving still selects.
  function isContainer(el) { var t = el.getAttribute('data-element_type'); return t === 'container' || t === 'section' || t === 'column'; }
  function hitAt(x, y, dragged) {
    dropBox.style.display = 'none';
    var under = document.elementFromPoint(x, y);
    var el = under && under.closest ? under.closest('[data-id]') : null;
    while (el && dragged && (el === dragged || dragged.contains(el))) el = el.parentElement && el.parentElement.closest('[data-id]');
    if (!el) return null;
    var r = el.getBoundingClientRect();
    var rel = (y - r.top) / Math.max(1, r.height);
    var pos = rel < 0.5 ? 'before' : 'after';
    // Middle of a container → inside (unless the dragged element already lives directly in it).
    if (isContainer(el) && rel > 0.25 && rel < 0.75 && !(dragged && dragged.parentElement && dragged.parentElement.closest('[data-id]') === el)) pos = 'inside';
    return { el: el, id: el.getAttribute('data-id'), position: pos, rect: r };
  }
  function showDrop(hit) {
    if (!hit) { dropBox.style.display = 'none'; return; }
    var r = hit.rect;
    dropBox.className = hit.position === 'inside' ? 'box' : 'line';
    dropBox.style.left = r.left + 'px';
    dropBox.style.width = r.width + 'px';
    if (hit.position === 'inside') { dropBox.style.top = r.top + 'px'; dropBox.style.height = r.height + 'px'; }
    else { dropBox.style.top = (hit.position === 'before' ? r.top - 2 : r.bottom - 2) + 'px'; dropBox.style.height = ''; }
    dropBox.style.display = 'block';
  }
  var press = null, dragging = null, lastHit = null, suppressClick = false, scrollTick = null;
  document.addEventListener('mousedown', function (ev) {
    if (mode !== 'edit' || ev.button !== 0) return;
    var t = ev.target;
    if (t && t.closest && t.closest('input, textarea, select, [contenteditable="true"]')) return;
    var el = target(ev);
    if (!el) return;
    // Drag the selected element when pressing inside it, else the element under the pointer.
    if (selectedEl && selectedEl.contains(el)) el = selectedEl;
    press = { el: el, x: ev.clientX, y: ev.clientY };
  }, true);
  document.addEventListener('mousemove', function (ev) {
    if (!press) return;
    if (!dragging) {
      if (Math.abs(ev.clientX - press.x) + Math.abs(ev.clientY - press.y) < 8) return;
      dragging = press.el;
      dragging.classList.add('sf-drag-source');
      document.documentElement.classList.add('sf-dragging');
      label.textContent = 'Moving ' + nameOf(dragging);
    }
    ev.preventDefault();
    lastHit = hitAt(ev.clientX, ev.clientY, dragging);
    showDrop(lastHit);
    label.style.display = 'block';
    label.style.left = (ev.clientX + 12) + 'px';
    label.style.top = (ev.clientY + 12) + 'px';
    // Auto-scroll near the top/bottom edge.
    var dy = ev.clientY < 50 ? -18 : ev.clientY > innerHeight - 50 ? 18 : 0;
    if (scrollTick) { clearInterval(scrollTick); scrollTick = null; }
    if (dy) scrollTick = setInterval(function () { scrollBy(0, dy); }, 30);
  }, true);
  function endDrag(drop) {
    if (scrollTick) { clearInterval(scrollTick); scrollTick = null; }
    if (dragging) {
      if (drop && lastHit) post({ type: 'sf-drop', id: dragging.getAttribute('data-id'), targetId: lastHit.id, position: lastHit.position });
      dragging.classList.remove('sf-drag-source');
      document.documentElement.classList.remove('sf-dragging');
      suppressClick = true;
      setTimeout(function () { suppressClick = false; }, 50);
    }
    dropBox.style.display = 'none';
    label.style.display = 'none';
    press = null; dragging = null; lastHit = null;
  }
  document.addEventListener('mouseup', function () { endDrag(true); }, true);
  // Images and links would start the browser's own drag instead of ours.
  document.addEventListener('dragstart', function (ev) { if (mode === 'edit') ev.preventDefault(); }, true);
  document.addEventListener('keydown', function (ev) { if (ev.key === 'Escape' && dragging) { ev.stopPropagation(); endDrag(false); } }, true);
  addEventListener('blur', function () { endDrag(false); });

  function highlight(id, scroll) {
    if (selectedEl) selectedEl.classList.remove('sf-selected');
    selectedId = id;
    selectedEl = byId(id);
    if (selectedEl) {
      selectedEl.classList.add('sf-selected');
      if (scroll) {
        var r = selectedEl.getBoundingClientRect();
        if (r.top < 0 || r.bottom > innerHeight) selectedEl.scrollIntoView({ block: 'center' });
      }
    }
  }

  var scrollTimer = null;
  addEventListener('scroll', function () {
    label.style.display = 'none';
    if (scrollTimer) return;
    scrollTimer = setTimeout(function () { scrollTimer = null; post({ type: 'sf-scrolled', y: scrollY }); }, 150);
  }, { passive: true });

  addEventListener('message', function (ev) {
    if (ev.source !== parent) return;
    var d = ev.data || {};
    if (d.type === 'sf-hit') {
      // Dragging a section from the library over the canvas: show where it would land.
      var hit = hitAt(+d.x || 0, +d.y || 0, null);
      showDrop(hit);
      post({ type: 'sf-hit-result', targetId: hit ? hit.id : null, position: hit ? hit.position : null });
      return;
    }
    if (d.type === 'sf-hit-clear') { dropBox.style.display = 'none'; return; }
    if (d.type === 'sf-highlight') highlight(d.id, !!d.scroll);
    else if (d.type === 'sf-scroll') scrollTo(0, d.y || 0);
    else if (d.type === 'sf-patch') {
      // Fast path while typing: update one element's text without a full re-render.
      var host = byId(d.id);
      var node = host && d.selector ? host.querySelector(d.selector) : host;
      if (node) {
        if (typeof d.text === 'string') node.textContent = d.text;
        else if (typeof d.html === 'string') node.innerHTML = d.html;
      }
    }
    else if (d.type === 'sf-mode') {
      mode = d.mode === 'preview' ? 'preview' : 'edit';
      document.documentElement.classList.toggle('sf-preview', mode === 'preview');
      document.documentElement.classList.toggle('sf-editing', mode === 'edit');
      if (hoverEl) hoverEl.classList.remove('sf-hover');
      label.style.display = 'none';
      if (mode === 'preview' && selectedEl) selectedEl.classList.remove('sf-selected');
      if (mode === 'preview' && typeof window.sfReplayMotion === 'function') window.sfReplayMotion();
      if (mode === 'edit') highlight(selectedId, false);
    }
  });

  post({ type: 'sf-ready' });
})();
`;

/** Add the bridge script to a rendered page (before the last </body>). */
export function injectBridge(html: string, nonce: string): string {
  const tag = `<script ${BRIDGE_MARKER}>${BRIDGE_SOURCE.replace('__SF_NONCE__', JSON.stringify(nonce))}</script>`;
  const at = html.lastIndexOf('</body>');
  return at === -1 ? html + tag : html.slice(0, at) + tag + html.slice(at);
}
