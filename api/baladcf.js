// GET /api/baladcf?symbol=ITC -> Baladcf inputs for Consolidated and Standalone.
// Moneycontrol first; Screener.in only fills a figure Moneycontrol could not provide (same year, same basis).
const P = require('../lib/providers');
const { moneycontrol } = require('../lib/moneycontrol');
module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 's-maxage=3600, stale-while-revalidate');
  const symbol = String((req.query && req.query.symbol) || '').toUpperCase();
  if (!/^[A-Z0-9&\-]{1,20}$/.test(symbol)) return res.status(400).json({ ok: false, error: 'Invalid symbol' });
  const log = [], B = ['Consolidated', 'Standalone'];
  const [mcs, scr] = await Promise.all([
    Promise.all(B.map(b => moneycontrol(symbol, b, log).catch(e => { log.push({ provider: 'Moneycontrol', basis: b, ok: false, msg: e.message }); return {}; }))),
    P.screener(symbol, log).catch(e => { log.push({ provider: 'Screener.in', ok: false, msg: e.message }); return {}; })
  ]);
  const MC = { Consolidated: mcs[0], Standalone: mcs[1] };
  const panel = basis => {
    const m = MC[basis] || {}, s = scr[basis] || {}, p = { basis, ok: false, inputs: {}, missing: [], notes: [], sources: [], log: log.filter(l => !l.basis || l.basis === basis) };
    const I = p.inputs, S = 'Screener.in (' + basis + ')', M = 'Moneycontrol (' + basis + ')';
    if (m.fcf) { I.fcf = m.fcf.map(x => ({ fy: x.fy, value: x.value, source: M + ' – ' + m.fcfDetail })); I.fcfBasis = basis; p.sources.push({ name: 'Moneycontrol cash flow', url: m.fcfUrl }); I.fcfCalc = true; }
    else if (s.fcf) { I.fcf = s.fcf.map(x => ({ fy: x.fy, value: x.value, source: S + ' – Free Cash Flow' })); I.fcfBasis = basis; p.sources.push({ name: 'Screener.in ' + basis, url: s.url }); p.notes.push('Free cash flow came from Screener.in because Moneycontrol did not provide it.'); }
    const anchor = I.fcf ? I.fcf[2].fy : null;
    if (anchor) {
      if (m.ncl && m.anchor === anchor) { I.ncl = { fy: anchor, value: m.ncl.value, source: M + ' – ' + m.ncl.detail }; I.nclBasis = basis; }
      else if (s.ncl && s.anchor === anchor) { I.ncl = { fy: anchor, value: s.ncl.value, source: S + ' – ' + s.ncl.detail }; I.nclBasis = basis; I.nclProxy = true; p.notes.push('Non-current liabilities came from Screener.in (Borrowings + Other Liabilities) because Moneycontrol did not provide it.'); }
      if (m.cash && m.anchor === anchor) { I.cash = { fy: anchor, value: m.cash.value, source: M + ' – ' + m.cash.detail }; I.cashBasis = basis; }
      else if (s.cash && s.anchor === anchor) { I.cash = { fy: anchor, value: s.cash.value, source: S + ' – ' + s.cash.detail }; I.cashBasis = basis; }
      if (m.shares && m.anchor === anchor) { I.shares = { fy: anchor, value: m.shares.value, source: M + ' – ' + m.shares.detail }; I.sharesBasis = basis; }
      else if (s.shares && s.anchor === anchor) { I.shares = { fy: anchor, value: s.shares.value, source: S + ' – ' + s.shares.detail }; I.sharesBasis = basis; }
      if (m.url && (I.ncl || I.cash || I.shares)) p.sources.push({ name: 'Moneycontrol ' + basis, url: m.url });
    }
    if (!I.fcf) p.missing.push('Free Cash Flow (3 annual values)');
    if (!I.ncl) p.missing.push('Total Non-Current Liabilities (same year as FCF)');
    if (!I.cash) p.missing.push('Cash And Cash Equivalents (same year as FCF)');
    if (!I.shares) p.missing.push('Shares outstanding');
    p.ok = p.missing.length === 0;
    return p;
  };
  res.status(200).json({ ok: true, symbol, panels: { Consolidated: panel('Consolidated'), Standalone: panel('Standalone') } });
};
