// Vercel serverless function: GET /api/baladcf?symbol=ITC
// Returns Baladcf inputs separately for the Consolidated and Standalone bases. Never estimates.
// Sources: Screener.in (basis explicit from page) for FCF; Yahoo Finance for balance-sheet items and shares.
// Yahoo does not state its basis, so it is assigned to a basis only if its FCF matches Screener's FCF for that basis.
const UA = 'Mozilla/5.0 (compatible; BaladcfBot/1.0)';
const CRORE = 1e7;
const MON = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const fyLabel = d => { const [y, m, dd] = d.split('-'); return `Year ended ${+dd} ${MON[+m - 1]} ${y}`; };
const monthYear = d => { const [y, m] = d.split('-'); return `${MON[+m - 1]} ${y}`; };

async function getJson(url) {
  const r = await fetch(url, { headers: { 'User-Agent': UA, 'Accept': 'application/json' } });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}
async function yahoo(symbol) {
  const ys = symbol + '.NS';
  const types = ['annualFreeCashFlow', 'annualTotalNonCurrentLiabilitiesNetMinorityInterest', 'annualCashAndCashEquivalents', 'annualOrdinarySharesNumber'];
  const url = 'https://query1.finance.yahoo.com/ws/fundamentals-timeseries/v1/finance/timeseries/' + encodeURIComponent(ys) +
    '?symbol=' + encodeURIComponent(ys) + '&type=' + types.join(',') + '&merge=false&period1=1420070400&period2=' + Math.floor(Date.now() / 1000);
  const j = await getJson(url), out = {};
  for (const r of (j.timeseries && j.timeseries.result) || []) {
    const t = r.meta && r.meta.type && r.meta.type[0];
    out[t] = (r[t] || []).filter(x => x && x.reportedValue && typeof x.reportedValue.raw === 'number')
      .map(x => ({ date: x.asOfDate, value: x.reportedValue.raw })).sort((a, b) => b.date.localeCompare(a.date));
  }
  return out;
}
async function screenerPage(url) {
  const r = await fetch(url, { headers: { 'User-Agent': UA, 'Accept': 'text/html' } });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const html = await r.text();
  const basis = /Consolidated Figures/i.test(html) ? 'Consolidated' : /Standalone Figures/i.test(html) ? 'Standalone' : null;
  const out = { basis, url, fcf: null, err: null };
  try {
    const sec = html.split(/id="cash-flow"/)[1];
    if (!sec) throw new Error('cash-flow section not found');
    const table = sec.split('</table>')[0];
    const heads = [...table.split('</thead>')[0].matchAll(/<th[^>]*>\s*([^<]*?)\s*<\/th>/g)].map(m => m[1]).filter(Boolean);
    for (const row of table.split('</tr>')) {
      const label = (row.match(/<td[^>]*class="text"[^>]*>([\s\S]*?)<\/td>/) || [])[1];
      if (!label || !/free cash flow/i.test(label.replace(/<[^>]+>/g, ''))) continue;
      const vals = [...row.matchAll(/<td[^>]*>\s*(-?[\d,\.]+)\s*<\/td>/g)].map(m => parseFloat(m[1].replace(/,/g, '')));
      if (vals.length >= 3 && heads.length >= vals.length) {
        const n = vals.length;
        out.fcf = [0, 1, 2].map(i => ({ label: heads[heads.length - 3 + i], value: vals[n - 3 + i] }));
        break;
      }
    }
    if (!out.fcf) throw new Error('no "Free Cash Flow" row found');
  } catch (e) { out.err = e.message; }
  return out;
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 's-maxage=3600, stale-while-revalidate');
  const symbol = String((req.query && req.query.symbol) || '').toUpperCase();
  if (!/^[A-Z0-9&\-]{1,20}$/.test(symbol)) return res.status(400).json({ ok: false, error: 'Invalid symbol' });
  const enc = encodeURIComponent(symbol), base = 'https://www.screener.in/company/' + enc + '/';
  const notes = [];

  const [yRes, ...sRes] = await Promise.allSettled([yahoo(symbol), screenerPage(base + 'consolidated/'), screenerPage(base), screenerPage(base + 'standalone/')]);
  let y = {};
  if (yRes.status === 'fulfilled') y = yRes.value; else notes.push('Yahoo Finance unavailable: ' + yRes.reason.message);
  const scr = {};                                   // basis -> screener page data
  for (const s of sRes) if (s.status === 'fulfilled' && s.value.basis && !scr[s.value.basis]) scr[s.value.basis] = s.value;
  if (!sRes.some(s => s.status === 'fulfilled')) notes.push('Screener.in unavailable.');

  const yf = (y.annualFreeCashFlow || []);
  const latestY = yf[0] && yf[0].date;
  const yFcfByLabel = {}; yf.forEach(x => { yFcfByLabel[monthYear(x.date)] = x.value / CRORE; });
  // Does Yahoo's FCF match Screener's FCF for a basis?
  const matches = b => {
    const s = scr[b]; if (!s || !s.fcf) return null;
    let ok = true;
    for (const f of s.fcf) {
      const yv = yFcfByLabel[f.label]; if (yv === undefined) return null;
      if (Math.abs(yv - f.value) > 0.03 * Math.max(1, Math.abs(f.value))) ok = false;
    }
    return ok;
  };
  const m = { Consolidated: matches('Consolidated'), Standalone: matches('Standalone') };
  const canCompare = m.Consolidated !== null || m.Standalone !== null;

  const panel = basis => {
    const p = { basis, ok: false, inputs: {}, missing: [], notes: [], sources: [] };
    const s = scr[basis];
    if (!s && !canCompare && basis === 'Standalone') p.notes.push('Screener.in did not provide a Standalone view for this company (it may not report one).');
    if (!s) p.notes.push('Screener.in ' + basis + ' page not available.');
    let latestLabel = null, fcfSource = null;
    if (s && s.fcf) {
      p.inputs.fcf = s.fcf.map(x => ({ fy: x.label, value: x.value, source: 'Screener.in (' + basis + ')' }));
      p.inputs.fcfBasis = basis; latestLabel = s.fcf[2].label; p.sources.push({ name: 'Screener.in ' + basis, url: s.url });
    } else {
      if (s) p.notes.push('Screener.in ' + basis + ' FCF: ' + s.err);
      if ((m[basis] === true) || (!canCompare && basis === 'Consolidated')) {
        if (yf.length >= 3) {
          const t = yf.slice(0, 3).reverse();
          p.inputs.fcf = t.map(x => ({ fy: fyLabel(x.date), value: x.value / CRORE, source: 'Yahoo Finance' }));
          p.inputs.fcfBasis = m[basis] === true ? basis : 'Not stated by source';
          latestLabel = monthYear(yf[0].date);
        }
      }
    }
    const yahooBasis = m[basis] === true ? basis : (!canCompare && basis === 'Consolidated' ? 'Not stated by source' : null);
    const anchor = latestLabel || (latestY && monthYear(latestY));
    const pick = arr => (arr || []).find(x => !anchor || monthYear(x.date) === anchor);
    const sh = pick(y.annualOrdinarySharesNumber);
    if (sh) p.inputs.shares = { fy: fyLabel(sh.date), value: sh.value / CRORE, source: 'Yahoo Finance (OrdinarySharesNumber, annual; same for both bases)' };
    if (yahooBasis) {
      const ncl = pick(y.annualTotalNonCurrentLiabilitiesNetMinorityInterest), cash = pick(y.annualCashAndCashEquivalents);
      if (ncl) p.inputs.ncl = { fy: fyLabel(ncl.date), value: ncl.value / CRORE, source: 'Yahoo Finance (TotalNonCurrentLiabilitiesNetMinorityInterest)' };
      if (cash) p.inputs.cash = { fy: fyLabel(cash.date), value: cash.value / CRORE, source: 'Yahoo Finance (CashAndCashEquivalents)' };
      p.inputs.basis = yahooBasis;
      p.sources.push({ name: 'Yahoo Finance', url: 'https://finance.yahoo.com/quote/' + enc + '.NS/' });
    } else {
      p.inputs.basis = basis;   // shares are basis-independent
      p.notes.push('Yahoo Finance balance-sheet figures could not be confirmed as ' + basis + ' (its FCF did not match Screener.in\'s ' + basis + ' FCF), so they were not used.');
    }
    if (!p.inputs.fcf) p.missing.push('Free Cash Flow (3 annual values)');
    if (!p.inputs.ncl) p.missing.push('Total Non Current Liabilities (annual, same year as FCF)');
    if (!p.inputs.cash) p.missing.push('Cash and Cash Equivalents (annual, same year as FCF)');
    if (!p.inputs.shares) p.missing.push('Shares outstanding');
    p.ok = p.missing.length === 0;
    return p;
  };
  res.status(200).json({ ok: true, symbol, notes, panels: { Consolidated: panel('Consolidated'), Standalone: panel('Standalone') } });
};
