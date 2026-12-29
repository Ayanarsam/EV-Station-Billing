'use strict';
// The owner PIN is not stored in this page; it is forgotten as soon as you leave the portal.

const sess = { get(k) { try { return sessionStorage.getItem('ev_' + k) || ''; } catch (e) { return ''; } }, set(k, v) { try { v ? sessionStorage.setItem('ev_' + k, v) : sessionStorage.removeItem('ev_' + k); } catch (e) {} } };

const fmtU = (n) => (Number(n) || 0).toLocaleString('en-PK', { maximumFractionDigits: 2 });
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const normCar = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9 -]/g, '').slice(0, 15);
const thumb = (id, w) => `https://drive.google.com/thumbnail?id=${encodeURIComponent(id)}&sz=w${w}`;

let rows = [], shown = 0, range = 'today';
/* every sale of the month being viewed: expenses come out of this, not out of one day's sales */
let monthRows = null, monthCapped = false, loadSeq = 0;
const PAGE = 60;

/* the same id the billing app uses: a phone that has logged in before is not locked out by other people's wrong PINs */
let device = store.get('device', '');
if (!device) { device = crypto.randomUUID(); store.set('device', device); }
async function api(body) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 45000);
  try {
    const res = await fetch(SCRIPT_URL, { method: 'POST', body: JSON.stringify({ pin: sess.get('pin'), device, ...body }), headers: { 'Content-Type': 'text/plain;charset=utf-8' }, signal: ctl.signal, redirect: 'follow' });
    return await res.json();
  } catch (e) { e.network = true; throw e; } finally { clearTimeout(t); }
}

function showHead() {
  $('title').textContent = STATION + ' · Admin';
  document.title = STATION + ' · Admin';
  $('sub').textContent = config.rate ? `Every sale with its meter photo · current price ${price(config.rate)} per kWh` : 'Every sale with its meter photo';
}

/* ---------- login ---------- */
function showLogin(err) {
  $('portal').classList.add('hidden'); $('hbtns').classList.add('hidden'); $('loginCard').classList.remove('hidden');
  const m = $('loginMsg'); m.textContent = err || ''; m.classList.toggle('hidden', !err);
  $('pinIn').focus();
}
async function login() {
  const p = $('pinIn').value.trim();
  if (p.length < 4) return showLogin('Enter your owner PIN.');
  sess.set('pin', p);
  const btn = $('btnLogin'); btn.disabled = true; btn.textContent = 'Opening…';
  const ok = await load();
  btn.disabled = false; btn.textContent = 'Open admin portal';
  if (ok) $('pinIn').value = '';
}
$('btnLogin').addEventListener('click', login);
$('pinIn').addEventListener('keydown', (e) => { if (e.key === 'Enter') login(); });
/* forget the PIN and everything on screen; loads still on their way are thrown away */
function lock() {
  loadSeq++; sess.set('pin', ''); rows = []; monthRows = null;
  if (expSync === 'on') { expenses = expenses.filter(e => !e.synced); saveExp(); }   // salaries do not stay on the phone; unsent ones are kept
  $('btnRefresh').classList.remove('spin'); $('portal').classList.remove('loading');
  document.querySelectorAll('.veil, div.lb').forEach(v => v.classList.add('hidden'));
  for (const id of ['grid', 'dList', 'xList', 'devList', 'chart']) $(id).replaceChildren();
  for (const id of ['sTotal', 'sCars', 'sUnits', 'sCash', 'sOnline', 'sExp', 'sSal', 'sNet', 'sNetSub']) $(id).textContent = '';
  $('lbImg').removeAttribute('src');
  showLogin();
}
$('btnLock').addEventListener('click', lock);
/* leaving the page (Billing, back, reload) locks too */
window.addEventListener('pagehide', () => { if (sess.get('pin')) lock(); });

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

/* ---------- change the price (needs the price PIN; the owner PIN of this login is sent along) ---------- */
$('btnPrice').addEventListener('click', () => {
  $('pNow').textContent = config.rate ? `Current price: ${price(config.rate)} per kWh` : 'No price set yet';
  $('newRate').value = config.rate || ''; $('pricePin').value = ''; $('priceMsg').classList.add('hidden');
  $('priceVeil').classList.remove('hidden'); $('newRate').focus(); $('newRate').select();
});
$('newRate').addEventListener('input', (e) => { let v = e.target.value.replace(/[^0-9.,]/g, ''); const i = v.indexOf('.'); if (i !== -1) v = v.slice(0, i + 1) + v.slice(i + 1).replace(/[.,]/g, '').slice(0, 2); if (v !== e.target.value) e.target.value = v; });
$('btnSetRate').addEventListener('click', async () => {
  const rate = parseNum($('newRate').value), pp = $('pricePin').value.trim(), m = $('priceMsg');
  const fail = (t) => { m.textContent = t; m.classList.remove('hidden'); };
  if (!(rate > 0 && rate <= 1000)) return fail('Enter a price between 1 and 1000.');
  if (pp.length < 3) return fail('Enter the price PIN.');
  const btn = $('btnSetRate'); btn.disabled = true; btn.textContent = 'Saving…';
  try {
    const r = await api({ action: 'setRate', rate, pin: pp, ownerPin: sess.get('pin') });
    if (!r.ok) return fail(r.error || 'The Sheet refused the change.');
    config = { ...r.config, station: STATION }; store.set('config', config); showHead();
    $('priceVeil').classList.add('hidden');
    const t = $('sub'); t.textContent = `Price changed to ${price(config.rate)} per kWh`; setTimeout(showHead, 4000);
  } catch (e) { fail('No internet. Try again when online.'); }
  finally { btn.disabled = false; btn.textContent = 'Save new price'; }
});

