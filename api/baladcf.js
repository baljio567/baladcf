// Vercel serverless function: GET /api/baladcf?symbol=ITC
// Collects the Baladcf inputs automatically. Sources, in order: Yahoo Finance, then Screener.in (FCF only).
// Never estimates: a field that cannot be found is reported as missing.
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
  const types = ['annualFreeCashFlow', 'annualTotalNonCurrentLiabilitiesNetMinorityInterest',
                 'annualCashAndCashEquivalents', 'annualOrdinarySharesNumber'];
  const url = 'https://query1.finance.yahoo.com/ws/fundamentals-timeseries/v1/finance/timeseries/' +
    encodeURIComponent(ys) + '?symbol=' + encodeURIComponent(ys) + '&type=' + types.join(',') +
    '&merge=false&period1=1420070400&period2=' + Math.floor(Date.now() / 1000);
  const j = await getJson(url);
  const out = {};
  for (const r of (j.timeseries && j.timeseries.result) || []) {
    const t = r.meta && r.meta.type && r.meta.type[0];
    const arr = (r[t] || []).filter(x => x && x.reportedValue && typeof x.reportedValue.raw === 'number')
      .map(x => ({ date: x.asOfDate, value: x.reportedValue.raw })).sort((a, b) => b.date.localeCompare(a.date));
    out[t] = arr;
  }
  return out;
}

async function screenerFcf(symbol) {
  const r = await fetch('https://www.screener.in/company/' + encodeURIComponent(symbol) + '/consolidated/',
    { headers: { 'User-Agent': UA, 'Accept': 'text/html' } });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const html = await r.text();
  const basis = /Consolidated Figures/i.test(html) ? 'Consolidated' : /Standalone Figures/i.test(html) ? 'Standalone' : null;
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
      return { basis, fcf: [0, 1, 2].map(i => ({ label: heads[heads.length - 3 + i], value: vals[n - 3 + i] })) };
    }
  }
  throw new Error('no "Free Cash Flow" row found');
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 's-maxage=3600, stale-while-revalidate');
  const symbol = String((req.query && req.query.symbol) || '').toUpperCase();
  if (!/^[A-Z0-9&\-]{1,20}$/.test(symbol)) return res.status(400).json({ ok: false, error: 'Invalid symbol' });

  const result = { ok: false, symbol, inputs: {}, sources: [], missing: [], notes: [] };
  let y = {};
  try { y = await yahoo(symbol); result.sources.push({ name: 'Yahoo Finance', url: 'https://finance.yahoo.com/quote/' + encodeURIComponent(symbol) + '.NS/' }); }
  catch (e) { result.notes.push('Yahoo Finance unavailable: ' + e.message); }

  const f = y.annualFreeCashFlow || [];
  let latest = f[0] && f[0].date;
  if (f.length >= 3) {
    const three = f.slice(0, 3).reverse();
    result.inputs.fcf = three.map(x => ({ fy: fyLabel(x.date), value: x.value / CRORE, source: 'Yahoo Finance' }));
    result.inputs.fcfBasis = 'Not stated by source';
  } else {
    result.notes.push('Yahoo Finance returned fewer than 3 annual FCF values.');
    try {
      const s = await screenerFcf(symbol);
      result.inputs.fcf = s.fcf.map(x => ({ fy: x.label, value: x.value, source: 'Screener.in' }));
      result.inputs.fcfBasis = s.basis || 'Not stated by source';
      result.sources.push({ name: 'Screener.in', url: 'https://www.screener.in/company/' + encodeURIComponent(symbol) + '/consolidated/' });
      latest = latest || null;
    } catch (e) { result.notes.push('Screener.in FCF unavailable: ' + e.message); }
  }

  const sameDate = (arr) => (arr || []).find(x => !latest || x.date === latest);
  const ncl = sameDate(y.annualTotalNonCurrentLiabilitiesNetMinorityInterest);
  const cash = sameDate(y.annualCashAndCashEquivalents);
  const sh = sameDate(y.annualOrdinarySharesNumber);
  if (ncl) result.inputs.ncl = { fy: fyLabel(ncl.date), value: ncl.value / CRORE, source: 'Yahoo Finance (TotalNonCurrentLiabilitiesNetMinorityInterest)' };
  if (cash) result.inputs.cash = { fy: fyLabel(cash.date), value: cash.value / CRORE, source: 'Yahoo Finance (CashAndCashEquivalents)' };
  if (sh) result.inputs.shares = { fy: fyLabel(sh.date), value: sh.value / CRORE, source: 'Yahoo Finance (OrdinarySharesNumber, annual)' };
  result.inputs.basis = 'Not stated by source';

  if (!result.inputs.fcf) result.missing.push('Free Cash Flow (3 annual values)');
  if (!result.inputs.ncl) result.missing.push('Total Non Current Liabilities (annual, same year as FCF)');
  if (!result.inputs.cash) result.missing.push('Cash and Cash Equivalents (annual, same year as FCF)');
  if (!result.inputs.shares) result.missing.push('Shares outstanding');
  result.ok = result.missing.length === 0;
  res.status(200).json(result);
};
