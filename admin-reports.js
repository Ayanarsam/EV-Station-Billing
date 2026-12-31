'use strict';
/* CSV and PDF reports. */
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
