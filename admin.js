'use strict';
/* Owner portal: setup, login and locking. Loaded first of the admin files. */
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

/* short message at the bottom of the screen */
let toastT;
function toast(t) { const el = $('toast'); el.textContent = t; el.classList.remove('hidden'); clearTimeout(toastT); toastT = setTimeout(() => el.classList.add('hidden'), 3200); }

/* is the portal open right now? */
const loggedIn = () => !$('portal').classList.contains('hidden') && !!sess.get('pin');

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
