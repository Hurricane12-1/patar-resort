// Labels the controls on a signed-in page. Paste into a browser console, then call
// __uiLabel({ scale: 1.8, names: ['guest first name'], mask: ['.css-selector'] }) and screenshot the viewport.
// Overlays are position:fixed, so call it again after every scroll; numbers stay stable while the page is unchanged.
// Wait about a second after the call before taking the screenshot: the blur is a CSS filter, and a capture taken
// straight away can still show the text inside filled-in fields.
// Emails, phone numbers (except the resort's own), IP addresses, table cells, avatars, filled-in text fields and any
// text containing a name in `names` are blurred and scrubbed from the labels, because the screenshots are committed.
// Runs of 4+ identical controls (row buttons, calendar cells) are drawn once and marked "repeats xN".
// Returns { path, viewport, maskedCount, headings, tables, md } where md is a ready-made markdown table.
(() => {
  const EMAIL = /[\w.+-]+@[\w-]+\.[\w.-]+/g;
  const PHONE = /(?:\+?63[\s-]?|0)9\d{2}[\s-]?\d{3}[\s-]?\d{4}/g;
  const IPV4 = /\b\d{1,3}(?:\.\d{1,3}){3}\b/g;
  const RESORT_PHONE = /\+?63[\s-]?900[\s-]?555[\s-]?0123/g;
  const ACTIONS = new Set(['view', 'edit', 'open', 'details', 'cancel', 'approve', 'reject', 'decline', 'delete', 'remove', 'reply', 'assign', 'resolve', 'close', 'mark', 'print', 'download', 'copy', 'more', 'select', 'check-in', 'check-out', 'confirm', 'refund', 'restore', 'archive', 'message', 'chat', 'call', 'save', 'update', 'reset', 'lift', 'ban', 'unban', 'add', 'show', 'hide', 'expand', 'collapse', 'toggle', 'move', 'reassign', 'escalate', 'review', 'pay', 'request', 'file', 'send']);
  const SEL = 'a[href],button,input:not([type=hidden]),select,textarea,[role="button"],[role="link"],[role="tab"],[role="checkbox"],[role="switch"],[role="menuitem"],[role="combobox"],summary,form,dialog,[role="dialog"],[aria-modal="true"]';
  const COLORS = { button: '#2563EB', link: '#059669', field: '#D97706', dropdown: '#B45309', checkbox: '#7C3AED', tab: '#0891B2', form: '#6B7280', modal: '#DC2626' };

  const scrub = (s, names) => {
    let out = String(s).replace(RESORT_PHONE, '\u0001').replace(EMAIL, '[email]').replace(PHONE, '[phone]').replace(IPV4, '[ip]').replace(/\u0001/g, '+63 900 555 0123');
    for (const n of names) out = out.replace(new RegExp(n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'ig'), '[name]');
    return out;
  };

  const sensitive = (text, names) => {
    const s = String(text).replace(RESORT_PHONE, '');
    EMAIL.lastIndex = 0; PHONE.lastIndex = 0; IPV4.lastIndex = 0;
    return EMAIL.test(s) || PHONE.test(s) || IPV4.test(s) || names.some((n) => s.toLowerCase().includes(n.toLowerCase()));
  };

  const shown = (el) => {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return r.width > 2 && r.height > 2 && cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0.05;
  };

  const inView = (el) => {
    const r = el.getBoundingClientRect();
    if (r.bottom <= 0 || r.right <= 0 || r.top >= innerHeight || r.left >= innerWidth) return false;
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      const cs = getComputedStyle(p);
      if (cs.overflowX === 'visible' && cs.overflowY === 'visible') continue;
      const c = p.getBoundingClientRect();
      if (r.bottom <= c.top || r.top >= c.bottom || r.right <= c.left || r.left >= c.right) return false;
    }
    return true;
  };

  const kindOf = (el) => {
    const tag = el.tagName.toLowerCase();
    const role = el.getAttribute('role');
    if (tag === 'dialog' || role === 'dialog' || el.getAttribute('aria-modal') === 'true') return 'modal';
    if (tag === 'form') return 'form';
    if (tag === 'select' || role === 'combobox') return 'dropdown';
    if (tag === 'input' || tag === 'textarea') {
      const t = (el.getAttribute('type') || 'text').toLowerCase();
      if (t === 'checkbox' || t === 'radio') return 'checkbox';
      if (t === 'submit' || t === 'button' || t === 'reset') return 'button';
      return 'field';
    }
    if (tag === 'a' || role === 'link') return 'link';
    if (role === 'tab') return 'tab';
    if (role === 'checkbox' || role === 'switch') return 'checkbox';
    return 'button';
  };

  const rawName = (el) => {
    const ids = (el.getAttribute('aria-labelledby') || '').split(' ').filter(Boolean);
    const byId = ids.map((id) => (document.getElementById(id) || {}).innerText || '').join(' ');
    let label = '';
    if (el.id) {
      const l = document.querySelector('label[for="' + CSS.escape(el.id) + '"]');
      if (l) label = l.innerText;
    }
    if (!label && el.closest('label')) label = el.closest('label').innerText;
    const isField = el.tagName === 'INPUT' || el.tagName === 'TEXTAREA';
    const selected = el.tagName === 'SELECT' && el.options[el.selectedIndex] ? el.options[el.selectedIndex].text : '';
    const own = el.tagName === 'FORM' || el.tagName === 'DIALOG' || el.getAttribute('role') === 'dialog'
      ? ((el.querySelector('h1,h2,h3,h4,legend') || {}).innerText || '')
      : isField ? '' : el.innerText;
    const buttonValue = el.tagName === 'INPUT' && /^(submit|button|reset)$/i.test(el.type) ? el.value : '';
    return el.getAttribute('aria-label') || byId || label || selected || own || buttonValue || el.getAttribute('placeholder') || el.getAttribute('title') || el.getAttribute('alt') || (el.querySelector('img') || {}).alt || el.getAttribute('name') || '';
  };

  const nameOf = (el, masked, names) => {
    const text = scrub(rawName(el), names).replace(/\s+/g, ' ').trim();
    if (!masked || !text) return text.slice(0, 90);
    const words = text.split(' ');
    if (!ACTIONS.has(words[0].toLowerCase())) return '[row text hidden]';
    return words.slice(0, 2).join(' ').replace(/\d/g, '#');
  };

  const applyMask = (extra, names) => {
    document.querySelectorAll('[data-ui-mask]').forEach((n) => n.removeAttribute('data-ui-mask'));
    if (!document.getElementById('ui-label-mask-style')) {
      const style = document.createElement('style');
      style.id = 'ui-label-mask-style';
      style.textContent = '[data-ui-mask]{filter:blur(6px)!important}';
      document.head.appendChild(style);
    }
    const mark = (el) => { if (el && el.nodeType === 1 && !el.closest('[data-ui-label-overlay]')) el.setAttribute('data-ui-mask', ''); };
    document.querySelectorAll('tbody td, [role="cell"], [role="gridcell"], [class*="avatar" i]').forEach(mark);
    document.querySelectorAll('input, textarea').forEach((el) => {
      const t = (el.getAttribute('type') || 'text').toLowerCase();
      if ((['text', 'email', 'tel', 'search', 'url', 'password', 'number'].includes(t) || el.tagName === 'TEXTAREA') && el.value && el.value.trim()) mark(el);
    });
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (sensitive(node.nodeValue || '', names)) mark(node.parentElement);
    }
    for (const sel of extra || []) document.querySelectorAll(sel).forEach(mark);
    return document.querySelectorAll('[data-ui-mask]').length;
  };

  window.__uiLabel = (opts = {}) => {
    const k = opts.scale || 1;
    const names = (opts.names || []).filter(Boolean);
    document.querySelectorAll('[data-ui-label-overlay]').forEach((n) => n.remove());
    const maskedCount = applyMask(opts.mask, names);

    const seen = new Set();
    const recs = [];
    for (const el of document.querySelectorAll(SEL)) {
      if (seen.has(el) || !shown(el)) continue;
      seen.add(el);
      const masked = Boolean(el.closest('[data-ui-mask]'));
      const kind = kindOf(el);
      const name = nameOf(el, masked, names);
      recs.push({ el, kind, name, key: kind + '|' + name });
    }
    const counts = new Map();
    for (const r of recs) counts.set(r.key, (counts.get(r.key) || 0) + 1);
    const firstDrawn = new Set();
    const kept = [];
    for (const r of recs) {
      const c = counts.get(r.key);
      if (c >= 4 && r.kind !== 'form' && r.kind !== 'modal') {
        if (firstDrawn.has(r.key)) continue;
        firstDrawn.add(r.key);
        r.repeat = c;
      }
      kept.push(r);
    }

    const lines = ['| # | Type | Label | Goes to / state |', '|---|---|---|---|'];
    kept.forEach((r, i) => {
      const n = i + 1;
      const rect = r.el.getBoundingClientRect();
      if (!opts.inventoryOnly && inView(r.el)) {
        const dashed = r.kind === 'form' || r.kind === 'modal';
        const box = document.createElement('div');
        box.setAttribute('data-ui-label-overlay', '');
        box.style.cssText = 'position:fixed;left:' + rect.left + 'px;top:' + rect.top + 'px;width:' + rect.width + 'px;height:' + rect.height + 'px;outline:' + 2 * k + 'px ' + (dashed ? 'dashed' : 'solid') + ' ' + COLORS[r.kind] + ';outline-offset:1px;pointer-events:none;z-index:2147483646;';
        const tag = document.createElement('div');
        tag.setAttribute('data-ui-label-overlay', '');
        tag.textContent = String(n);
        tag.style.cssText = 'position:fixed;left:' + Math.max(0, rect.left - 2) + 'px;top:' + Math.max(0, rect.top - 14 * k) + 'px;background:' + COLORS[r.kind] + ';color:#fff;font:700 ' + 10 * k + 'px/' + 14 * k + 'px Arial,sans-serif;padding:0 ' + 4 * k + 'px;border-radius:3px;pointer-events:none;z-index:2147483647;';
        document.body.appendChild(box);
        document.body.appendChild(tag);
      }
      const notes = [
        r.el.tagName === 'A' ? '`' + scrub(r.el.getAttribute('href') || '', names) + '`' : '',
        r.el.disabled || r.el.getAttribute('aria-disabled') === 'true' ? 'disabled' : '',
        r.repeat ? 'repeats x' + r.repeat : '',
      ].filter(Boolean).join(', ');
      lines.push('| ' + n + ' | ' + r.kind + ' | ' + (r.name.replace(/\|/g, '\\|') || '_(none)_') + ' | ' + notes + ' |');
    });

    const tables = [...document.querySelectorAll('table,[role="table"],[role="grid"]')].filter(shown).map((t) => ({
      columns: [...t.querySelectorAll('th,[role="columnheader"]')].map((h) => scrub((h.innerText || '').replace(/\s+/g, ' ').trim(), names)).filter(Boolean),
      rows: t.querySelectorAll('tbody tr,[role="row"]').length,
    }));
    const headings = [...document.querySelectorAll('h1,h2,h3')].filter(shown).map((h) => scrub((h.innerText || '').replace(/\s+/g, ' ').trim(), names)).filter(Boolean).slice(0, 25);

    return JSON.stringify({ path: location.pathname + location.hash, viewport: innerWidth + 'x' + innerHeight, maskedCount, controls: kept.length, headings, tables, md: lines.join('\n') });
  };

  window.__uiClear = () => {
    document.querySelectorAll('[data-ui-label-overlay]').forEach((n) => n.remove());
    document.querySelectorAll('[data-ui-mask]').forEach((n) => n.removeAttribute('data-ui-mask'));
    return true;
  };

  // __ui(opts) is the entry point to use. It calls __uiLabel, then:
  //   - moves a number inside its box when the box starts under the sticky header,
  //   - drops the outline of any control that another element covers at its centre (header, backdrop),
  //   - leaves out of the table every control whose "kind|label" is listed in opts.omit (shared header and footer),
  //   - returns only the counts when opts.quiet is set.
  window.__ui = (opts = {}) => {
    const out = JSON.parse(window.__uiLabel(opts));
    const k = opts.scale || 1;
    const near = (a, b) => Math.abs(a - b) < 3;
    const ov = [...document.querySelectorAll('[data-ui-label-overlay]')];
    for (let i = 0; i + 1 < ov.length; i += 2) {
      const box = ov[i];
      const tag = ov[i + 1];
      const L = parseFloat(box.style.left);
      const T = parseFloat(box.style.top);
      const W = parseFloat(box.style.width);
      const H = parseFloat(box.style.height);
      const hit = document.elementFromPoint((Math.max(L, 0) + Math.min(L + W, innerWidth)) / 2, (Math.max(T, 0) + Math.min(T + H, innerHeight)) / 2);
      let owner = false;
      for (let e = hit; e && e !== document.body; e = e.parentElement) {
        const r = e.getBoundingClientRect();
        if (near(r.left, L) && near(r.top, T) && near(r.width, W) && near(r.height, H)) { owner = true; break; }
      }
      if (!owner) { box.remove(); tag.remove(); continue; }
      if (T < 0 || (H > 80 && T < 70)) tag.style.top = Math.min(T + H, innerHeight) - 16 * k - 4 + 'px';
    }
    const omit = new Set(opts.omit || []);
    const gone = [];
    out.md = out.md.split('\n').filter((line) => {
      const m = line.match(/^\| (\d+) \| (\w+) \| (.*) \| (.*) \|$/);
      if (!m) return true;
      if (omit.has(m[2] + '|' + m[3])) { gone.push(Number(m[1])); return false; }
      return true;
    }).join('\n');
    out.omitted = gone.join(',');
    if (opts.quiet) return JSON.stringify({ controls: out.controls, omitted: out.omitted });
    return JSON.stringify(out);
  };

  // __uiIn(container, opts) numbers only the controls inside one modal or form (numbers start at 1).
  window.__uiIn = (container, opts) => {
    const orig = document.querySelectorAll;
    document.querySelectorAll = function (s) { return String(s).startsWith('a[href],button') ? container.querySelectorAll(s) : orig.call(document, s); };
    try { return window.__ui(opts); } finally { delete document.querySelectorAll; }
  };

  return 'ready';
})();
