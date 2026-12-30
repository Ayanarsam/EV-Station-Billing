'use strict';
// The station key is NOT stored in this page (the page is public). Staff type it once per phone; it must match APP_KEY in Code.gs.
const appKey = () => store.get('key', '');
const connected = () => validUrl(scriptUrl()) && !!appKey();

const fmtUnits = (n) => (Math.round((Number(n) || 0) * 100) / 100).toLocaleString('en-PK', { maximumFractionDigits: 2 });
const scriptUrl = () => SCRIPT_URL || store.get('url', '');
const validUrl = (u) => /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(u);
const normCar = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9 -]/g, '').replace(/\s+/g, ' ').replace(/-+/g, '-').trimStart().slice(0, 15);

let photoData = '', payment = 'Cash', toastTimer;
const UNITS_CHECK = 100;   // above this many kWh the staff are asked to confirm

function toast(t) { const el = $('toast'); el.textContent = t; el.classList.remove('hidden'); clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.add('hidden'), 2600); }
function showConfig() {
  $('station').textContent = STATION;
  document.title = STATION + ' · Billing';
  $('rateLine').textContent = config.rate ? `Rate: ${price(config.rate)} per kWh` : 'Tap here to set the price per kWh';
  updateAmount();
}
/* the date at the top: kept right when the app stays open past midnight */
function showDate() {
  const t = new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' });
  if ($('today').textContent === t) return false;
  $('today').textContent = t; return true;
}
showDate();
const newDay = () => { if (showDate() && !$('tab-today').classList.contains('hidden')) loadToday(); };
setInterval(newDay, 30000);

/* ---------- talking to the Google Sheet ---------- */
/* each phone has its own id, so the owner can see which phones are billing and block a lost one */
const newId = () => { const id = crypto.randomUUID(); store.set('device', id); return id; };
let device = store.get('device', '') || newId();
const phoneKind = /iPhone/.test(navigator.userAgent) ? 'iPhone' : /iPad/.test(navigator.userAgent) ? 'iPad' : /Android/.test(navigator.userAgent) ? 'Android' : 'Computer';
async function api(method, params, body) {
  const url = scriptUrl(); if (!connected()) throw Object.assign(new Error('Not connected'), { setup: true });
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), method === 'POST' ? 45000 : 20000);
  try {
    let res;
    if (method === 'GET') res = await fetch(url + '?' + new URLSearchParams({ ...params, key: appKey(), device, kind: phoneKind }), { signal: ctl.signal, redirect: 'follow' });
    else res = await fetch(url, { method: 'POST', body: JSON.stringify({ ...body, key: appKey(), device, kind: phoneKind }), headers: { 'Content-Type': 'text/plain;charset=utf-8' }, signal: ctl.signal, redirect: 'follow' });
    const data = await res.json();
    if (data && data.ok === false && data.error === 'Not allowed') { store.set('key', ''); checkSetup(); }
    return data;   // { ok, ... } - ok:false means the Sheet answered but refused
  } catch (e) { e.network = true; throw e; }
  finally { clearTimeout(t); }
}
async function loadConfig() {
  try { const r = await api('GET', { action: 'config' }); if (r.ok && r.config) { config = { ...r.config, station: STATION }; store.set('config', config); showConfig(); } } catch (e) {}
}

