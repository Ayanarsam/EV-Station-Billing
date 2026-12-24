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
  bar.addEventListener('pointerdown', (e) => { const b = e.target.closest('button'); if (b) { clearTimeout(timer); place(b); } });
  bar.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; place(b); clearTimeout(timer); timer = setTimeout(rest, tabs ? 0 : 900); });
  bar.addEventListener('pointercancel', rest);
  new ResizeObserver(rest).observe(bar);
  rest();
})();
