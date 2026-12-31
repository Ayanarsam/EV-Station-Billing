'use strict';
/* Expenses and staff salaries. */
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
const unsent = () => expSync !== 'off' && (expenses.some(e => !e.synced) || store.get('exp_del', []).length > 0);
window.addEventListener('online', () => { if (loggedIn()) load(); });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && loggedIn() && navigator.onLine) load(); });
setInterval(() => { if (loggedIn() && navigator.onLine && unsent()) syncExpenses(); }, 30000);