/* ---------- offline outbox (IndexedDB), so no bill is lost when the internet drops ---------- */
const db = new Promise((res, rej) => { const r = indexedDB.open('ev-billing', 1); r.onupgradeneeded = () => r.result.createObjectStore('outbox', { keyPath: 'id' }); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
async function ob(mode, fn) { const d = await db; return new Promise((res, rej) => { const tx = d.transaction('outbox', mode); const st = tx.objectStore('outbox'); const r = fn(st); tx.oncomplete = () => res(r && r.result); tx.onerror = () => rej(tx.error); }); }
const obPut = (e) => ob('readwrite', s => s.put(e));
const obDel = (id) => ob('readwrite', s => s.delete(id));
const obAll = () => ob('readonly', s => s.getAll());
/* only one upload per bill at a time (also across two open copies of the app); returns false if it is already being sent */
const sending = new Set();
async function withBill(id, fn) {
  if (sending.has(id)) return false;
  sending.add(id);
  try {
    if (!navigator.locks) { await fn(); return true; }
    return await navigator.locks.request('ev-bill-' + id, { ifAvailable: true }, async (lock) => { if (!lock) return false; await fn(); return true; });
  } finally { sending.delete(id); }
}
const isTemporary = (r) => r.retry === true || /busy|try again|service|too many|timed out/i.test(r.error || '');
/* wait longer after each failed try: 1, 2, 4 ... up to 30 minutes */
const later = (it) => { const tries = (it.tries || 0) + 1; return { ...it, tries, next: Date.now() + Math.min(30, 2 ** (tries - 1)) * 60000 }; };
let flushing = false;
async function flush(now) {
  if (flushing || !connected()) return; flushing = true;
  let sent = 0;
  try {
    const items = (await obAll()) || [];
    items.sort((a, b) => a.takenAt - b.takenAt);
    for (const { id } of items) {
      let stop = false;
      try {
        await withBill(id, async () => {
          const it = await ob('readonly', s => s.get(id));   // read again: it may have uploaded since the list was made
          if (!it) return;
          if (now !== true && it.next > Date.now()) return;
          const { error, tries, next, ...bill } = it;
          let r;
          try { r = await api('POST', null, bill); }
          catch (e) { if (navigator.onLine) await obPut(later(it)); throw e; }
          if (r.ok) { await obDel(it.id); sent++; }
          else {
            // never delete a refused bill: keep it on the phone, with the reason, until it uploads or someone removes it
            await obPut(later({ ...it, error: r.error || 'Refused by the Sheet' }));
            if (!error) toast(`Bill for ${it.car} is not uploaded yet: ${r.error || 'the Sheet refused it'}`);
            if (!connected()) stop = true;   // the station key was rejected: wait for the new one
          }
        });
      } catch (e) { break; }   // still offline: try later
      if (stop) break;
    }
  } finally { flushing = false; updatePending(); }
  if (sent) { toast(`${sent} waiting bill${sent > 1 ? 's' : ''} uploaded`); if (!$('tab-today').classList.contains('hidden')) loadToday(); }
}
async function updatePending() {
  let n = 0; try { n = ((await obAll()) || []).length; } catch (e) {}
  const b = $('pendBadge'); b.textContent = n || ''; b.classList.toggle('hidden', !n);
  const m = $('pendingMsg'); m.textContent = n ? `${n} bill${n > 1 ? 's' : ''} saved on this phone, waiting to upload.` : ''; m.classList.toggle('hidden', !n);
  return n;
}
function setNet() { const on = navigator.onLine; const n = $('net'); n.textContent = on ? 'Online' : 'Offline'; n.classList.toggle('off', !on); }
/* back online, or the app reopened: upload waiting bills, get the latest price, refresh the list on screen */
async function catchUp() {
  if (!connected() || !navigator.onLine) return;
  await flush(true); loadConfig();
  if (!$('tab-today').classList.contains('hidden')) loadToday();
}
window.addEventListener('online', () => { setNet(); catchUp(); });
window.addEventListener('offline', setNet);
setInterval(flush, 30000);
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});   // ask the phone not to clear waiting bills

/* ---------- form ---------- */
$('car').addEventListener('input', (e) => { const v = normCar(e.target.value); if (v !== e.target.value) e.target.value = v; });
const typedNum = (e) => { let v = e.target.value.replace(/[^0-9.,]/g, ''); const i = v.indexOf('.'); if (i !== -1) v = v.slice(0, i + 1) + v.slice(i + 1).replace(/[.,]/g, '').slice(0, 2); if (v !== e.target.value) e.target.value = v; };
$('units').addEventListener('input', (e) => { typedNum(e); updateAmount(); });
function units() { const n = parseNum($('units').value); return isFinite(n) ? n : 0; }
function updateAmount() { $('amount').textContent = money(units() * (config.rate || 0)); }
$('paySeg').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; payment = b.dataset.pay; [...$('paySeg').children].forEach(x => x.classList.toggle('on', x === b)); });
$('btnMore').addEventListener('click', () => { $('moreBox').classList.remove('hidden'); $('btnMore').classList.add('hidden'); });
$('staff').value = store.get('staff', '');
if ($('staff').value) { $('moreBox').classList.remove('hidden'); $('btnMore').classList.add('hidden'); }
$('staff').addEventListener('change', () => store.set('staff', $('staff').value.trim()));

