/* Bottom bar lens (phones and tablets): the glass highlight slides to the chosen button.
   Billing tabs: it rests on the open tab. Admin actions: it shows on the tapped button, then fades. */
(function () {
  const bar = document.querySelector('body.staff nav') || document.getElementById('hbtns');
  if (!bar) return;
  const tabs = bar.tagName === 'NAV';
  bar.classList.add('dock');
  let timer;
  const place = (b) => {
    if (!b || !b.offsetWidth) return;
    bar.style.setProperty('--x', b.offsetLeft + 'px');
    bar.style.setProperty('--w', b.offsetWidth + 'px');
    bar.classList.add('lens');
  };
  const rest = () => (tabs ? place(bar.querySelector('button.on')) : bar.classList.remove('lens'));
  bar.addEventListener('pointerdown', (e) => { const b = e.target.closest('button'); if (b && b.parentElement === bar) { clearTimeout(timer); place(b); } });
  bar.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b || b.parentElement !== bar) return; place(b); clearTimeout(timer); timer = setTimeout(rest, tabs ? 0 : 900); });
  bar.addEventListener('pointercancel', rest);
  new ResizeObserver(rest).observe(bar);
  rest();
})();

/* "More" menu in the owner portal (phones and tablets): price, theme and unlock, with their names */
(function () {
  const bar = document.getElementById('hbtns'), toggle = document.getElementById('btnMenu');
  if (!bar || !toggle) return;
  const set = (open) => { bar.classList.toggle('open', open); toggle.setAttribute('aria-expanded', String(open)); };
  toggle.addEventListener('click', () => set(!bar.classList.contains('open')));
  document.addEventListener('click', (e) => { if (!e.target.closest('#btnMenu')) set(false); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && bar.classList.contains('open')) { set(false); toggle.focus(); } });
})();
