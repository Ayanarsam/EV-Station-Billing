'use strict';
/* Code used by both the billing page (staff.js) and the owner portal (admin.js). Loaded before them. */

/* the Google Apps Script web app that reads and writes the Sheet */
const SCRIPT_URL = 'https://script.google.com/macros/s/AKfycbx0GhGBmQa-mJVaNK4xpN_OYiP8UCpaQf-FEpG84TiOdHbYDQsTy-418WWxJ5KzUxMW/exec';
const STATION = 'SONA CHANDI EV';

/* ---------- small helpers ---------- */
const $ = (id) => document.getElementById(id);
const store = { get(k, d) { try { const v = localStorage.getItem('ev_' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
                set(k, v) { try { localStorage.setItem('ev_' + k, JSON.stringify(v)); } catch (e) {} } };
const h = (tag, props, ...kids) => { const e = document.createElement(tag); if (props) for (const k in props) { if (k === 'class') e.className = props[k]; else if (k === 'text') e.textContent = props[k]; else e[k] = props[k]; } for (const c of kids) if (c != null) e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); return e; };
let config = store.get('config', { station: STATION, rate: 0, currency: 'Rs' });
config.station = STATION;
const money = (n, cur) => `${cur || config.currency || 'Rs'} ${Math.round(Number(n) || 0).toLocaleString('en-PK')}`;
const price = (n) => `${config.currency || 'Rs'} ${(Number(n) || 0).toLocaleString('en-PK', { maximumFractionDigits: 2 })}`;
/* "1,000" is one thousand, "12,5" is twelve and a half */
const parseNum = (s) => { const v = String(s).trim(); return Math.round(parseFloat(/^\d{1,3}(,\d{3})+(\.\d*)?$/.test(v) ? v.replace(/,/g, '') : v.replace(',', '.')) * 100) / 100; };
/* Sheet time cells arrive as 'Sat Dec 30 1899 17:47:00 GMT+0428 (...)'. Show just the clock time. */
const cleanTime = (t) => { const s = String(t == null ? '' : t); if (/\b(AM|PM)\b/i.test(s)) return s.trim(); const m = s.match(/(\d{1,2}):(\d{2})/); if (!m) return s; let h = +m[1]; const ap = h >= 12 ? 'PM' : 'AM'; h = h % 12 || 12; return h + ':' + m[2] + ' ' + ap; };
const fixRows = (a) => (a || []).map(x => (x && x.time != null) ? { ...x, time: cleanTime(x.time) } : x);

/* ---------- light and dark mode ---------- */
const SUN_SVG = '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4"/>', MOON_SVG = '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5Z"/>';
function effTheme() { return document.documentElement.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'); }
function paintTheme() {
  const dark = effTheme() === 'dark', b = document.getElementById('btnTheme');
  if (b) { const sv = b.querySelector('svg'); if (sv) sv.innerHTML = dark ? SUN_SVG : MOON_SVG; b.title = b.ariaLabel = dark ? 'Switch to light mode' : 'Switch to dark mode'; const l = b.querySelector('.lbl'); if (l) l.textContent = dark ? 'Light' : 'Dark'; }
  document.querySelectorAll('meta[name="theme-color"]').forEach(m => m.setAttribute('content', dark ? '#000000' : '#F2F2F7'));
}
function toggleTheme() { const t = effTheme() === 'dark' ? 'light' : 'dark'; document.documentElement.dataset.theme = t; store.set('theme', t); paintTheme(); }
paintTheme();
matchMedia('(prefers-color-scheme: dark)').addEventListener && matchMedia('(prefers-color-scheme: dark)').addEventListener('change', paintTheme);
document.addEventListener('click', (e) => { if (e.target.closest('#btnTheme')) toggleTheme(); });

/* ---------- photo viewer and price dialog: closing ---------- */
const closePhoto = () => { $('lb').classList.add('hidden'); $('lbImg').onerror = null; $('lbImg').removeAttribute('src'); };
$('lbClose').addEventListener('click', closePhoto);
$('btnPriceCancel').addEventListener('click', () => $('priceVeil').classList.add('hidden'));