$('btnShot').addEventListener('click', () => $('photoInput').click());
$('btnRetake').addEventListener('click', () => $('photoInput').click());
$('photoInput').addEventListener('change', async (e) => {
  const f = e.target.files && e.target.files[0]; e.target.value = '';
  if (!f) return;
  try {
    photoData = await shrink(f);
    $('previewImg').src = photoData; $('preview').classList.remove('hidden'); $('btnShot').classList.add('hidden');
    $('formMsg').classList.add('hidden');
    if (!$('units').value) $('units').focus();
  } catch (err) { showErr('Could not read that photo. Please take it again.'); }
});
// resize the photo on the phone (max 1280 px) so it uploads fast even on slow internet
async function shrink(file) {
  const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = URL.createObjectURL(file); });
  const max = 1280, s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * s); c.height = Math.round(img.naturalHeight * s);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(img.src);
  let q = .78, out = c.toDataURL('image/jpeg', q);
  while (out.length > 1.6e6 && q > .4) { q -= .12; out = c.toDataURL('image/jpeg', q); }
  return out;
}
function showErr(t) { const m = $('formMsg'); m.textContent = t; m.classList.remove('hidden'); m.scrollIntoView({ block: 'center', behavior: 'smooth' }); }

/* the same car billed again within half an hour: from this phone (works offline) or, when online, from any phone */
const REPEAT_MIN = 30;
const carKey = (c) => String(c).toUpperCase().replace(/[^A-Z0-9]/g, '');
const recentBills = () => store.get('recent', []).filter(x => Date.now() - x.t < REPEAT_MIN * 60000);
async function repeatOf(car) {
  const key = carKey(car), mine = recentBills().filter(x => carKey(x.car) === key).pop();
  if (mine) return Math.round((Date.now() - mine.t) / 60000);
  if (!navigator.onLine) return null;
  const r = await Promise.race([api('GET', { action: 'today' }).catch(() => null), new Promise(res => setTimeout(res, 4000))]);
  if (!r || !r.ok) return null;
  const now = new Date(), mins = now.getHours() * 60 + now.getMinutes();
  for (const x of fixRows(r.rows)) {
    const m = /(\d{1,2}):(\d{2})\s*([AP])M/i.exec(x.time);
    if (!m || carKey(x.car) !== key) continue;
    const ago = mins - ((+m[1] % 12) * 60 + +m[2] + (/p/i.test(m[3]) ? 720 : 0));
    if (ago >= -5 && ago < REPEAT_MIN) return Math.max(0, ago);
  }
  return null;
}
$('btnSave').addEventListener('click', async () => {
  const car = normCar($('car').value).trim(), u = units();
  if (!/^[A-Z0-9][A-Z0-9 -]{1,14}$/.test(car)) return showErr('Enter the car number.');
  if (!photoData) return showErr('Take a photo of the meter reading.');
  if (!(u > 0 && u <= 1000)) return showErr('Enter the units charged (kWh).');
  if (!connected()) return showErr('Enter the station key first (see the top of this page).');
  $('formMsg').classList.add('hidden');
  const btn = $('btnSave'); btn.disabled = true;
  if (u > UNITS_CHECK && !confirm(`${fmtUnits(u)} kWh is unusually high. Is this correct?`)) { btn.disabled = false; $('units').focus(); return; }
  // both checks start together, so a slow line holds the bill once, not twice
  const repeat = repeatOf(car);
  // check the price again just before saving (waits 4 seconds at most, so a slow or dead line does not hold the bill)
  const oldRate = config.rate;
  if (!(oldRate > 0)) await loadConfig();
  else if (navigator.onLine) { btn.textContent = 'Checking price…'; await Promise.race([loadConfig(), new Promise(r => setTimeout(r, 4000))]); btn.textContent = 'Save bill'; }
  if (oldRate > 0 && config.rate !== oldRate) { btn.disabled = false; return showErr(`The price changed to ${price(config.rate)} per kWh. Check the new amount, then save again.`); }
  if (!(config.rate > 0)) { btn.disabled = false; return showErr('The price has not loaded yet. Connect to the internet, then save again.'); }
  btn.textContent = 'Checking…';
  const ago = await repeat;
  btn.textContent = 'Save bill';
  if (ago !== null && !confirm(`${car} was already billed ${ago < 1 ? 'just now' : ago + ' min ago'}. Save another bill?`)) { btn.disabled = false; return; }
  const staff = $('staff').value.trim(); store.set('staff', staff);
  const entry = { id: crypto.randomUUID(), car, units: u, rate: config.rate, payment, phone: $('phone').value.trim(), staff, note: $('note').value.trim(), photo: photoData, takenAt: Date.now() };
  btn.textContent = 'Saving…';
  try {
    await withBill(entry.id, async () => {   // held before it is stored, so the automatic retry cannot also send it
      await obPut(entry);   // kept on the phone first, removed once the Sheet has it
      try {
        const r = await api('POST', null, entry);
        if (r.ok) { await obDel(entry.id); store.set('recent', recentBills().concat({ car, t: Date.now() })); receipt(r.row, false); }
        else if (isTemporary(r)) keptOnPhone();   // the same entry goes again by itself, so it cannot be billed twice
        else { await obDel(entry.id); showErr(r.error || 'The Sheet refused this bill.'); }
      } catch (e) { keptOnPhone(); }
      function keptOnPhone() {
        store.set('recent', recentBills().concat({ car, t: Date.now() }));
        receipt({ bill: 'Pending', date: new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }), time: new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }),
          car, units: u, rate: config.rate, amount: Math.round(u * (config.rate || 0)), payment, phone: entry.phone, staff }, true);
      }
    });
  } catch (e) { showErr('Could not save on this phone: ' + (e.message || e)); }
  finally { btn.disabled = false; btn.textContent = 'Save bill'; updatePending(); }
});

