// GET /api/baladcf?symbol=ITC -> Baladcf inputs for Consolidated and Standalone, from Screener.in only.
const P = require('../lib/providers');
module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 's-maxage=3600, stale-while-revalidate');
  const symbol = String((req.query && req.query.symbol) || '').toUpperCase();
  if (!/^[A-Z0-9&\-]{1,20}$/.test(symbol)) return res.status(400).json({ ok: false, error: 'Invalid symbol' });
  const log = []; let scr = {};
  try { scr = await P.screener(symbol, log); } catch (e) { log.push({ provider: 'Screener.in', ok: false, msg: e.message }); }
  const panel = basis => {
    const d = scr[basis], p = { basis, ok: false, inputs: {}, missing: [], notes: [], sources: [], log: log.filter(l => !l.basis || l.basis === basis) };
    if (!d) { p.notes.push(`Screener.in has no ${basis} figures for this company (it may not report that basis).`); }
    else {
      p.sources.push({ name: 'Screener.in ' + basis, url: d.url });
      const S = 'Screener.in (' + basis + ')';
      if (d.fcf) { p.inputs.fcf = d.fcf.map(x => ({ fy: x.fy, value: x.value, source: S + ' – Free Cash Flow' })); p.inputs.fcfBasis = basis; }
      if (d.ncl) { p.inputs.ncl = { fy: d.anchor, value: d.ncl.value, source: S + ' – ' + d.ncl.detail }; p.inputs.nclBasis = basis; p.inputs.nclProxy = true; }
      if (d.cash) { p.inputs.cash = { fy: d.anchor, value: d.cash.value, source: S + ' – ' + d.cash.detail }; p.inputs.cashBasis = basis; }
      if (d.shares) { p.inputs.shares = { fy: d.anchor, value: d.shares.value, source: S + ' – ' + d.shares.detail }; p.inputs.sharesBasis = basis; }
    }
    if (!p.inputs.fcf) p.missing.push('Free Cash Flow (3 annual values)');
    if (!p.inputs.ncl) p.missing.push('Non-current liabilities (Borrowings + Other Liabilities)');
    if (!p.inputs.cash) p.missing.push('Cash Equivalents (Screener Other Assets breakdown)');
    if (!p.inputs.shares) p.missing.push('Shares outstanding (Equity Capital ÷ Face Value)');
    p.ok = p.missing.length === 0;
    return p;
  };
  res.status(200).json({ ok: true, symbol, panels: { Consolidated: panel('Consolidated'), Standalone: panel('Standalone') } });
};
