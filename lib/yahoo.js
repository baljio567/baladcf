// Yahoo Finance (unofficial, no key). Yahoo does not state consolidated vs standalone; the API layer decides
// whether it can be trusted for a basis by matching it against Screener.in figures.
const H = require('./providers');
const MONN = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
async function yahoo(symbol, log) {
  const ys = symbol + '.NS';
  const types = ['annualFreeCashFlow', 'annualTotalNonCurrentLiabilitiesNetMinorityInterest', 'annualCashAndCashEquivalents', 'annualOrdinarySharesNumber', 'annualStockholdersEquity'];
  try {
    const j = JSON.parse(await H.fetchText('https://query1.finance.yahoo.com/ws/fundamentals-timeseries/v1/finance/timeseries/' + encodeURIComponent(ys) +
      '?symbol=' + encodeURIComponent(ys) + '&type=' + types.join(',') + '&merge=false&period1=1420070400&period2=' + Math.floor(Date.now() / 1000), { 'Accept': 'application/json' }));
    const out = {};
    for (const r of (j.timeseries && j.timeseries.result) || []) {
      const t = r.meta && r.meta.type && r.meta.type[0];
      out[t] = (r[t] || []).filter(x => x && x.reportedValue && typeof x.reportedValue.raw === 'number')
        .map(x => { const [yy, mm] = x.asOfDate.split('-'); return { fy: `${MONN[+mm - 1]} ${yy}`, value: x.reportedValue.raw / 1e7 }; })
        .sort((a, b) => H.key(a.fy) - H.key(b.fy));
    }
    log.push({ provider: 'Yahoo Finance', ok: true, msg: 'fetched (Yahoo does not state its basis)' });
    return out;
  } catch (e) { log.push({ provider: 'Yahoo Finance', ok: false, msg: e.message }); return {}; }
}
module.exports = { yahoo };
