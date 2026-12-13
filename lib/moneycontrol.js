// Moneycontrol data layer. Standalone and Consolidated are separate URLs, so the basis is certain.
// Moneycontrol has no "Free Cash Flow" row, so FCF = Net Cash From Operating Activities - Purchase Of Fixed Assets
// (both reported lines, same year, same basis). Every step is logged; nothing is estimated.
const H = require('./providers');

async function lookup(symbol) {
  const txt = await H.fetchText('https://www.moneycontrol.com/mccode/common/autosuggestion_solr.php?classic=true&query=' + encodeURIComponent(symbol) + '&type=1&format=json',
    { 'Accept': 'application/json, text/javascript, */*', 'Referer': 'https://www.moneycontrol.com/' });
  let j; try { j = JSON.parse(txt); } catch (e) { throw new Error('search reply was not JSON'); }
  const arr = Array.isArray(j) ? j : [];
  const hit = arr.find(x => x && x.link_src && new RegExp('/' + symbol.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$', 'i').test(x.link_src)) || arr.find(x => x && x.sc_id && x.sc_id.toUpperCase() === symbol) || arr[0];
  if (!hit || !hit.link_src) throw new Error('company not found in Moneycontrol search');
  const seg = hit.link_src.split('/').filter(Boolean);
  return { slug: seg[seg.length - 2], code: hit.sc_id || seg[seg.length - 1], page: hit.link_src };
}
// Parse every <table> separately and merge rows (first occurrence of a label wins).
function allSeries(html) {
  const rows = {}, periods = [];
  for (const chunk of html.split(/<table/i).slice(1)) {
    const sm = H.seriesMap(H.tableRows('<table' + chunk)); if (!sm) continue;
    periods.push(...sm.periods);
    for (const [k, v] of Object.entries(sm.rows)) if (!rows[k]) rows[k] = v;
  }
  return Object.keys(rows).length ? { rows, periods } : null;
}

async function moneycontrol(symbol, basis, log) {
  const tag = { provider: 'Moneycontrol', basis }, out = { notes: [] };
  let id;
  try { id = await lookup(symbol); log.push({ ...tag, ok: true, msg: `found ${id.slug}/${id.code}` }); }
  catch (e) { log.push({ ...tag, ok: false, msg: 'company lookup: ' + e.message }); return out; }
  const pre = basis === 'Consolidated' ? 'consolidated-' : '';
  const U = n => `https://www.moneycontrol.com/financials/${id.slug}/${pre}${n}/${id.code}`;
  const urls = { bs: U('balance-sheetVI'), cf: U('cash-flowVI'), ra: U('ratiosVI') };
  const pages = {};
  await Promise.all(Object.entries(urls).map(async ([k, u]) => {
    try { pages[k] = allSeries(await H.fetchText(u, { 'Accept': 'text/html', 'Referer': 'https://www.moneycontrol.com/' }));
      if (!pages[k]) log.push({ ...tag, ok: false, msg: `${k === 'bs' ? 'balance sheet' : k === 'cf' ? 'cash flow' : 'ratios'} page had no data tables in its HTML (may need JavaScript, or access was blocked)` }); }
    catch (e) { log.push({ ...tag, ok: false, msg: `${k === 'bs' ? 'balance sheet' : k === 'cf' ? 'cash flow' : 'ratios'} page: ${e.message}` }); }
  }));
  out.url = urls.bs;

  // Free cash flow = CFO - capex, for each year present in both lines
  if (pages.cf) {
    const cfo = H.find(pages.cf.rows, /^net cash.*operating activit/i), capex = H.find(pages.cf.rows, /^purchase of (fixed assets|property|tangible)/i);
    if (!cfo || !capex) log.push({ ...tag, ok: false, msg: 'cash flow: ' + (!cfo ? 'operating cash flow row not found' : 'purchase of fixed assets row not found') });
    else {
      const pts = cfo.pts.map(p => { const c = H.at(capex, p.fy); return c === undefined ? null : { fy: p.fy, value: p.value - Math.abs(c) }; }).filter(Boolean).sort((a, b) => H.key(a.fy) - H.key(b.fy)).slice(-3);
      if (pts.length < 3) log.push({ ...tag, ok: false, msg: 'cash flow: fewer than 3 years of CFO and capex' });
      else { out.fcf = pts; out.fcfDetail = `"${cfo.label}" minus "${capex.label}"`; out.fcfUrl = urls.cf; log.push({ ...tag, ok: true, msg: 'FCF (CFO − purchase of fixed assets) ' + pts.map(p => p.fy).join(', ') }); }
    }
  }
  const anchor = out.fcf ? out.fcf[2].fy : (pages.bs ? pages.bs.periods.slice().sort((a, b) => H.key(a) - H.key(b)).pop() : null);
  out.anchor = anchor;
  if (pages.bs && anchor) {
    const ncl = H.find(pages.bs.rows, /^total non[\s-]*current liabilities/i), cash = H.find(pages.bs.rows, /^cash and cash equivalents$/i),
          eq = H.find(pages.bs.rows, /^(equity share capital|total share capital)/i);
    const nv = H.at(ncl, anchor), cv = H.at(cash, anchor);
    if (nv !== undefined) { out.ncl = { value: nv, detail: `"${ncl.label}"` }; log.push({ ...tag, ok: true, msg: `${ncl.label} ${anchor} = ${nv}` }); } else log.push({ ...tag, ok: false, msg: 'balance sheet: Total Non-Current Liabilities not found for ' + anchor });
    if (cv !== undefined) { out.cash = { value: cv, detail: `"${cash.label}"` }; log.push({ ...tag, ok: true, msg: `${cash.label} ${anchor} = ${cv}` }); } else log.push({ ...tag, ok: false, msg: 'balance sheet: Cash And Cash Equivalents not found for ' + anchor });
    // shares = equity share capital / face value
    const ev = H.at(eq, anchor), fvRow = pages.ra && H.find(pages.ra.rows, /^face value/i), fv = fvRow ? (H.at(fvRow, anchor) !== undefined ? H.at(fvRow, anchor) : fvRow.pts[fvRow.pts.length - 1].value) : undefined;
    if (ev !== undefined && fv > 0) { out.shares = { value: ev / fv, detail: `"${eq.label}" ₹${ev} cr ÷ Face Value ₹${fv}` }; log.push({ ...tag, ok: true, msg: `shares ${(ev / fv).toFixed(4)} crore (share capital ÷ face value)` }); }
    else log.push({ ...tag, ok: false, msg: 'shares: ' + (ev === undefined ? 'equity share capital row not found' : 'face value not found on ratios page') });
  }
  return out;
}
module.exports = { moneycontrol };
