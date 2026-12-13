/* BALADCF engine + report renderer (shared by result.html) */
const A = { g1:0.10, g2:0.08, gT:0.0, r:0.10, mos:0.10 };
function baladcf(fcfs, ncl, cash, shares) {
  const start = (fcfs[0] + fcfs[1] + fcfs[2]) / 3;
  const rows = []; let prev = start, pvSum = 0;
  for (let y = 1; y <= 10; y++) {
    const g = y <= 5 ? A.g1 : A.g2, f = prev * (1 + g), df = 1 / Math.pow(1 + A.r, y), pv = f * df;
    rows.push({ y, g, f, df, pv }); pvSum += pv; prev = f;
  }
  const f10 = rows[9].f, tv = f10 * (1 + A.gT) / (A.r - A.gT), pvtv = tv / Math.pow(1 + A.r, 10);
  const netDebt = ncl - cash, equity = pvSum + pvtv - netDebt, iv = equity / shares, mosP = iv * (1 - A.mos);
  return { start, rows, pvSum, f10, tv, pvtv, netDebt, equity, iv, mosP };
}
function check(res, fcfs, ncl, cash, shares) {
  const S = (fcfs[0] + fcfs[1] + fcfs[2]) / 3, r = 1.08 / 1.10;
  const pvSumCF = 5 * S + S * r * (1 - Math.pow(r, 5)) / (1 - r);
  const pvtvCF = S * Math.pow(1.10, 5) * Math.pow(1.08, 5) / 0.10 / Math.pow(1.10, 10);
  const eqCF = pvSumCF + pvtvCF - (ncl - cash);
  const close = (a, b) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));
  return [
    ["Sum of ten annual PVs equals reported PV of forecast FCF", close(res.rows.reduce((s, r) => s + r.pv, 0), res.pvSum)],
    ["Year-by-year PV total matches independent closed-form calculation", close(pvSumCF, res.pvSum)],
    ["PV of terminal value matches independent calculation", close(pvtvCF, res.pvtv)],
    ["Equity value = PV of FCF + PV of TV − Net debt (matches independent calculation)", close(eqCF, res.equity)],
    ["Intrinsic value × shares = equity value", close(res.iv * shares, res.equity)],
    ["MOS price = 90% of intrinsic value", close(res.mosP, res.iv * 0.9)]
  ];
}
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const n2 = x => x.toLocaleString('en-IN', { minimumFractionDigits:2, maximumFractionDigits:2 });
const n6 = x => x.toFixed(6);
const FIN = /\b(bank|finance|financial|financ|insurance|nbfc|housing finance|capital markets|credit|lending|microfinance|assurance|amc|asset management)\b/i;