let lastRow = null;
function receipt(r, pending) {
  lastRow = r;
  $('rTick').classList.toggle('wait', pending);
  $('rTitle').textContent = pending ? 'Saved on this phone' : 'Bill saved';
  $('rSub').textContent = pending ? 'Not uploaded yet. It will go to the Sheet automatically.' : `${r.bill} · ${r.date}, ${r.time}`;
  $('rAmt').textContent = money(r.amount);
  const lines = [['Car number', r.car], ['Units', fmtUnits(r.units) + ' kWh'], ['Rate', price(r.rate) + ' / kWh'], ['Payment', r.payment]];
  if (r.staff) lines.push(['Staff', r.staff]);
  if (pending) lines.unshift(['Time', `${r.date}, ${r.time}`]);
  $('rLines').replaceChildren(...lines.map(([a, b]) => h('div', null, h('span', { text: a }), h('b', { text: String(b) }))));
  $('veil').classList.remove('hidden');
  $('btnNext').focus();
}
/* ---------- branded receipt image (logo + details), shared as a picture ---------- */
function receiptText(r) {
  return `${STATION}\nCharging receipt${r.bill && r.bill !== 'Pending' ? ' ' + r.bill : ''}\n` +
    `Date: ${r.date}, ${r.time}\nCar: ${r.car}\nUnits: ${fmtUnits(r.units)} kWh\nRate: ${price(r.rate)}/kWh\nAmount: ${money(r.amount)}\nPaid by: ${r.payment}\nThank you!`;
}
function loadLogo() { return new Promise((res) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = 'logo-v2.png'; }); }
async function receiptBlob(r) {
  const W = 900, P = 64, F = '-apple-system, BlinkMacSystemFont, "SF Pro Text", Inter, system-ui, "Segoe UI", Roboto, sans-serif';
  const lines = [['Date', `${r.date}, ${r.time}`], ['Car number', r.car], ['Units', fmtUnits(r.units) + ' kWh'], ['Rate', price(r.rate) + ' / kWh'], ['Payment', r.payment]];
  if (r.staff) lines.push(['Served by', r.staff]);
  const H = 640 + lines.length * 76 + 150;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const c = cv.getContext('2d');
  c.fillStyle = '#F2F2F7'; c.fillRect(0, 0, W, H);
  c.fillStyle = '#FFFFFF'; c.beginPath(); c.roundRect(32, 32, W - 64, H - 64, 44); c.fill();
  const logo = await loadLogo(), cx = W / 2;
  if (logo) { c.save(); c.beginPath(); c.roundRect(cx - 80, 92, 160, 160, 36); c.clip(); c.drawImage(logo, cx - 80, 92, 160, 160); c.restore(); }
  c.textAlign = 'center'; c.fillStyle = '#1C1C1E'; c.font = `700 40px ${F}`;
  c.fillText(STATION, cx, 332, W - 2 * P - 40);
  c.fillStyle = '#6C6C70'; c.font = `500 28px ${F}`;
  c.fillText('Charging receipt' + (r.bill && r.bill !== 'Pending' ? '  ·  ' + r.bill : ''), cx, 382);
  c.fillStyle = '#007AFF'; c.font = `700 92px ${F}`; c.fillText(money(r.amount), cx, 510);
  c.fillStyle = '#6C6C70'; c.font = `500 26px ${F}`; c.fillText('Amount paid', cx, 556);
  let y = 610; c.strokeStyle = 'rgba(60,60,67,.18)'; c.lineWidth = 2; c.beginPath(); c.moveTo(P + 20, y); c.lineTo(W - P - 20, y); c.stroke(); y += 62;
  for (const [a, b] of lines) {
    c.textAlign = 'left'; c.fillStyle = '#6C6C70'; c.font = `500 30px ${F}`; c.fillText(a, P + 20, y);
    c.textAlign = 'right'; c.fillStyle = '#1C1C1E'; c.font = `600 30px ${F}`; c.fillText(String(b), W - P - 20, y, W - 2 * P - 260); y += 76;
  }
  y += 6; c.beginPath(); c.moveTo(P + 20, y - 38); c.lineTo(W - P - 20, y - 38); c.stroke();
  c.textAlign = 'center'; c.fillStyle = '#1C1C1E'; c.font = `600 32px ${F}`; c.fillText('Thank you for charging with us', cx, y + 24);
  c.fillStyle = '#AEAEB2'; c.font = `500 24px ${F}`; c.fillText('Drive green', cx, y + 66);
  return new Promise((res) => cv.toBlob(res, 'image/png'));
}
const receiptName = (r) => `Receipt-${String(r.bill && r.bill !== 'Pending' ? r.bill : r.car).replace(/[^A-Za-z0-9-]/g, '')}.png`;
function downloadBlob(blob, name) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
function openWhatsApp(r) {
  let ph = String(r.phone || '').replace(/[^0-9]/g, '');
  ph = ph.replace(/^00/, '');
  if (/^03\d{9}$/.test(ph)) ph = '92' + ph.slice(1);
  window.open((ph.length >= 11 ? `https://wa.me/${ph}` : 'https://wa.me/') + '?text=' + encodeURIComponent(receiptText(r)), '_blank', 'noopener');
}
async function makeReceiptFile(r) {
  const blob = await receiptBlob(r); if (!blob) throw new Error('image');
  return { blob, name: receiptName(r), file: new File([blob], receiptName(r), { type: 'image/png' }) };
}
$('btnWa').addEventListener('click', async () => {
  const r = lastRow; if (!r) return;
  const btn = $('btnWa'), label = btn.textContent; btn.disabled = true; btn.textContent = 'Preparing…';
  try {
    const { blob, name, file } = await makeReceiptFile(r);
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: 'Charging receipt', text: receiptText(r) }); return; }
      catch (e) { if (e && e.name === 'AbortError') return; }
    }
    downloadBlob(blob, name); toast('Receipt image saved. Attach it in WhatsApp.'); setTimeout(() => openWhatsApp(r), 600);
  } catch (e) { openWhatsApp(r); }
  finally { btn.disabled = false; btn.textContent = label; }
});
$('btnImg').addEventListener('click', async () => {
  const r = lastRow; if (!r) return;
  try { const { blob, name } = await makeReceiptFile(r); downloadBlob(blob, name); toast('Receipt image saved'); }
  catch (e) { toast('Could not make the image'); }
});

