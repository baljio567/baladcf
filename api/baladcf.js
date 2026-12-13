// GET /api/baladcf?symbol=ITC -> Baladcf inputs for Consolidated and Standalone, from several websites.
// Every figure must be from the SAME financial year as the FCF and from a source whose basis is known.
const P = require('../lib/providers');
const { moneycontrol } = require('../lib/moneycontrol');
const { yahoo } = require('../lib/yahoo');
module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 's-maxage=3600, stale-while-revalidate');
  const symbol = String((req.query && req.query.symbol) || '').toUpperCase();
  if (!/^[A-Z0-9&\-]{1,20}$/.test(symbol)) return res.status(400).json({ ok: false, error: 'Invalid symbol' });
  const log = [], B = ['Consolidated', 'Standalone'];
  const [mcs, scr, y] = await Promise.all([
    Promise.all(B.map(b => moneycontrol(symbol, b, log).catch(e => { log.push({ provider: 'Moneycontrol', basis: b, ok: false, msg: e.message }); return {}; }))),
    P.screener(symbol, log).catch(e => { log.push({ provider: 'Screener.in', ok: false, msg: e.message }); return {}; }),
    yahoo(symbol, log)
  ]);
  const MC = { Consolidated: mcs[0], Standalone: mcs[1] };

  // Which basis does Yahoo match? Compare its equity (and, failing that, FCF) with Screener's figures for each basis.
  const close = (a, b, t) => Math.abs(a - b) <= t * Math.max(1, Math.abs(b));
  const yAt = (field, fy) => { const x = (y[field] || []).find(v => v.fy === fy); return x ? x.value : undefined; };
  const yahooMatch = b => {
    const s = scr[b]; if (!s) return null;
    if (s.netWorth !== undefined && s.anchor && yAt('annualStockholdersEquity', s.anchor) !== undefined) return close(yAt('annualStockholdersEquity', s.anchor), s.netWorth, 0.05);
    if (s.fcf) { let ok = true; for (const f of s.fcf) { const v = yAt('annualFreeCashFlow', f.fy); if (v === undefined) return null; if (!close(v, f.value, 0.03)) ok = false; } return ok; }
    return null;
  };
  const ym = { Consolidated: yahooMatch('Consolidated'), Standalone: yahooMatch('Standalone') };
  const canCompare = ym.Consolidated !== null || ym.Standalone !== null;
  const yBasis = b => ym[b] === true ? b : (!canCompare && b === 'Consolidated' ? 'Not stated by source' : null);
  if (ym.Consolidated !== null || ym.Standalone !== null) log.push({ provider: 'Yahoo Finance', ok: true, msg: `matches Screener's: Consolidated=${ym.Consolidated}, Standalone=${ym.Standalone}` });

  const panel = basis => {
    const p = { basis, ok: false, inputs: {}, missing: [], notes: [], sources: [], log: log.filter(l => !l.basis || l.basis === basis) };
    const I = p.inputs, m = MC[basis] || {}, s = scr[basis] || {}, yb = yBasis(basis);
    const url = { mc: m.url, sc: s.url, yh: 'https://finance.yahoo.com/quote/' + encodeURIComponent(symbol) + '.NS/' };
    // FCF: Screener (reported FCF) -> Moneycontrol (CFO - capex) -> Yahoo
    let name;
    if (s.fcf) { I.fcf = s.fcf.map(x => ({ ...x, source: 'Screener.in (' + basis + ') – Free Cash Flow' })); I.fcfBasis = basis; name = 'sc'; }
    else if (m.fcf) { I.fcf = m.fcf.map(x => ({ ...x, source: 'Moneycontrol (' + basis + ') – ' + m.fcfDetail })); I.fcfBasis = basis; name = 'mc'; }
    else if (yb && (y.annualFreeCashFlow || []).length >= 3) { I.fcf = y.annualFreeCashFlow.slice(-3).map(x => ({ ...x, source: 'Yahoo Finance' })); I.fcfBasis = yb; name = 'yh'; }
    const anchor = I.fcf ? I.fcf[2].fy : null;
    const take = (field, yfield, order) => {
      for (const o of order) {
        if (o === 'mc' && m[field] && m.anchor === anchor) return { fy: anchor, value: m[field].value, source: 'Moneycontrol (' + basis + ') – ' + m[field].detail, basis, from: 'mc' };
        if (o === 'yh' && yb && yAt(yfield, anchor) !== undefined) return { fy: anchor, value: yAt(yfield, anchor), source: 'Yahoo Finance (' + yfield.replace('annual', '') + ')', basis: yb, from: 'yh' };
        if (o === 'sc' && s[field] && s.anchor === anchor) return { fy: anchor, value: s[field].value, source: 'Screener.in (' + basis + ') – ' + s[field].detail, basis, from: 'sc', proxy: field === 'ncl' };
      }
      return null;
    };
    if (anchor) {
      const n = take('ncl', 'annualTotalNonCurrentLiabilitiesNetMinorityInterest', ['mc', 'yh', 'sc']);
      const c = take('cash', 'annualCashAndCashEquivalents', ['mc', 'yh', 'sc']);
      const sh = take('shares', 'annualOrdinarySharesNumber', ['mc', 'sc', 'yh']);
      if (n) { I.ncl = n; I.nclBasis = n.basis; if (n.proxy) { I.nclProxy = true; p.notes.push('Non-current liabilities is Screener.in\'s Borrowings + Other Liabilities (no exact figure was available).'); } }
      if (c) { I.cash = c; I.cashBasis = c.basis; }
      if (sh) { I.shares = sh; I.sharesBasis = sh.basis; }
      [I.fcf && name, n && n.from, c && c.from, sh && sh.from].filter(Boolean).forEach(k => { if (url[k] && !p.sources.some(x => x.url === url[k])) p.sources.push({ name: { mc: 'Moneycontrol', sc: 'Screener.in', yh: 'Yahoo Finance' }[k], url: url[k] }); });
    }
    if (!I.fcf) p.missing.push('Free Cash Flow (3 annual values)');
    if (!I.ncl) p.missing.push('Non-current liabilities');
    if (!I.cash) p.missing.push('Cash and Cash Equivalents');
    if (!I.shares) p.missing.push('Shares outstanding');
    p.ok = p.missing.length === 0;
    return p;
  };
  res.status(200).json({ ok: true, symbol, panels: { Consolidated: panel('Consolidated'), Standalone: panel('Standalone') } });
};