/* Returns { html, status, iv, mos }.  get(key) -> trimmed string for that form field. */
function reportHtml(c, get, panelBasis) {
  const bad = (title, msg, status) => ({ status, html: `<div class="box bad"><b>${esc(title)}</b><br>${msg}</div>` });
  const nf = document.getElementById('notfin');
  if (FIN.test(c.name) && !(nf && nf.checked))
    return bad('Valuation not performed – financial institution', 'A conventional industrial FCF DCF is generally unsuitable for banks and financial institutions because lending and deposit cash flows distort FCF. Baladcf does not force a normal valuation.', 'Not performed (financial institution)');
  const need = [['fy','Reporting year'],['fy1','FY label for FCF year 1'],['f1','FCF year 1'],['fy2','FY label for FCF year 2'],['f2','FCF year 2'],['fy3','FY label for FCF year 3'],['f3','FCF year 3'],
    ['ncl','Total Non Current Liabilities (annual)'],['cash','Cash Plus Cash Equivalents (annual)'],['shares','Shares outstanding'],
    ['b_fcf','Basis of FCF'],['b_ncl','Basis of non-current liabilities'],['b_cash','Basis of cash'],['b_sh','Basis of shares']];
  const missing = need.filter(([id]) => !get(id)).map(x => x[1]);
  if (missing.length) return bad('Valuation skipped – required input missing', 'Missing: ' + missing.map(esc).join('; ') + '.<br>Baladcf never estimates missing figures.', 'Skipped (missing data)');
  const fcfs = [+get('f1'), +get('f2'), +get('f3')], ncl = +get('ncl'), cash = +get('cash'), shares = +get('shares');
  if ([...fcfs, ncl, cash, shares].some(x => !isFinite(x))) return bad('Invalid number', 'Please enter plain numbers only.', 'Invalid input');
  if (shares <= 0) return bad('Invalid shares outstanding', 'Shares outstanding must be greater than zero.', 'Invalid input');
  const bases = { 'FCF': get('b_fcf'), 'Non-current liabilities': get('b_ncl'), 'Cash equivalents': get('b_cash'), 'Shares': get('b_sh') };
  const unverified = Object.values(bases).includes('Not stated by source');
  const wrong = Object.values(bases).some(b => b !== 'Not stated by source' && b !== panelBasis);
  const proxy = get('proxy') === '1';
  const mixed = new Set(Object.values(bases)).size > 1 || unverified;
  const res = baladcf(fcfs, ncl, cash, shares);
  if (res.start <= 0) return bad('Baladcf is unsuitable for this stock', `The three-year average FCF is ₹ ${n2(res.start)} crore (zero or negative). A positive-growth DCF built on this starting point is not reliable, so no intrinsic value is presented.`, 'Unsuitable (average FCF ≤ 0)');
  const checks = check(res, fcfs, ncl, cash, shares), allOk = checks.every(x => x[1]);
  const fyl = [get('fy1'), get('fy2'), get('fy3')];
  const rowsHtml = res.rows.map(r => `<tr><td>${r.y}</td><td>${(r.g*100).toFixed(0)}%</td><td>${n2(r.f)}</td><td>${n6(r.df)}</td><td>${n2(r.pv)}</td></tr>`).join('');
  const R = (a, b) => `<tr><td>${a}</td><td>${b}</td></tr>`;
  const html = `
    ${wrong ? `<div class="box bad"><b>Basis mismatch.</b> This panel is ${esc(panelBasis)} but a field is set to a different basis. Fix the selection before relying on this result.</div>` : ''}
    ${mixed ? `<div class="box warn"><b>PROVISIONAL – reporting basis not confirmed or mixed.</b> ${Object.entries(bases).map(([k,b]) => esc(k)+': '+esc(b)).join(' · ')}. ${unverified ? 'A data source did not state whether its figures are consolidated or standalone; confirm and select the basis to remove this label. ' : ''}Consolidated and standalone figures should not be mixed.</div>` : ''}
    ${proxy ? '<div class="box warn"><b>PROVISIONAL – non-current liabilities is a Screener.in-based figure.</b> Screener.in does not publish "Total Non Current Liabilities". The value used is Borrowings + Other Liabilities for the same year, which can include some current liabilities (so it tends to be conservative). Replace it with the exact figure in Inputs if you have it.</div>' : ''}
    <div class="big"><div>Intrinsic value per share<b>₹ ${n2(res.iv)}</b></div><div>10% margin-of-safety price<b>₹ ${n2(res.mosP)}</b></div></div>
    <h3>Section A – Company and source information</h3>
    <table>
      ${R('Company / NSE ticker', esc(c.name) + ' / ' + esc(c.symbol))}
      ${R('Latest annual reporting year used', esc(get('fy')))}
      ${R('Basis (FCF · NCL · Cash · Shares)', Object.values(bases).map(esc).join(' · '))}
      ${R('FCF ' + esc(fyl[0]) + ' (sourced)', n2(fcfs[0]) + ' ₹ cr')}
      ${R('FCF ' + esc(fyl[1]) + ' (sourced)', n2(fcfs[1]) + ' ₹ cr')}
      ${R('FCF ' + esc(fyl[2]) + ' (sourced)', n2(fcfs[2]) + ' ₹ cr')}
      ${R('Average starting FCF (calculated)', n2(res.start) + ' ₹ cr')}
      ${R('Total Non Current Liabilities (sourced)', n2(ncl) + ' ₹ cr')}
      ${R('Cash Plus Cash Equivalents (sourced)', n2(cash) + ' ₹ cr')}
      ${R('Net debt = NCL − cash (calculated)', n2(res.netDebt) + ' ₹ cr')}
      ${R('Shares outstanding (sourced)', n2(shares) + ' crore')}
    </table>
    <p class="note">Assumptions (fixed): Stage 1 growth 10% (years 1–5), Stage 2 growth 8% (years 6–10), terminal growth 0%, discount rate 10%, margin of safety 10%.</p>
    <h3>Section B – Ten-year FCF forecast</h3>
    <table><tr><th>Year</th><th>Growth</th><th>Forecast FCF (₹ cr)</th><th>Discount factor</th><th>Present value (₹ cr)</th></tr>${rowsHtml}
      <tr><td colspan="4"><b>PV of forecast FCF (sum)</b></td><td><b>${n2(res.pvSum)}</b></td></tr></table>
    <h3>Section C – Final valuation calculation</h3>
    <table>
      ${R('Starting FCF', '₹ ' + n2(res.start) + ' crore')}
      ${R('PV of forecast FCF', '₹ ' + n2(res.pvSum) + ' crore')}
      ${R('Year 10 FCF', '₹ ' + n2(res.f10) + ' crore')}
      ${R('Terminal value (Year 10 FCF ÷ 0.10)', '₹ ' + n2(res.tv) + ' crore')}
      ${R('PV of terminal value', '₹ ' + n2(res.pvtv) + ' crore')}
      ${R('Non-current liabilities', '₹ ' + n2(ncl) + ' crore')}
      ${R('Cash equivalents', '₹ ' + n2(cash) + ' crore')}
      ${R('Net debt', '₹ ' + n2(res.netDebt) + ' crore')}
      ${R('Equity value', '₹ ' + n2(res.equity) + ' crore')}
      ${R('Shares outstanding', n2(shares) + ' crore shares')}
      ${R('<b>Intrinsic value per share</b>', '<b>₹ ' + n2(res.iv) + '</b>')}
      ${R('<b>10% margin-of-safety price</b>', '<b>₹ ' + n2(res.mosP) + '</b>')}
    </table>
    <div class="box"><b>Verification ${allOk ? '<span class="ok">– all checks passed</span>' : '<span style="color:var(--bad)">– FAILED</span>'}</b>
      <ul>${checks.map(x => `<li>${x[1] ? '✓' : '✗'} ${esc(x[0])}</li>`).join('')}</ul></div>
    <h3>Section D – Short interpretation</h3>
    <ul>
      <li><b>Intrinsic value</b> is what one share is worth under Baladcf's fixed assumptions: 10% growth for 5 years, 8% for 5 more, 0% terminal growth, discounted at 10%.</li>
      <li><b>Margin-of-safety price</b> (₹ ${n2(res.mosP)}) is the intrinsic value minus 10%, a price that leaves a cushion if the assumptions prove optimistic.</li>
      <li>Starting FCF is <b>positive</b> (₹ ${n2(res.start)} crore). Historical FCF: ${fyl.map((l,i)=>esc(l)+' '+n2(fcfs[i])).join(', ')}.${fcfs.some(x => x < 0) ? ' <b>Note: at least one year of FCF is negative.</b>' : ''}</li>
      <li>Data quality: ${mixed ? 'basis not confirmed or mixed (provisional).' : 'a single reporting basis was used for all inputs.'} Please confirm the reporting-year column of each figure.</li>
      <li>Limitations: the model ignores the business's actual growth outlook, uses a flat 10% discount rate, and Baladcf's net debt (non-current liabilities − cash) is a custom definition that can include non-debt items. This is a valuation exercise, not a buy or sell recommendation.</li>
    </ul>`;
  return { html, status: mixed || wrong || proxy ? 'Provisional' : 'Complete', iv: res.iv, mos: res.mosP };
}