$('btnNext').addEventListener('click', () => {
  $('veil').classList.add('hidden');
  $('car').value = ''; $('units').value = ''; $('phone').value = ''; $('note').value = ''; photoData = '';
  $('preview').classList.add('hidden'); $('btnShot').classList.remove('hidden'); $('previewImg').removeAttribute('src');
  payment = 'Cash'; [...$('paySeg').children].forEach((x, i) => x.classList.toggle('on', i === 0));
  updateAmount(); window.scrollTo({ top: 0, behavior: 'smooth' }); $('car').focus();
});

/* ---------- meter photos are private, so they come through the Sheet ---------- */
async function showPhoto(r) {
  toast('Opening photo…');
  try {
    const res = await api('POST', null, { action: 'photo', id: r.photoId });
    if (!res.ok || !res.data) return window.open(r.photo, '_blank', 'noopener');   // a Sheet script from before this change
    $('lbTitle').textContent = `${r.bill} · ${r.car}`; $('lbImg').src = res.data; $('lb').classList.remove('hidden'); $('toast').classList.add('hidden');
  } catch (e) { toast('No internet. Try again when online.'); }
}
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closePhoto(); });

/* ---------- lists ---------- */
function itemEl(r, opts = {}) {
  const pay = h('span', { class: 'chip' + (r.payment === 'Cash' ? ' cash' : ''), text: r.payment });
  const state = opts.pending ? (r.error ? ['fail', '! Failed'] : ['wait', '● Pending']) : ['done', '✓ Synced'];
  const right = h('div', { class: 'right' }, pay, h('span', { class: 'chip ' + state[0], text: state[1] }));
  const meta = h('div', { class: 'meta', text: `${opts.withDate ? r.date + ' · ' : ''}${r.time} · ${fmtUnits(r.units)} kWh${r.bill && !opts.pending ? ' · ' + r.bill : ''}` });
  const link = r.photo ? h('a', { href: r.photo, target: '_blank', rel: 'noopener', text: 'Meter photo' }) : null;
  if (link && r.photoId && config.privatePhotos) link.addEventListener('click', (e) => { e.preventDefault(); showPhoto(r); });
  let problem = null;
  if (opts.pending && r.error) {
    const del = h('button', { class: 'btn drop', type: 'button', text: 'Remove' }); let armed = 0;
    del.addEventListener('click', async () => {
      if (!armed) { del.textContent = 'Tap again to delete this bill'; armed = setTimeout(() => { armed = 0; del.textContent = 'Remove'; }, 3000); return; }
      clearTimeout(armed); await obDel(r.id); updatePending(); loadToday();
    });
    problem = h('div', { class: 'problem' }, h('span', { text: `Not uploaded: ${r.error}` }), del);
  }
  const item = h('div', { class: 'item' }, h('div', { class: 'car', text: r.car }), h('div', { class: 'amt', text: money(r.amount) }), meta, link ? h('div', { class: 'right' }, link, right) : right);
  if (problem) item.appendChild(problem);
  return item;
}
async function loadToday() {
  const btn = $('btnRefresh'); btn.classList.add('spin');
  const list = $('todayList');
  const pend = ((await obAll().catch(() => [])) || []).map(e => ({ id: e.id, error: e.error, car: e.car, units: e.units, amount: Math.round(e.units * (e.rate || config.rate || 0)), payment: e.payment, takenAt: e.takenAt, time: new Date(e.takenAt).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }) }));
  try {
    const r = await api('GET', { action: 'today' });
    if (!r.ok) throw new Error(r.error);
    if (r.config) { config = { ...r.config, station: STATION }; store.set('config', config); showConfig(); }
    const rows = fixRows(r.rows);
    // only waiting bills taken today count in today's totals; older ones stay listed, with their date
    const isToday = (x) => new Date(x.takenAt).toDateString() === new Date().toDateString();
    const all = rows.concat(pend.filter(isToday));
    const total = all.reduce((s, x) => s + x.amount, 0), cash = all.filter(x => x.payment === 'Cash').reduce((s, x) => s + x.amount, 0);
    $('sTotal').textContent = money(total); $('sCars').textContent = all.length; $('sUnits').textContent = fmtUnits(all.reduce((s, x) => s + x.units, 0));
    $('sAvg').textContent = money(all.length ? total / all.length : 0); $('sCash').textContent = 'Cash: ' + money(cash); $('sOnline').textContent = 'Online: ' + money(total - cash);
    list.replaceChildren(...pend.map(x => itemEl(isToday(x) ? x : { ...x, date: new Date(x.takenAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) }, { pending: true, withDate: !isToday(x) })), ...rows.map(x => itemEl(x)));
    if (!all.length && !pend.length) list.replaceChildren(h('div', { class: 'empty', text: 'No bills yet today.' }));
  } catch (e) {
    list.replaceChildren(...pend.map(x => itemEl(x, { pending: true })), h('div', { class: 'empty', text: e.setup ? 'Connect the Google Sheet first.' : 'Could not load from the Sheet. Check the internet and tap refresh.' }));
  } finally { btn.classList.remove('spin'); updatePending(); }
}
$('btnRefresh').addEventListener('click', () => { flush(true).then(loadToday); });
async function doSearch() {
  const q = normCar($('q').value).trim(); const list = $('searchList');
  if (q.replace(/[^A-Z0-9]/g, '').length < 2) { list.replaceChildren(h('div', { class: 'empty', text: 'Type at least 2 letters or numbers of the car number.' })); return; }
  list.replaceChildren(h('div', { class: 'empty', text: 'Searching…' }));
  try {
    const r = await api('GET', { action: 'search', car: q });
    if (!r.ok) throw new Error(r.error);
    const rows = fixRows(r.rows);
    if (!rows.length) { list.replaceChildren(h('div', { class: 'empty', text: 'No bills found for ' + q + '.' })); return; }
    const tot = r.total != null ? r.total : rows.reduce((s, x) => s + x.amount, 0), count = r.count || rows.length;
    list.replaceChildren(h('div', { class: 'meta', text: `${count} bill${count > 1 ? 's' : ''} · ${money(tot)} in total${count > rows.length ? ` · showing the latest ${rows.length}` : ''}` }), ...rows.map(x => itemEl(x, { withDate: true })));
  } catch (e) { list.replaceChildren(h('div', { class: 'empty', text: 'Could not search right now. Check the internet.' })); }
}
$('btnSearch').addEventListener('click', doSearch);
$('q').addEventListener('keydown', (e) => { if (e.key === 'Enter') doSearch(); });
$('q').addEventListener('input', (e) => { const v = normCar(e.target.value); if (v !== e.target.value) e.target.value = v; });

