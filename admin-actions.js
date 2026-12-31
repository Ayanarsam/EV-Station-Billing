'use strict';
/* Owner actions: change the price, block phones, change or delete a bill. */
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