/* ---------- expenses and staff salaries (kept on this phone, and in the Sheet once its script supports it) ---------- */
const EXP_KEY = 'expenses2';
let expenses = store.get(EXP_KEY, []); if (!Array.isArray(expenses)) expenses = [];
let expSync = 'unknown', xType = 'expense';
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const saveExp = () => store.set(EXP_KEY, expenses);
const unknownAction = (e) => /unknown|unsupported|not supported|invalid action/i.test(e || '');
const niceDate = (s) => new Date(s + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const inRange = (e, b) => !b[0] || (e.date >= b[0] && e.date <= b[1]);

/* older versions saved expenses per date range: move them into the one list, once */
(function migrate() {
  try {
    const keys = []; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.indexOf('ev_exp_') === 0) keys.push(k); }
    let moved = false;
    for (const k of keys) {
      let arr = []; try { arr = JSON.parse(localStorage.getItem(k)); } catch (e) {}
      const parts = k.slice(7).split('_'), date = /^\d{4}-\d\d-\d\d$/.test(parts[0]) ? parts[0] : iso(new Date());
      if (Array.isArray(arr)) for (const x of arr) if (x && Number(x.amount) > 0) { expenses.push({ id: uid(), date, type: 'expense', name: String(x.name || 'Expense').slice(0, 40), amount: Number(x.amount), note: '' }); moved = true; }
      localStorage.removeItem(k);
    }
    if (moved) saveExp();
  } catch (e) {}
})();