/* ---------- tabs ---------- */
document.querySelector('nav').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.link) { location.href = b.dataset.link; return; }
  document.querySelectorAll('nav button').forEach(x => x.classList.toggle('on', x === b));
  for (const t of ['new', 'today', 'search']) $('tab-' + t).classList.toggle('hidden', t !== b.dataset.tab);
  if (b.dataset.tab === 'today') loadToday();
  if (b.dataset.tab === 'search') $('q').focus();
  window.scrollTo({ top: 0 });
});

$('btnHomeNew').addEventListener('click', () => { document.querySelector('nav button[data-tab=new]').click(); $('car').focus(); });

/* ---------- change the price (owner PIN checked by the Sheet) ---------- */
function openPrice() {
  if (!connected()) { checkSetup(); toast('Enter the station key first.'); return; }
  $('pNow').textContent = config.rate ? `Current price: ${price(config.rate)} per kWh` : 'No price set yet';
  $('newRate').value = config.rate || ''; $('ownerPin').value = ''; $('priceMsg').classList.add('hidden');
  $('priceVeil').classList.remove('hidden'); $('newRate').focus(); $('newRate').select();
}
$('btnPrice').addEventListener('click', openPrice);
$('rateLine').addEventListener('click', openPrice);
$('newRate').addEventListener('input', typedNum);
$('btnSetRate').addEventListener('click', async () => {
  const rate = parseNum($('newRate').value), pin = $('ownerPin').value.trim(), m = $('priceMsg');
  const fail = (t) => { m.textContent = t; m.classList.remove('hidden'); };
  if (!(rate > 0 && rate <= 1000)) return fail('Enter a price between 1 and 1000.');
  if (pin.length < 3) return fail('Enter the price PIN.');
  const btn = $('btnSetRate'); btn.disabled = true; btn.textContent = 'Saving…';
  try {
    const r = await api('POST', null, { action: 'setRate', rate, pin, staff: $('staff').value.trim() });
    if (!r.ok) return fail(r.error || 'The Sheet refused the change.');
    config = { ...r.config, station: STATION }; store.set('config', config); showConfig();
    $('priceVeil').classList.add('hidden'); toast(`Price changed to ${price(config.rate)} per kWh`);
  } catch (e) { fail('No internet. The price can only be changed when online.'); }
  finally { btn.disabled = false; btn.textContent = 'Save new price'; }
});
// pick up a new price made on another phone
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { setNet(); newDay(); catchUp(); } });
setInterval(() => { if (connected() && document.visibilityState === 'visible') loadConfig(); }, 60e3);

