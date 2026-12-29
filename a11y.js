/* Accessibility helpers: dialog focus handling, button states, labels */
(function () {
  const doc = document, body = doc.body;
  const FOC = 'a[href],button:not([disabled]),input:not([disabled]):not([type=hidden]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';
  const DLG = '.veil, div.lb';
  const openers = new Map(); let was = new Set(), raf = 0, lastOut = null;
  const track = (e) => { const t = e.target.closest && e.target.closest('button,a,[tabindex],input,select,textarea'); if (t && !t.closest(DLG)) lastOut = t; };
  doc.addEventListener('pointerdown', track, true); doc.addEventListener('focusin', track, true);
  const visibleDialogs = () => [...doc.querySelectorAll(DLG)].filter(e => !e.classList.contains('hidden'));
  function dialogs() {
    const now = visibleDialogs(), set = new Set(now);
    [...body.children].forEach(c => {
      if (c.tagName === 'SCRIPT' || c.classList.contains('toast') || c.classList.contains('skip')) return;
      const holds = c.matches(DLG) || c.querySelector('.veil:not(.hidden), div.lb:not(.hidden)');
      c.inert = !!now.length && !holds;
    });
    body.style.overflow = now.length ? 'hidden' : '';
    now.forEach(d => { if (!was.has(d)) {
      openers.set(d, lastOut || doc.activeElement);
      requestAnimationFrame(() => { if (d.contains(doc.activeElement)) return; (d.querySelector('input:not([type=hidden]),select,textarea') || d.querySelector(FOC))?.focus({ preventScroll: true }); });
    } });
    was.forEach(d => { if (!set.has(d)) { const o = openers.get(d); openers.delete(d); if (o && doc.contains(o) && o.focus && !o.closest('[inert]')) o.focus({ preventScroll: true }); } });
    was = set;
  }
  function labels() {
    doc.querySelectorAll('#chips .chip, .seg button, .xseg button, .ropt').forEach(b => b.setAttribute('aria-pressed', b.classList.contains('on')));
    doc.querySelectorAll('nav button').forEach(b => b.classList.contains('on') ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
    doc.querySelectorAll('.seg, .xseg, #chips, #repOpts').forEach(g => { if (!g.getAttribute('role')) g.setAttribute('role', 'group'); });
    doc.querySelectorAll('button[title]:not([aria-label]), a[title]:not([aria-label])').forEach(b => b.setAttribute('aria-label', b.title));
    doc.querySelectorAll('svg:not([aria-hidden])').forEach(s => { s.setAttribute('aria-hidden', 'true'); s.setAttribute('focusable', 'false'); });
    doc.querySelectorAll('.toast:not([role])').forEach(t => { t.setAttribute('role', 'status'); t.setAttribute('aria-live', 'polite'); });
    const skip = doc.getElementById('skipLink'), portal = doc.getElementById('portal');
    if (skip && portal) skip.hidden = portal.classList.contains('hidden');
  }
  const run = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => { dialogs(); labels(); }); };
  new MutationObserver(run).observe(body, { attributes: true, attributeFilter: ['class'], subtree: true, childList: true });
  run();
  doc.addEventListener('keydown', (e) => {
    const d = visibleDialogs().pop(); if (!d) return;
    if (e.key === 'Escape') { setTimeout(() => { if (!d.classList.contains('hidden')) d.querySelector('[id$="Cancel"],[id*="Close"],[id*="close"],[data-close]')?.click(); }, 0); return; }
    if (e.key !== 'Tab') return;
    const f = [...d.querySelectorAll(FOC)].filter(x => x.offsetParent !== null || x === doc.activeElement); if (!f.length) return;
    const a = doc.activeElement, first = f[0], last = f[f.length - 1];
    if (!d.contains(a)) { e.preventDefault(); first.focus(); }
    else if (e.shiftKey && a === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && a === last) { e.preventDefault(); first.focus(); }
  });
})();