function expTotals() {
  const b = bounds(), items = expenses.filter(e => inRange(e, b)).sort((p, q) => q.date.localeCompare(p.date) || q.id.localeCompare(p.id));
  const sum = (f) => items.filter(f).reduce((s, x) => s + Number(x.amount), 0);
  const exp = sum(x => x.type !== 'salary'), sal = sum(x => x.type === 'salary'), sales = rows.reduce((s, x) => s + (Number(x.amount) || 0), 0);
  return { b, items, exp, sal, sales, month: monthTotals() };
}
/* what is left = the whole month's sales minus the whole month's expenses and salaries */
function monthTotals() {
  const b = monthBounds(), items = expenses.filter(e => inRange(e, b));
  const sum = (f) => items.filter(f).reduce((s, x) => s + Number(x.amount), 0);
  const exp = sum(x => x.type !== 'salary'), sal = sum(x => x.type === 'salary');
  const sales = monthRows ? monthRows.reduce((s, x) => s + (Number(x.amount) || 0), 0) : null;
  return { b, exp, sal, sales, net: sales === null ? null : sales - exp - sal };
}
const moneyOr = (v) => v === null ? '—' : money(v);
function syncText() {
  return expSync === 'on' ? 'Saved in the Sheet, so every phone sees the same list.' : expSync === 'off' ? 'Saved on this phone only. Add the Sheet script update to share them across phones.' : 'Saved on this phone.';
}
function fillExpList(box, items) {
  box.replaceChildren();
  if (!items.length) { box.appendChild(h('div', { class: 'xempty', text: 'No expenses or salaries saved for these dates yet.' })); return; }
  for (const it of items) {
    const del = h('button', { class: 'xdel', type: 'button', text: '×' }); del.setAttribute('aria-label', 'Delete ' + it.name);
    let armed = 0;
    del.addEventListener('click', () => {
      if (!armed) { armed = setTimeout(() => { armed = 0; del.classList.remove('armed'); del.textContent = '×'; }, 3000); del.classList.add('armed'); del.textContent = 'Delete?'; return; }
      clearTimeout(armed); removeExp(it.id);
    });
    const meta = h('small', null, h('span', { class: 'xtag' + (it.type === 'salary' ? ' sal' : ''), text: it.type === 'salary' ? 'Salary' : 'Expense' }), document.createTextNode(niceDate(it.date) + (it.note ? ' · ' + it.note : '')));
    box.appendChild(h('div', { class: 'xitem' }, h('div', { class: 'xi' }, h('b', { text: it.name }), meta), h('span', { class: 'xamt', text: money(it.amount) }), del));
  }
}
function renderExpenses() {
  const t = expTotals();
  const m = t.month;
  $('sExp').textContent = money(t.exp); $('sSal').textContent = money(t.sal); $('sNet').textContent = moneyOr(m.net); $('sNetBox').classList.toggle('neg', m.net < 0);
  $('sNetLbl').textContent = `Remaining · ${monthText(m.b)}`;
  $('sNetSub').textContent = m.sales === null ? 'Could not load this month’s sales. Tap Refresh.' : `Sales ${money(m.sales)} − expenses & salaries ${money(m.exp + m.sal)}` + (monthCapped ? ' · latest 20,000 sales only' : '');
  fillExpList($('dList'), t.items); $('dSync').textContent = syncText();
  if (!$('expVeil').classList.contains('hidden')) {
    $('xRange').textContent = monthText(m.b);
    $('xSales').textContent = moneyOr(m.sales); $('xExp').textContent = money(m.exp); $('xSal').textContent = money(m.sal); $('xLeft').textContent = moneyOr(m.net);
    $('xRem').classList.toggle('neg', m.net < 0);
    fillExpList($('xList'), t.items); $('xSync').textContent = syncText();
  }
}
function names() {
  const set = new Set(xType === 'salary' ? rows.map(r => r.staff).filter(Boolean) : ['Electricity bill', 'Rent', 'Maintenance', 'Internet', 'Other']);
  expenses.filter(e => (e.type === 'salary') === (xType === 'salary')).forEach(e => set.add(e.name));
  $('xNames').replaceChildren(...[...set].slice(0, 30).map(v => h('option', { value: v })));
}
/* saved staff names (salary section) */
let staff = store.get('staff', []);
const att = (el, a) => { for (const k in a) el.setAttribute(k, a[k]); return el; };
function renderStaff() {
  const box = $('xStaff'); box.classList.toggle('hidden', xType !== 'salary'); if (xType !== 'salary') return;
  const cur = $('xName').value.trim().toLowerCase();
  const chips = staff.map(n => {
    const c = h('span', { class: 'xchip' + (n.toLowerCase() === cur ? ' on' : '') }, att(h('button', { type: 'button', text: n }), { 'data-pick': n }), att(h('button', { type: 'button', class: 'xx', text: '\u00d7' }), { 'data-del': n, 'aria-label': 'Remove ' + n }));
    return c;
  });
  chips.push(h('span', { class: 'xchip add' }, att(h('button', { type: 'button', text: '+ Add name' }), { 'data-add': '1' })));
  $('xChips').replaceChildren(...chips);
}
$('xChips').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.pick) { $('xName').value = b.dataset.pick; renderStaff(); $('xAmt').focus(); }
  else if (b.dataset.del) { staff = staff.filter(n => n !== b.dataset.del); store.set('staff', staff); renderStaff(); }
  else if (b.dataset.add) { $('xAddRow').classList.remove('hidden'); $('xNewName').focus(); }
});
function saveStaffName() {
  const n = $('xNewName').value.trim().replace(/\s+/g, ' ');
  if (!n) { $('xNewName').focus(); return; }
  if (!staff.some(x => x.toLowerCase() === n.toLowerCase())) { staff.push(n); store.set('staff', staff); }
  $('xNewName').value = ''; $('xAddRow').classList.add('hidden'); $('xName').value = n; renderStaff(); $('xAmt').focus();
}
$('xNewSave').addEventListener('click', saveStaffName);
$('xNewName').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); saveStaffName(); } });
$('xName').addEventListener('input', () => { if (xType === 'salary') renderStaff(); });
function setType(t) {
  xType = t; [...$('xType').children].forEach(x => x.classList.toggle('on', x.dataset.t === t));
  $('xName').placeholder = t === 'salary' ? 'Staff member name' : 'What was it for? (e.g. Electricity)';
  $('xAdd').textContent = t === 'salary' ? 'Save salary' : 'Save expense'; names(); renderStaff();
}
$('xType').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) setType(b.dataset.t); });
function openExp() {
  $('xName').value = ''; $('xAmt').value = ''; $('xNote').value = ''; $('xDate').value = iso(new Date()); $('xMsg').classList.add('hidden');
  setType('expense'); $('expVeil').classList.remove('hidden'); renderExpenses(); $('xName').focus();
}
$('btnExp').addEventListener('click', openExp); $('btnAddExp').addEventListener('click', openExp);
const closeExp = () => $('expVeil').classList.add('hidden');
$('xClose').addEventListener('click', closeExp);
$('expVeil').addEventListener('click', (e) => { if (e.target === $('expVeil')) closeExp(); });
$('xAmt').addEventListener('input', (e) => { let v = e.target.value.replace(/,/g, '').replace(/[^0-9.]/g, ''); const i = v.indexOf('.'); if (i !== -1) v = v.slice(0, i + 1) + v.slice(i + 1).replace(/\./g, '').slice(0, 2); if (v !== e.target.value) e.target.value = v; });
const xmsg = (t, err) => { const m = $('xMsg'); m.textContent = t; m.classList.toggle('err', !!err); m.classList.remove('hidden'); };
function addExp() {
  const name = $('xName').value.trim(), amount = parseFloat($('xAmt').value), date = $('xDate').value || iso(new Date());
  if (!name) { xmsg(xType === 'salary' ? 'Enter the staff member name.' : 'Enter what the expense was for.', true); $('xName').focus(); return; }
  if (!(amount > 0)) { xmsg('Enter the amount.', true); $('xAmt').focus(); return; }
  const e = { id: uid(), date, type: xType, name, amount, note: $('xNote').value.trim() };
  expenses.push(e); saveExp();
  $('xName').value = ''; $('xAmt').value = ''; $('xNote').value = ''; renderStaff();
  xmsg(inRange(e, monthBounds()) ? 'Saved and deducted from this month’s sales.' : `Saved for ${niceDate(date)}. It is outside the month you are viewing.`);
  renderExpenses(); pushExp(e); $('xName').focus();
}
$('xAdd').addEventListener('click', addExp);
$('xAmt').addEventListener('keydown', (e) => { if (e.key === 'Enter') addExp(); });
$('xName').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('xAmt').focus(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeExp(); });