/* ---------- install as an app ---------- */
let installEvt = null;
const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
function showInstall(hint) {
  if (isStandalone() || store.get('installHidden', false)) return;
  if (hint) $('installHint').textContent = hint;
  $('installCard').classList.remove('hidden');
}
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; showInstall(); });
window.addEventListener('appinstalled', () => { $('installCard').classList.add('hidden'); toast('EV Billing added to your home screen'); });
if (isIOS && !isStandalone()) showInstall('In Safari: tap the Share button, then "Add to Home Screen".');
$('btnInstall').addEventListener('click', async () => {
  if (installEvt) { installEvt.prompt(); const r = await installEvt.userChoice.catch(() => null); installEvt = null; if (r && r.outcome === 'accepted') $('installCard').classList.add('hidden'); }
  else if (isIOS) toast('Tap Share (square with arrow), then "Add to Home Screen"');
  else toast('Open the browser menu (⋮) and tap "Add to Home screen" or "Install app"');
});
$('btnInstallX').addEventListener('click', () => { store.set('installHidden', true); $('installCard').classList.add('hidden'); });
if ('serviceWorker' in navigator) window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));

/* ---------- first-time connect ---------- */
function checkSetup() { $('setupCard').classList.toggle('hidden', connected()); }
$('btnSaveUrl').addEventListener('click', async () => {
  const k = $('keyInput').value.trim(), m = $('setupMsg');
  if (k.length < 8) { m.textContent = 'Enter the full station key.'; m.classList.remove('hidden'); return; }
  store.set('key', k); m.classList.add('hidden');
  try {
    const r = await api('GET', { action: 'config' });
    if (!r.ok) throw new Error(r.error === 'Not allowed' ? 'That key is not correct.' : (r.error || 'refused'));
    $('keyInput').value = ''; loadToday(); config = { ...r.config, station: STATION }; store.set('config', config); showConfig(); checkSetup(); toast('Connected to ' + STATION); flush();
  } catch (e) { store.set('key', ''); m.textContent = e.network ? 'Could not reach the Sheet. Check the internet and try again.' : e.message; m.classList.remove('hidden'); }
});

setNet(); showConfig(); checkSetup(); updatePending();
loadToday();   // Home is the first screen
if (connected()) { loadConfig(); flush(); }
