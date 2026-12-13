// GET /api/baladcf?symbol=ITC  -> Baladcf inputs separately for Consolidated and Standalone.
// Each field is taken from the first provider that has it for the SAME reporting year; sources are listed per field.
const P = require('../lib/providers');
const MONN = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const yearEnded = d => { const [y, m, dd] = d.split('-'); return `Year ended ${+dd} ${MONN[+m - 1]} ${y}`; };

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 's-maxage=3600, stale-while-revalidate');
  const symbol = String((req.query && req.query.symbol) || '').toUpperCase();
  if (!/^[A-Z0-9&\-]{1,20}$/.test(symbol)) return res.status(400).json({ ok: false, error: 'Invalid symbol' });
  const enc = encodeURIComponent(symbol);
  const log = []; P.notes(log);

  const bases = ['Consolidated', 'Standalone'];
  const [scr, y, mc, tt] = await Promise.all([
    P.screener(symbol, log), P.yahoo(symbol, log),
    Promise.all(bases.map(b => P.moneycontrol(symbol, b, log))),
    Promise.all(bases.map(b => P.tickertape(symbol, b, log)))
  ]);
  const M = { Consolidated: mc[0], Standalone: mc[1] }, T = { Consolidated: tt[0], Standalone: tt[1] };

  // Does Yahoo's FCF match a basis' FCF from Screener? (Yahoo does not state its own basis.)
  const yFcf = Object.fromEntries((y.annualFreeCashFlow || []).map(x => [x.fy, x.value]));
  const matches = b => {
    const s = scr[b]; if (!s) return null; let ok = true;
    for (const f of s.fcf) { const v = yFcf[f.fy]; if (v === undefined) return null; if (Math.abs(v - f.value) > 0.03 * Math.max(1, Math.abs(f.value))) ok = false; }
    return ok;
  };
  const ym = { Consolidated: matches('Consolidated'), Standalone: matches('Standalone') };
  const canCompare = ym.Consolidated !== null || ym.Standalone !== null;
  const yahooBasis = b => ym[b] === true ? b : (!canCompare && b === 'Consolidated' ? 'Not stated by source' : null);

  const panel = basis => {
    const p = { basis, ok: false, inputs: {}, missing: [], notes: [], sources: [] };
    const src = (name, url) => { if (url && !p.sources.some(s => s.url === url)) p.sources.push({ name, url }); };
    const yb = yahooBasis(basis), I = p.inputs;

    // 1) FCF (3 years): Screener (stated basis) -> Yahoo only if verified for this basis
    if (scr[basis]) { I.fcf = scr[basis].fcf.map(x => ({ fy: x.fy, value: x.value, source: 'Screener.in (' + basis + ')' })); I.fcfBasis = basis; src('Screener.in ' + basis, scr[basis].url); }
    else if (yb && (y.annualFreeCashFlow || []).length >= 3) {
      I.fcf = y.annualFreeCashFlow.slice(0, 3).reverse().map(x => ({ fy: x.fy, value: x.value, source: 'Yahoo Finance' })); I.fcfBasis = yb;
    }
    const anchor = I.fcf ? I.fcf[2].fy : null;

    // 2) NCL and cash: first provider (same year as FCF) with the field
    const cands = field => {
      const arr = [];
      const yfield = field === 'ncl' ? 'annualTotalNonCurrentLiabilitiesNetMinorityInterest' : 'annualCashAndCashEquivalents';
      if (yb) { const x = (y[yfield] || []).find(v => !anchor || v.fy === anchor); if (x) arr.push({ ...x, basis: yb, source: 'Yahoo Finance (' + yfield.replace('annual', '') + ')', url: 'https://finance.yahoo.com/quote/' + enc + '.NS/' }); }
      for (const [name, set] of [['Moneycontrol', M[basis]], ['Tickertape', T[basis]]])
        if (set && set[field] && (!anchor || set[field].fy === anchor)) arr.push({ ...set[field], basis, source: name + ' (' + basis + ', "' + set[field].label + '")', url: set[field].url });
      return arr;
    };
    for (const f of ['ncl', 'cash']) {
      const c = cands(f)[0];
      if (c) { I[f] = { fy: c.fy, value: c.value, source: c.source }; I[f + 'Basis'] = c.basis; src(c.source.split(' (')[0], c.url); }
      else if (anchor) p.notes.push(`${f === 'ncl' ? 'Non-current liabilities' : 'Cash equivalents'} for ${anchor} (${basis}) not available from any provider.`);
    }
    // 3) Shares: not basis dependent
    const sh = (y.annualOrdinarySharesNumber || []).find(v => !anchor || v.fy === anchor) || (y.annualOrdinarySharesNumber || [])[0];
    if (sh) { I.shares = { fy: yearEnded(sh.date), value: sh.value, source: 'Yahoo Finance (OrdinarySharesNumber, annual; same for both bases)' }; I.sharesBasis = basis; src('Yahoo Finance', 'https://finance.yahoo.com/quote/' + enc + '.NS/'); }

    if (!I.fcf) p.missing.push('Free Cash Flow (3 annual values)');
    if (!I.ncl) p.missing.push('Total Non Current Liabilities (annual, same year as FCF)');
    if (!I.cash) p.missing.push('Cash and Cash Equivalents (annual, same year as FCF)');
    if (!I.shares) p.missing.push('Shares outstanding');
    p.ok = p.missing.length === 0;
    p.log = log.filter(l => !l.basis || l.basis === basis);
    return p;
  };
  res.status(200).json({ ok: true, symbol, panels: { Consolidated: panel('Consolidated'), Standalone: panel('Standalone') } });
};