/* sharing with the Sheet (works once the Sheet script has the expense actions) */
async function pushExp(e) {
  if (expSync === 'off') return;
  try {
    const r = await api({ action: 'saveExpense', expense: { id: e.id, date: e.date, type: e.type, name: e.name, amount: e.amount, note: e.note } });
    if (r.ok) { e.synced = true; expSync = 'on'; saveExp(); renderExpenses(); }
    else if (unknownAction(r.error)) { expSync = 'off'; renderExpenses(); }
  } catch (x) { /* offline: it is pushed on the next refresh */ }
}
async function removeExp(id) {
  expenses = expenses.filter(x => x.id !== id); saveExp(); renderExpenses();
  if (expSync === 'off') return;
  try { const r = await api({ action: 'deleteExpense', id }); if (r.ok) return; if (unknownAction(r.error)) { expSync = 'off'; renderExpenses(); return; } } catch (x) {}
  store.set('exp_del', [...new Set([...store.get('exp_del', []), id])]);
}
let syncing = false;
async function syncExpenses() {
  if (syncing) return; syncing = true;
  try {
    const before = new Set(expenses.map(e => e.id));   // anything added while we wait must stay
    const r = await api({ action: 'listExpenses' });
    if (!sess.get('pin')) return;
    if (!r.ok) { if (unknownAction(r.error)) { expSync = 'off'; renderExpenses(); } return; }
    expSync = 'on';
    const pend = new Set(store.get('exp_del', []));
    for (const id of [...pend]) { try { const d = await api({ action: 'deleteExpense', id }); if (d.ok) pend.delete(id); } catch (x) {} }
    store.set('exp_del', [...pend]);
    const server = (r.expenses || []).filter(x => x && !pend.has(String(x.id))).map(x => ({ id: String(x.id), date: String(x.date).slice(0, 10), type: x.type === 'salary' ? 'salary' : 'expense', name: String(x.name || ''), amount: Number(x.amount) || 0, note: String(x.note || ''), synced: true }));
    const have = new Set(server.map(x => x.id)), local = expenses.filter(x => !have.has(x.id) && !pend.has(x.id) && (!x.synced || !before.has(x.id)));
    expenses = server.concat(local); saveExp(); renderExpenses();
    for (const e of local) if (!e.synced) await pushExp(e);
  } catch (x) { /* offline: keep what is on this phone */ }
  finally { syncing = false; }
}
/* back online, or the portal reopened: send expenses saved offline and reload the figures */
const loggedIn = () => !$('portal').classList.contains('hidden') && !!sess.get('pin');
const unsent = () => expSync !== 'off' && (expenses.some(e => !e.synced) || store.get('exp_del', []).length > 0);
/* lock by itself after 5 minutes without a touch, so an unattended phone does not stay open */
const IDLE_MS = 5 * 60000;
let lastTouch = Date.now();
function idleLock() {
  if (!loggedIn() || Date.now() - lastTouch < IDLE_MS) return;
  closeEdit(); closeDel(); closePhoto();
  document.querySelectorAll('.veil').forEach(v => v.classList.add('hidden'));
  $('btnLock').click();
}
/* check first, then count the touch: the first tap after a long break must not keep the portal open */
for (const ev of ['pointerdown', 'keydown', 'scroll']) document.addEventListener(ev, () => { idleLock(); lastTouch = Date.now(); }, { capture: true, passive: true });
document.addEventListener('visibilitychange', idleLock);
setInterval(idleLock, 15000);
window.addEventListener('online', () => { if (loggedIn()) load(); });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && loggedIn() && navigator.onLine) load(); });
setInterval(() => { if (loggedIn() && navigator.onLine && unsent()) syncExpenses(); }, 30000);

/* ---------- phones that bill: see them, block or unblock ---------- */
const devFail = (t) => { $('devMsg').textContent = t; $('devMsg').classList.toggle('hidden', !t); };
async function devCall(body) {
  devFail('');
  try {
    const r = await api(body);
    if (!r.ok) return devFail(unknownAction(r.error) ? 'The Sheet script does not have the phones update yet.' : (r.error || 'The Sheet refused.'));
    drawDevices(r.devices || []);
  } catch (e) { devFail('No internet. Try again when online.'); }
}
function drawDevices(list) {
  if (!list.length) return $('devList').replaceChildren(h('div', { class: 'empty', text: 'No phones seen yet. A phone appears once it opens the billing app.' }));
  $('devList').replaceChildren(...list.map(d => {
    const b = h('button', { class: 'btn' + (d.blocked ? '' : ' btn-red'), type: 'button', text: d.blocked ? 'Unblock' : 'Block' });
    b.addEventListener('click', () => {
      if (!d.blocked && !confirm(`Block this ${d.kind}${d.staff ? ' used by ' + d.staff : ''}? It can no longer save bills.`)) return;
      b.disabled = true; devCall({ action: 'setDevice', id: d.id, blocked: !d.blocked }).finally(() => { b.disabled = false; });
    });
    return h('div', { class: 'xitem' }, h('div', { class: 'xi' }, h('b', { text: `${d.staff || 'No name yet'} · ${d.kind}${d.blocked ? ' · Blocked' : ''}` }), h('small', { text: `Last used ${d.lastSeen} · ID ${d.id.slice(0, 4)}` })), b);
  }));
}
$('btnDev').addEventListener('click', () => { $('devList').replaceChildren(h('div', { class: 'empty', text: 'Loading…' })); $('devVeil').classList.remove('hidden'); devCall({ action: 'listDevices' }); });
$('devClose').addEventListener('click', () => $('devVeil').classList.add('hidden'));
$('devVeil').addEventListener('click', (e) => { if (e.target === $('devVeil')) $('devVeil').classList.add('hidden'); });

