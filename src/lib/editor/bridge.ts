/**
 * Script injected into the editor canvas iframe (the real rendered page).
 *
 * The iframe is sandboxed without same-origin, so the page can't touch the
 * app; it talks to the editor only through postMessage:
 *   iframe → editor: sf-ready, sf-select {id}, sf-scrolled {y}, sf-key {key, mod, shift}
 *   editor → iframe: sf-highlight {id, scroll}, sf-mode {mode}, sf-scroll {y},
 *                    sf-patch {id, selector, text | html}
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
    'html.sf-preview [data-id]{outline:none !important;cursor:auto}';
  document.head.appendChild(style);
  document.documentElement.classList.add('sf-editing');
  var label = document.createElement('div');
  label.id = 'sf-label';
  document.documentElement.appendChild(label);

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
    if (mode !== 'edit') return;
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
