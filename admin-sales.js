'use strict';
/* Sales: date range, loading, the list, the chart and meter photos. */
/* ---------- date range ---------- */
function bounds() {
  const now = new Date(), d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (range === 'today') return [iso(d), iso(d)];
  if (range === 'yesterday') { d.setDate(d.getDate() - 1); return [iso(d), iso(d)]; }
  if (range === '7') { const f = new Date(d); f.setDate(f.getDate() - 6); return [iso(f), iso(d)]; }
  if (range === 'month') return [iso(new Date(d.getFullYear(), d.getMonth(), 1)), iso(d)];
  if (range === 'custom') { const f = $('dFrom').value || iso(d), t = $('dTo').value || f; return f <= t ? [f, t] : [t, f]; }
  return ['', ''];
}
/* full calendar month(s) behind the selected dates; a custom range can cover more than one */
function monthBounds() {
  const [f, t] = bounds();
  if (!f) return ['', ''];
  const [y, m] = t.split('-').map(Number);
  return [(range === 'custom' ? f : t).slice(0, 7) + '-01', iso(new Date(y, m, 0))];
}
function monthText([f, t]) {
  if (!f) return 'All time';
  const nice = (s) => new Date(s + 'T12:00:00').toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
  return f.slice(0, 7) === t.slice(0, 7) ? nice(f) : `${nice(f)} to ${nice(t)}`;
}
function rangeText([f, t]) {
  if (!f) return 'All sales';
  const nice = (s) => new Date(s + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  return f === t ? nice(f) : `${nice(f)} to ${nice(t)}`;
}
$('chips').addEventListener('click', (e) => {
  const b = e.target.closest('.chip'); if (!b) return;
  range = b.dataset.r; [...$('chips').children].forEach(x => x.classList.toggle('on', x === b));
  $('customBox').classList.toggle('hidden', range !== 'custom');
  if (range === 'custom' && !$('dFrom').value) { const t = iso(new Date()); $('dFrom').value = t; $('dTo').value = t; }
  load();
});
$('dFrom').addEventListener('change', load); $('dTo').addEventListener('change', load);
$('q').addEventListener('input', (e) => { const v = normCar(e.target.value); if (v !== e.target.value) e.target.value = v; render(); });
$('payF').addEventListener('change', render);

/* ---------- load and show ---------- */
async function load() {
  const btn = $('btnRefresh'); btn.classList.add('spin'); $('portal').classList.add('loading');
  const b = bounds(), mb = monthBounds(), seq = ++loadSeq;
  // the selection already holds the whole month when it starts on the 1st and runs to the end or to today
  const whole = !b[0] || (b[0] === mb[0] && (b[1] === mb[1] || b[1] >= iso(new Date())));
  // dates inside one month: read the month once and pick the selected days from it
  const inMonth = !whole && b[0] >= mb[0] && b[1] <= mb[1];
  try {
    let r, mr = null;
    if (inMonth) {
      mr = await api({ action: 'admin', from: mb[0], to: mb[1] });
      r = !mr.ok ? mr : !mr.capped ? { ...mr, rows: mr.rows.filter(x => x.iso >= b[0] && x.iso <= b[1]) } : await api({ action: 'admin', from: b[0], to: b[1] });
    } else {
      [r, mr] = await Promise.all([
        api({ action: 'admin', from: b[0], to: b[1] }),
        whole ? null : api({ action: 'admin', from: mb[0], to: mb[1] }).catch(() => ({ ok: false })),
      ]);
    }
    if (seq !== loadSeq || !sess.get('pin')) return false;
    if (!r.ok) {
      if (/PIN/.test(r.error || '')) { sess.set('pin', ''); showLogin(r.error); return false; }
      throw new Error(r.error || 'The Sheet refused.');
    }
    if (r.config) { config = { ...r.config, station: STATION }; store.set('config', config); }
    rows = fixRows(r.rows);
    const month = whole ? r : mr;
    monthRows = month.ok ? (whole ? rows : fixRows(month.rows)) : null; monthCapped = !!month.capped;
    $('loginCard').classList.add('hidden'); $('portal').classList.remove('hidden'); $('hbtns').classList.remove('hidden');
    showHead();
    $('rangeLbl').textContent = rangeText(b) + (r.capped ? ' · showing the latest 20,000' : '');
    render();
    syncExpenses();
    return true;
  } catch (e) {
    if (seq !== loadSeq) return false;
    if (!$('portal').classList.contains('hidden')) $('grid').replaceChildren(h('div', { class: 'empty', text: e.network ? 'Could not reach the Sheet. Check the internet and tap Refresh.' : e.message }));
    else showLogin(e.network ? 'Could not reach the Sheet. Check the internet.' : e.message);
    return false;
  } finally { if (seq === loadSeq) { btn.classList.remove('spin'); $('portal').classList.remove('loading'); } }
}
$('btnRefresh').addEventListener('click', load);

function filtered() {
  const q = normCar($('q').value).replace(/[^A-Z0-9]/g, ''), pay = $('payF').value;
  return rows.filter(r => (!q || r.car.replace(/[^A-Z0-9]/g, '').includes(q)) && (!pay || r.payment === pay));
}
function render() {
  const list = filtered();
  const total = list.reduce((s, x) => s + x.amount, 0), cash = list.filter(x => x.payment === 'Cash').reduce((s, x) => s + x.amount, 0);
  $('sTotal').textContent = money(total); $('sCars').textContent = list.length.toLocaleString('en-PK');
  $('sUnits').textContent = fmtU(list.reduce((s, x) => s + x.units, 0)); $('sCash').textContent = money(cash); $('sOnline').textContent = money(total - cash);
  renderExpenses(); renderChart();
  shown = 0; $('grid').replaceChildren();
  if (!list.length) { $('grid').appendChild(h('div', { class: 'empty', text: 'No sales for this selection.' })); $('btnMore').classList.add('hidden'); return; }
  more();
}
/* the Sheet's date ('27 Dec 2026', 27/12/2026, a full date string or 2026-12-27) as 2026-12-27 */
function dayKey(v) {
  const s = String(v == null ? '' : v).trim();
  if (/^\d{4}-\d\d-\d\d$/.test(s)) return s;
  const p = (n) => String(n).padStart(2, '0');
  let m = s.match(/^(\d{1,2})[ -]([A-Za-z]{3})[a-z]*[ -](\d{4})/);
  if (m) { const mo = 'janfebmaraprmayjunjulaugsepoctnovdec'.indexOf(m[2].toLowerCase()); if (mo >= 0 && mo % 3 === 0) return `${m[3]}-${p(mo / 3 + 1)}-${p(m[1])}`; }
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (m) return `${m[3]}-${p(m[2])}-${p(m[1])}`;
  const d = new Date(s); return isNaN(d) ? '' : iso(d);
}
/* sales per day of the viewed month (per month for "All"), drawn from the rows already loaded */
function renderChart() {
  const fig = $('chart'), mb = monthBounds(), b = bounds();
  fig.classList.toggle('hidden', !monthRows || !monthRows.length);
  if (!monthRows || !monthRows.length) return;
  const sums = new Map(), byMonth = !mb[0], len = byMonth ? 7 : 10;
  for (const r of monthRows) { const k = dayKey(r.date).slice(0, len); if (!k) continue; sums.set(k, (sums.get(k) || 0) + (Number(r.amount) || 0)); }
  let keys = [...sums.keys()].sort();
  if (!byMonth) { keys = []; for (const d = new Date(mb[0] + 'T12:00:00'); iso(d) <= mb[1]; d.setDate(d.getDate() + 1)) keys.push(iso(d)); }
  const max = Math.max(1, ...sums.values());
  const label = (k) => new Date((byMonth ? k + '-01' : k) + 'T12:00:00').toLocaleDateString('en-GB', byMonth ? { month: 'short', year: 'numeric' } : { day: 'numeric', month: 'short' });
  const bars = h('div', { class: 'bars' }, ...keys.map((k, i) => {
    const v = sums.get(k) || 0, sel = !byMonth && range !== 'month' && k >= b[0] && k <= b[1];
    const el = h('i', { class: v ? (sel ? 'v sel' : 'v') : '', title: `${label(k)}: ${money(v)}` });
    el.style.height = (v / max * 100) + '%'; return el;
  }));
  const title = byMonth ? 'Sales by month' : 'Daily sales';
  bars.setAttribute('role', 'img'); bars.setAttribute('aria-label', `${title}. Highest ${money(max)}. ` + keys.filter(k => sums.get(k)).map(k => `${label(k)} ${money(sums.get(k))}`).join(', '));
  fig.replaceChildren(h('figcaption', null, h('span', { text: title }), h('span', { text: 'Best ' + money(max) })), bars,
    h('div', { class: 'axis' }, h('span', { text: label(keys[0]) }), h('span', { text: label(keys[keys.length - 1]) })));
}

function more() {
  const list = filtered(); const frag = document.createDocumentFragment();
  for (const r of list.slice(shown, shown + PAGE)) frag.appendChild(card(r));
  shown = Math.min(list.length, shown + PAGE);
  $('grid').appendChild(frag);
  $('btnMore').classList.toggle('hidden', shown >= list.length);
  $('btnMore').textContent = `Show more (${list.length - shown} left)`;
}
$('btnMore').addEventListener('click', more);

function card(r) {
  const ph = h('button', { class: 'ph', type: 'button', title: 'View meter photo' });
  if (r.photoId) {
    const img = h('img', { alt: `Meter photo for ${r.car}`, loading: 'lazy', decoding: 'async', src: thumb(r.photoId, 600) });
    // private photos do not load from Drive directly: ask the Sheet for them
    img.addEventListener('error', () => {
      const gone = () => { img.remove(); ph.appendChild(h('span', { class: 'noimg', text: 'Photo: open in Drive' })); };
      if (img.src.startsWith('data:')) return gone();
      fetchPhoto(r.photoId).then(d => { if (d) img.src = d; else gone(); });
    });
    ph.appendChild(img);
  } else ph.appendChild(h('span', { class: 'noimg', text: 'No photo' }));
  ph.appendChild(h('span', { class: 'bill', text: r.bill }));
  if (r.photoId || r.photo) {
    const z = h('span', { class: 'zoom' }); z.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="11" cy="11" r="6"/><path d="m16 16 4 4M11 8.5v5M8.5 11h5"/></svg>';
    ph.appendChild(z);
    ph.addEventListener('click', () => openPhoto(r));
  }
  const kids = [
    h('div', { class: 'l1' }, h('span', { class: 'plate', text: r.car }), h('span', { class: 'amt', text: money(r.amount) })),
    h('div', { class: 'meta', text: `${r.date}, ${r.time}` }),
    h('div', { class: 'meta', text: `${fmtU(r.units)} kWh × ${price(r.rate)}` }),
    h('div', { class: 'l3' }, h('span', { class: 'pay' + (r.payment === 'Cash' ? ' cash' : ''), text: r.payment }), (r.staff || r.phone) ? h('span', { class: 'who', text: [r.staff, r.phone].filter(Boolean).join(' · ') }) : null, editBtn(r), delBtn(r)),
  ];
  if (r.note) kids.push(h('div', { class: 'note', text: r.note }));
  return h('article', { class: 'sale' }, ph, h('div', { class: 'sb' }, ...kids));
}

/* two at a time, so a long list does not flood the Sheet */
const photoCache = new Map(), photoQueue = []; let photoBusy = 0;
function fetchPhoto(id) {
  if (!photoCache.has(id)) photoCache.set(id, new Promise((res) => { photoQueue.push({ id, res }); pumpPhotos(); }));
  return photoCache.get(id);
}
function pumpPhotos() {
  while (photoBusy < 2 && photoQueue.length) {
    const { id, res } = photoQueue.shift(); photoBusy++;
    (sess.get('pin') ? api({ action: 'photo', id }) : Promise.resolve({}))
      .then(r => (r.ok && r.data) || '', () => '')
      .then(d => { if (!d) photoCache.delete(id); res(d); photoBusy--; pumpPhotos(); });
  }
}

/* ---------- photo viewer ---------- */
function openPhoto(r) {
  $('lbTitle').textContent = `${r.bill} · ${r.car} · ${fmtU(r.units)} kWh · ${money(r.amount)}`;
  $('lbOpen').href = r.photo || (r.photoId ? `https://drive.google.com/file/d/${encodeURIComponent(r.photoId)}/view` : '#');
  const big = $('lbImg'), id = r.photoId;
  big.onerror = () => { big.onerror = null; fetchPhoto(id).then(d => { if (d && !$('lb').classList.contains('hidden')) big.src = d; }); };
  big.src = id ? thumb(id, 1600) : '';
  $('lbImg').classList.toggle('hidden', !r.photoId);
  $('lb').classList.remove('hidden'); $('lbClose').focus();
}
$('lb').addEventListener('click', (e) => { if (e.target === $('lb') || e.target.classList.contains('lb-img')) closePhoto(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('lb').classList.contains('hidden')) closePhoto(); });