/* ---------- change a bill's amount (owner only: needs the owner PIN typed again; the Sheet checks it too) ---------- */
function editBtn(r) {
  const b = h('button', { class: 'edit', type: 'button', title: 'Change the amount' });
  b.setAttribute('aria-label', 'Change the amount of bill ' + r.bill);
  b.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4ZM13.5 6.5l4 4"/></svg>';
  b.addEventListener('click', () => askEdit(r));
  return b;
}
let editRow = null;
function askEdit(r) {
  editRow = r;
  $('eSum').replaceChildren(h('b', { text: `${r.bill} · ${r.car}` }), document.createElement('br'), document.createTextNode(`Now ${money(r.amount)} · ${fmtU(r.units)} kWh × ${price(r.rate)}`), document.createElement('br'), document.createTextNode(`${r.date}, ${r.time}`));
  $('editAmt').value = Math.round(r.amount); $('editPin').value = ''; $('editMsg').classList.add('hidden');
  $('editVeil').classList.remove('hidden'); $('editAmt').focus(); $('editAmt').select();
}
const closeEdit = () => { $('editVeil').classList.add('hidden'); editRow = null; };
$('btnEditCancel').addEventListener('click', closeEdit);
$('editVeil').addEventListener('click', (e) => { if (e.target === $('editVeil')) closeEdit(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeEdit(); });
$('editAmt').addEventListener('input', (e) => { const v = e.target.value.replace(/[^0-9]/g, ''); if (v !== e.target.value) e.target.value = v; });
for (const id of ['editAmt', 'editPin']) $(id).addEventListener('keydown', (e) => { if (e.key === 'Enter') $('btnEditOk').click(); });
$('btnEditOk').addEventListener('click', async () => {
  const r = editRow, amount = Number($('editAmt').value), pin = $('editPin').value.trim(), m = $('editMsg');
  const fail = (t) => { m.textContent = t; m.classList.remove('hidden'); };
  const btn = $('btnEditOk');
  if (!r || btn.disabled) return;
  if (!(amount > 0)) return fail('Enter the new amount.');
  if (amount === Math.round(r.amount)) return fail('That is already the amount.');
  if (pin.length < 4) return fail('Enter your owner PIN to confirm.');
  btn.disabled = true; btn.textContent = 'Saving…';
  try {
    const res = await api({ action: 'editAmount', bill: r.bill, car: r.car, amount, pin });
    if (!res.ok) return fail(unknownAction(res.error) ? 'The Sheet script does not have the amount update yet.' : (res.error || 'The Sheet refused the change.'));
    for (const x of rows.concat(monthRows || [])) if (x.bill === r.bill && x.car === r.car) x.amount = amount;
    closeEdit(); render();
    const t = $('sub'); t.textContent = `${r.bill} is now ${money(amount)}`; setTimeout(showHead, 4000);
    load();
  } catch (e) { fail('No internet. Try again when online.'); }
  finally { btn.disabled = false; btn.textContent = 'Save amount'; }
});

/* ---------- delete a sale (owner only: needs the owner PIN typed again; the Sheet checks it too) ---------- */
function delBtn(r) {
  const b = h('button', { class: 'del', type: 'button', title: 'Delete this sale' });
  b.setAttribute('aria-label', 'Delete bill ' + r.bill);
  b.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/></svg>';
  b.addEventListener('click', () => askDelete(r));
  return b;
}
let delRow = null;
function askDelete(r) {
  delRow = r;
  $('dSum').replaceChildren(h('b', { text: `${r.bill} · ${r.car}` }), document.createElement('br'), document.createTextNode(`${money(r.amount)} · ${fmtU(r.units)} kWh · ${r.payment}`), document.createElement('br'), document.createTextNode(`${r.date}, ${r.time}`));
  $('delPin').value = ''; $('delMsg').classList.add('hidden');
  $('delVeil').classList.remove('hidden'); $('delPin').focus();
}
const closeDel = () => { $('delVeil').classList.add('hidden'); delRow = null; };
$('btnDelCancel').addEventListener('click', closeDel);
$('delVeil').addEventListener('click', (e) => { if (e.target === $('delVeil')) closeDel(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeDel(); });
$('delPin').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('btnDelOk').click(); });
$('btnDelOk').addEventListener('click', async () => {
  const r = delRow, pin = $('delPin').value.trim(), m = $('delMsg');
  const fail = (t) => { m.textContent = t; m.classList.remove('hidden'); };
  if (!r) return;
  if (pin.length < 4) return fail('Enter your owner PIN to confirm.');
  const btn = $('btnDelOk'); btn.disabled = true; btn.textContent = 'Deleting…';
  try {
    const res = await api({ action: 'deleteSale', bill: r.bill, car: r.car, pin });
    if (!res.ok) return fail(/unknown|unsupported|not supported|invalid action/i.test(res.error || '') ? 'The Sheet script does not have the delete update yet.' : (res.error || 'The Sheet refused to delete this sale.'));
    rows = rows.filter(x => x !== r); if (monthRows) monthRows = monthRows.filter(x => x.bill !== r.bill || x.car !== r.car); closeDel(); render();
    const t = $('sub'); t.textContent = `Deleted ${r.bill}`; setTimeout(showHead, 4000);
    load();
  } catch (e) { fail('No internet. Try again when online.'); }
  finally { btn.disabled = false; btn.textContent = 'Delete sale'; }
});

/* ---------- CSV export ---------- */
function downloadCsv() {
  const list = filtered(); if (!list.length) return;
  const esc = (v) => { let s = String(v ?? ''); if (/^[=+\-@]/.test(s)) s = "'" + s; return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const head = ['Bill No', 'Date', 'Time', 'Car Number', 'Units (kWh)', 'Rate (Rs/kWh)', 'Amount (Rs)', 'Payment', 'Customer Phone', 'Staff', 'Note', 'Meter Photo'];
  const lines = [head.join(',')].concat(list.map(r => [r.bill, r.date, r.time, r.car, r.units, r.rate, r.amount, r.payment, r.phone, r.staff, r.note, r.photo].map(esc).join(',')));
  const [f, t] = bounds();
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv' }));
  a.download = `ev-sales_${f || 'all'}${t && t !== f ? '_to_' + t : ''}.csv`; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

/* ---------- PDF report (built in the browser, no libraries) ---------- */
const PDF = (() => {
  const W = 595.28, H = 841.89;
  const HW = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584];
  const BW = [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584];
  const clean = (s) => String(s == null ? '' : s).replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/[\u2013\u2014]/g, '-').replace(/[^\x20-\x7E]/g, '?');
  const width = (s, bold, size) => { let w = 0; const t = bold ? BW : HW; for (let i = 0; i < s.length; i++) w += t[s.charCodeAt(i) - 32] || 556; return w * size / 1000; };
  const fit = (s, bold, size, max) => { if (!max || width(s, bold, size) <= max) return s; while (s.length > 1 && width(s + '..', bold, size) > max) s = s.slice(0, -1); return s + '..'; };
  const esc = (s) => s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
  const rgb = (c) => c.map(v => (v / 255).toFixed(3)).join(' ');
  function create() {
    const pages = []; let cur = null;
    const api = {
      W, H, count: () => pages.length,
      newPage() { cur = []; pages.push(cur); },
      go(i) { cur = pages[i]; },
      rect(x, y, w, h, c) { cur.push(`${rgb(c)} rg ${x.toFixed(2)} ${(H - y - h).toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re f`); },
      line(x1, y1, x2, y2, c, lw) { cur.push(`${rgb(c)} RG ${lw || .6} w ${x1.toFixed(2)} ${(H - y1).toFixed(2)} m ${x2.toFixed(2)} ${(H - y2).toFixed(2)} l S`); },
      text(s, x, y, o) {
        o = o || {}; const size = o.size || 9, bold = !!o.bold; s = fit(clean(s), bold, size, o.max);
        const w = width(s, bold, size); if (o.align === 'right') x -= w; else if (o.align === 'center') x -= w / 2;
        cur.push(`BT /${bold ? 'F2' : 'F1'} ${size} Tf ${rgb(o.color || [20, 22, 28])} rg ${x.toFixed(2)} ${(H - y).toFixed(2)} Td (${esc(s)}) Tj ET`);
      },
      build() {
        let out = '%PDF-1.4\n'; const offs = [];
        const add = (n, body) => { offs[n] = out.length; out += `${n} 0 obj\n${body}\nendobj\n`; };
        add(1, '<< /Type /Catalog /Pages 2 0 R >>');
        add(2, `<< /Type /Pages /Kids [${pages.map((_, i) => `${5 + i * 2} 0 R`).join(' ')}] /Count ${pages.length} >>`);
        add(3, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
        add(4, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
        pages.forEach((ops, i) => {
          const c = ops.join('\n');
          add(5 + i * 2, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${6 + i * 2} 0 R >>`);
          add(6 + i * 2, `<< /Length ${c.length} >>\nstream\n${c}\nendstream`);
        });
        const n = 5 + pages.length * 2, xref = out.length;
        out += `xref\n0 ${n}\n0000000000 65535 f \n` + offs.slice(1).map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('');
        out += `trailer\n<< /Size ${n} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
        return new Blob([Uint8Array.from(out, ch => ch.charCodeAt(0))], { type: 'application/pdf' });
      },
    };
    return api;
  }
  return { create, W, H };
})();

const REPORT_TITLES = { all: 'Full report: sales, expenses and staff salaries', expense: 'Expenses report', salary: 'Staff salary report' };
function buildReport(kind) {
  const t = expTotals(), [f, to] = t.b, M = 40, TW = PDF.W - 2 * M;
  // the sales in the report are the ones on screen: same car and payment filters
  const list = filtered(), carF = normCar($('q').value).trim(), payF = $('payF').value;
  const filterNote = [carF && 'car ' + carF, payF && payF + ' only'].filter(Boolean).join(', ');
  t.sales = list.reduce((s, x) => s + (Number(x.amount) || 0), 0);
  const d = PDF.create(), BLUE = [10, 94, 235], INK = [20, 22, 28], GREY = [96, 102, 120], PANEL = [240, 243, 250], HEAD = [225, 231, 244], ZEBRA = [247, 248, 252];
  let y = 0;
  const page = () => { d.newPage(); y = 56; };
  const need = (h) => { if (y + h > PDF.H - 54) page(); };
  d.newPage();
  d.rect(0, 0, PDF.W, 96, BLUE);
  d.text('SONA CHANDI EV', M, 44, { size: 22, bold: true, color: [255, 255, 255] });
  if (filterNote && kind === 'all') d.text('Sales filtered: ' + filterNote, M, 82, { size: 9, color: [255, 255, 255] });
  d.text(REPORT_TITLES[kind], M, 66, { size: 11, color: [225, 236, 255] });
  d.text(f ? rangeText(t.b) : 'All dates', PDF.W - M, 44, { size: 11, bold: true, color: [255, 255, 255], align: 'right' });
  d.text('Generated ' + new Date().toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }), PDF.W - M, 66, { size: 9, color: [225, 236, 255], align: 'right' });
  y = 124;

  const expItems = t.items.filter(x => x.type !== 'salary'), salItems = t.items.filter(x => x.type === 'salary');
  const drawBoxes = (boxes, neg) => {
    const gap = 10, bw = (TW - gap * (boxes.length - 1)) / boxes.length;
    boxes.forEach(([k, v], i) => {
      const x = M + i * (bw + gap);
      d.rect(x, y, bw, 58, PANEL);
      d.text(k, x + 12, y + 21, { size: 8.5, color: GREY, max: bw - 20 });
      d.text(v, x + 12, y + 43, { size: 16, bold: true, color: k === 'Remaining' && neg ? [215, 0, 21] : INK, max: bw - 20 });
    });
    y += 58;
  };
  if (kind === 'all') {
    drawBoxes([['Total sales', money(t.sales)], ['Expenses', money(t.exp)], ['Staff salaries', money(t.sal)]]);
    const m = t.month, val = (v) => v === null ? 'Not loaded' : money(v);
    y += 22; d.text('Month summary: ' + monthText(m.b), M, y, { size: 12.5, bold: true }); y += 12;
    drawBoxes([['Month sales', val(m.sales)], ['Month expenses', money(m.exp)], ['Month salaries', money(m.sal)], ['Remaining', val(m.net)]], m.net < 0);
  } else drawBoxes(kind === 'expense'
    ? [['Total expenses', money(t.exp)], ['Entries', String(expItems.length)]]
    : [['Total salaries paid', money(t.sal)], ['Staff paid', String(new Set(salItems.map(x => x.name.toLowerCase())).size)], ['Payments', String(salItems.length)]]);
  y += 28;

  function table(title, cols, data, foot) {
    need(70);
    d.text(title, M, y + 4, { size: 12.5, bold: true });
    y += 16;
    const head = () => {
      d.rect(M, y, TW, 21, HEAD); let x = M;
      cols.forEach(c => { d.text(c.h, c.r ? x + c.w - 7 : x + 7, y + 14, { size: 8.5, bold: true, color: GREY, align: c.r ? 'right' : 'left', max: c.w - 12 }); x += c.w; });
      y += 21;
    };
    head();
    if (!data.length) { d.text('Nothing recorded for these dates.', M + 7, y + 14, { size: 9, color: GREY }); y += 24; }
    data.forEach((r, i) => {
      if (y + 19 > PDF.H - 54) { page(); head(); }
      if (i % 2) d.rect(M, y, TW, 19, ZEBRA);
      let x = M; cols.forEach((c, j) => { d.text(r[j], c.r ? x + c.w - 7 : x + 7, y + 13, { size: 9, align: c.r ? 'right' : 'left', max: c.w - 12 }); x += c.w; });
      y += 19;
    });
    if (foot && data.length) {
      if (y + 24 > PDF.H - 54) { page(); head(); }
      d.line(M, y, M + TW, y, INK, .8); let x = M;
      cols.forEach((c, j) => { d.text(foot[j] || '', c.r ? x + c.w - 7 : x + 7, y + 15, { size: 9.5, bold: true, align: c.r ? 'right' : 'left', max: c.w - 12 }); x += c.w; });
      y += 24;
    }
    y += 24;
  }

  const sumUnits = list.reduce((s, x) => s + (Number(x.units) || 0), 0);
  if (kind === 'all') {
    table(`Sales (${list.length})`,
      [{ h: 'Date', w: 70 }, { h: 'Time', w: 54 }, { h: 'Bill', w: 56 }, { h: 'Car', w: 78 }, { h: 'kWh', w: 44, r: 1 }, { h: 'Amount', w: 70, r: 1 }, { h: 'Payment', w: 56 }, { h: 'Staff', w: 87 }],
      list.map(r => [r.date, r.time, r.bill, r.car, fmtU(r.units), money(r.amount), r.payment, r.staff || '-']),
      ['Total', '', '', '', fmtU(sumUnits), money(t.sales)]);
  }
  if (kind === 'all' || kind === 'expense') {
    table(`Expenses (${expItems.length})`,
      [{ h: 'Date', w: 80 }, { h: 'What it was for', w: 190 }, { h: 'Note', w: 170 }, { h: 'Amount', w: 75, r: 1 }],
      expItems.map(x => [niceDate(x.date), x.name, x.note || '-', money(x.amount)]),
      ['Total', '', '', money(t.exp)]);
  }
  if (kind === 'all' || kind === 'salary') {
    const by = new Map(); salItems.forEach(x => { const k = x.name.trim().toLowerCase(); const e = by.get(k) || { name: x.name.trim(), n: 0, sum: 0 }; e.n++; e.sum += Number(x.amount) || 0; by.set(k, e); });
    const per = [...by.values()].sort((a, b) => b.sum - a.sum);
    if (kind === 'salary') table(`Total per staff member (${per.length})`, [{ h: 'Staff member', w: 275 }, { h: 'Payments', w: 100, r: 1 }, { h: 'Total paid', w: 140, r: 1 }], per.map(e => [e.name, String(e.n), money(e.sum)]), ['Total', String(salItems.length), money(t.sal)]);
    table(`Staff salaries (${salItems.length})`,
      [{ h: 'Date', w: 80 }, { h: 'Staff member', w: 190 }, { h: 'Note', w: 170 }, { h: 'Amount', w: 75, r: 1 }],
      salItems.map(x => [niceDate(x.date), x.name, x.note || '-', money(x.amount)]),
      ['Total', '', '', money(t.sal)]);
  }
  const n = d.count();
  for (let i = 0; i < n; i++) {
    d.go(i); d.line(M, PDF.H - 38, M + TW, PDF.H - 38, [210, 215, 228], .6);
    d.text('SONA CHANDI EV  -  ' + (f ? rangeText(t.b) : 'All dates'), M, PDF.H - 24, { size: 8, color: GREY });
    d.text(`Page ${i + 1} of ${n}`, PDF.W - M, PDF.H - 24, { size: 8, color: GREY, align: 'right' });
  }
  return d.build();
}
function downloadPdf(kind) {
  const blob = buildReport(kind), [f, to] = bounds();
  const name = { all: 'full-report', expense: 'expenses', salary: 'staff-salary' }[kind];
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
  a.download = `sona-chandi-ev_${name}_${f || 'all'}${to && to !== f ? '_to_' + to : ''}.pdf`;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 8000);
}
let repKind = 'all';
function openReport() {
  $('repRange').textContent = bounds()[0] ? rangeText(bounds()) : 'All dates';
  [...$('repOpts').children].forEach(x => x.classList.toggle('on', x.dataset.k === repKind));
  $('repVeil').classList.remove('hidden');
}
$('btnCsv').addEventListener('click', openReport);
$('repOpts').addEventListener('click', (e) => { const b = e.target.closest('.ropt'); if (!b) return; repKind = b.dataset.k; [...$('repOpts').children].forEach(x => x.classList.toggle('on', x === b)); });
$('repCancel').addEventListener('click', () => $('repVeil').classList.add('hidden'));
$('repVeil').addEventListener('click', (e) => { if (e.target === $('repVeil')) $('repVeil').classList.add('hidden'); });
$('repPdf').addEventListener('click', () => { try { downloadPdf(repKind); $('repVeil').classList.add('hidden'); } catch (e) { $('repRange').textContent = 'Could not make the PDF: ' + (e.message || e); } });
$('repCsv').addEventListener('click', () => { downloadCsv(); $('repVeil').classList.add('hidden'); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') $('repVeil').classList.add('hidden'); });

/* ---------- Face ID / fingerprint unlock ----------
   The owner PIN is locked with a key that only the phone's biometric sensor can release (WebAuthn PRF).
   Nothing readable is stored on the phone, and the PIN still works as before. */
const BIO_KEY = 'ev_bio';
let toastT;
function toast(t) { const el = $('toast'); el.textContent = t; el.classList.remove('hidden'); clearTimeout(toastT); toastT = setTimeout(() => el.classList.add('hidden'), 3200); }
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (s) => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const rnd = (n) => crypto.getRandomValues(new Uint8Array(n));
let bioOk = false;
const bioData = () => { try { return JSON.parse(localStorage.getItem(BIO_KEY)); } catch (e) { return null; } };
const bioClear = () => { try { localStorage.removeItem(BIO_KEY); } catch (e) {} };
async function bioProbe() {
  try { bioOk = !!(window.PublicKeyCredential && navigator.credentials && window.isSecureContext && crypto.subtle && await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()); } catch (e) { bioOk = false; }
  paintBio();
}
function paintBio() {
  const on = !!bioData();
  $('btnBio').classList.toggle('hidden', !bioOk); $('btnBio').classList.toggle('on', on);
  $('btnBio').title = on ? 'Turn off Face ID or fingerprint unlock' : 'Turn on Face ID or fingerprint unlock';
  $('btnBio').querySelector('.lbl').textContent = on ? 'Unlock: on' : 'Unlock';
  $('btnBioLogin').classList.toggle('hidden', !(bioOk && on));
}
async function bioKey(id, salt) {
  const a = await navigator.credentials.get({ publicKey: { challenge: rnd(32), allowCredentials: [{ type: 'public-key', id }], userVerification: 'required', timeout: 60000, extensions: { prf: { eval: { first: salt } } } } });
  const prf = a.getClientExtensionResults().prf;
  if (!prf || !prf.results || !prf.results.first) throw new Error('prf');
  return crypto.subtle.importKey('raw', prf.results.first, 'AES-GCM', false, ['encrypt', 'decrypt']);
}
async function bioEnable() {
  const pin = sess.get('pin'); if (!pin) return;
  const cred = await navigator.credentials.create({ publicKey: { rp: { name: 'SONA CHANDI EV' }, user: { id: rnd(16), name: 'owner', displayName: 'Owner' }, challenge: rnd(32),
    pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }], authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'preferred' }, timeout: 60000, extensions: { prf: {} } } });
  const ext = cred.getClientExtensionResults();
  if (!(ext.prf && ext.prf.enabled)) throw new Error('prf');
  const salt = rnd(32), iv = rnd(12), key = await bioKey(new Uint8Array(cred.rawId), salt);
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(pin));
  localStorage.setItem(BIO_KEY, JSON.stringify({ id: b64(cred.rawId), salt: b64(salt), iv: b64(iv), ct: b64(ct) }));
}
async function bioUnlock() {
  const d = bioData(); if (!d) return paintBio();
  const btn = $('btnBioLogin'); btn.disabled = true;
  try {
    const key = await bioKey(unb64(d.id), unb64(d.salt));
    const pin = new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(d.iv) }, key, unb64(d.ct)));
    sess.set('pin', pin);
    const ok = await load();
    if (!ok && /PIN/i.test($('loginMsg').textContent)) { bioClear(); paintBio(); showLogin('The PIN has changed. Enter it once, then turn Face ID unlock on again.'); }
  } catch (e) {
    if (e && e.name === 'NotAllowedError') showLogin('Face ID or fingerprint was cancelled. You can try again or enter the PIN.');
    else { bioClear(); paintBio(); showLogin('Face ID unlock could not be used. Enter your PIN, then turn it on again.'); }
  } finally { btn.disabled = false; }
}
$('btnBioLogin').addEventListener('click', bioUnlock);
$('btnBio').addEventListener('click', async () => {
  if (bioData()) { bioClear(); paintBio(); toast('Face ID or fingerprint unlock turned off'); return; }
  try { await bioEnable(); paintBio(); toast('Face ID or fingerprint unlock is on'); }
  catch (e) { toast(e && e.name === 'NotAllowedError' ? 'Cancelled. Unlock was not turned on.' : 'This phone or browser cannot do Face ID unlock here.'); }
});
bioProbe();

showHead();
if (sess.get('pin')) load(); else showLogin();
