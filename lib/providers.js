// Data providers for Baladcf. Every provider returns only figures whose reporting basis it can state,
// and every attempt is logged so failures are visible. Nothing is ever estimated.
const UA = 'Mozilla/5.0 (compatible; BaladcfBot/1.0)';
const MON = ['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];
const MONN = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];

// "Mar 25", "Mar 2025", "Mar'25", "March 2025" -> "Mar 2025"; anything else -> null
function normPeriod(s) {
  const m = String(s || '').trim().replace(/&nbsp;/g, ' ').match(/^([A-Za-z]{3,9})[\s'’\-\/]*((?:19|20)?\d{2})$/);
  if (!m) return null;
  const mi = MON.indexOf(m[1].slice(0, 3).toLowerCase()); if (mi < 0) return null;
  let y = m[2]; if (y.length === 2) y = '20' + y;
  return `${MONN[mi]} ${y}`;
}
const num = s => {
  let t = String(s).replace(/,/g, '').replace(/&nbsp;/g, '').trim(); if (!t || /^-+$/.test(t)) return NaN;
  const neg = /^\(.*\)$/.test(t); t = t.replace(/[()]/g, ''); const v = parseFloat(t); return neg ? -v : v;
};
const strip = h => h.replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();

async function fetchText(url, accept) {
  const r = await fetch(url, { headers: { 'User-Agent': UA, 'Accept': accept || 'text/html', 'Accept-Language': 'en-IN,en;q=0.9' } });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.text();
}
async function fetchJson(url) { return JSON.parse(await fetchText(url, 'application/json')); }

// Parse every HTML table row into arrays of cell text.
function tableRows(html) {
  const rows = [];
  for (const m of html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi))
    rows.push([...m[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map(c => strip(c[1])));
  return rows;
}
// From rows, find the period header and the first row whose label matches; returns [{fy,value}] for the latest `n` periods.
function pickSeries(rows, labelRe, n) {
  const hi = rows.findIndex(r => r.filter(c => normPeriod(c)).length >= 2);
  if (hi < 0) return { err: 'no period header row found in static HTML' };
  const head = rows[hi];
  for (const r of rows.slice(hi + 1)) {
    if (!r[0] || !labelRe.test(r[0])) continue;
    const pts = [];
    head.forEach((h, i) => { const fy = normPeriod(h), v = num(r[i] === undefined ? '' : r[i]); if (fy && !isNaN(v)) pts.push({ fy, value: v }); });
    if (pts.length) return { label: r[0], pts, order: head.map(normPeriod).filter(Boolean) };
  }
  return { err: 'row not found: ' + labelRe };
}
// Chronological order helper (oldest -> newest) using the period text itself
const key = fy => { const [m, y] = fy.split(' '); return +y * 12 + MONN.indexOf(m); };
const latest = (pts, n) => pts.slice().sort((a, b) => key(a.fy) - key(b.fy)).slice(-n);

/* ---------- Screener.in: FCF, basis stated on page ---------- */
async function screener(symbol, log) {
  const enc = encodeURIComponent(symbol), base = 'https://www.screener.in/company/' + enc + '/';
  const out = {};
  const results = await Promise.allSettled([base + 'consolidated/', base, base + 'standalone/'].map(async u => ({ u, html: await fetchText(u) })));
  results.forEach((r, i) => { if (r.status === 'rejected') log.push({ provider: 'Screener.in', ok: false, msg: ['consolidated', 'default', 'standalone'][i] + ' page: ' + r.reason.message }); });
  for (const r of results) {
    if (r.status !== 'fulfilled') continue;
    const { u, html } = r.value;
    const basis = /Consolidated Figures/i.test(html) ? 'Consolidated' : /Standalone Figures/i.test(html) ? 'Standalone' : null;
    if (!basis || out[basis]) continue;
    const sec = html.split(/id="cash-flow"/)[1];
    if (!sec) { log.push({ provider: 'Screener.in', basis, ok: false, msg: 'cash-flow section not found' }); continue; }
    const s = pickSeries(tableRows(sec.split('</table>')[0] + '</table>'), /free cash flow/i, 3);
    if (s.err) { log.push({ provider: 'Screener.in', basis, ok: false, msg: 'FCF: ' + s.err }); continue; }
    const pts = latest(s.pts, 3);
    if (pts.length < 3) { log.push({ provider: 'Screener.in', basis, ok: false, msg: 'FCF: fewer than 3 years' }); continue; }
    out[basis] = { fcf: pts, url: u };
    log.push({ provider: 'Screener.in', basis, ok: true, msg: 'FCF found for ' + pts.map(p => p.fy).join(', ') });
  }
  return out;
}

/* ---------- Yahoo Finance: basis NOT stated ---------- */
async function yahoo(symbol, log) {
  const ys = symbol + '.NS';
  const types = ['annualFreeCashFlow', 'annualTotalNonCurrentLiabilitiesNetMinorityInterest', 'annualCashAndCashEquivalents', 'annualOrdinarySharesNumber'];
  try {
    const j = await fetchJson('https://query1.finance.yahoo.com/ws/fundamentals-timeseries/v1/finance/timeseries/' + encodeURIComponent(ys) +
      '?symbol=' + encodeURIComponent(ys) + '&type=' + types.join(',') + '&merge=false&period1=1420070400&period2=' + Math.floor(Date.now() / 1000));
    const out = {};
    for (const r of (j.timeseries && j.timeseries.result) || []) {
      const t = r.meta && r.meta.type && r.meta.type[0];
      out[t] = (r[t] || []).filter(x => x && x.reportedValue && typeof x.reportedValue.raw === 'number')
        .map(x => { const [yy, mm] = x.asOfDate.split('-'); return { fy: `${MONN[+mm - 1]} ${yy}`, value: x.reportedValue.raw / 1e7, date: x.asOfDate }; });
    }
    log.push({ provider: 'Yahoo Finance', ok: true, msg: 'fetched (basis not stated by Yahoo)' });
    return out;
  } catch (e) { log.push({ provider: 'Yahoo Finance', ok: false, msg: e.message }); return {}; }
}

/* ---------- Moneycontrol: standalone/consolidated chosen by URL ---------- */
async function moneycontrolIds(symbol) {
  const j = await fetchJson('https://www.moneycontrol.com/mccode/common/autosuggestion_solr.php?classic=true&query=' + encodeURIComponent(symbol) + '&type=1&format=json');
  const hit = (Array.isArray(j) ? j : []).find(x => x && x.link_src && new RegExp('/' + symbol + '$', 'i').test(x.link_src)) || (Array.isArray(j) ? j[0] : null);
  if (!hit || !hit.link_src) throw new Error('company not found in Moneycontrol search');
  const seg = hit.link_src.split('/').filter(Boolean); return { slug: seg[seg.length - 2], code: seg[seg.length - 1] };
}
async function moneycontrol(symbol, basis, log) {
  const out = {}, tag = { provider: 'Moneycontrol', basis };
  let ids;
  try { ids = await moneycontrolIds(symbol); } catch (e) { log.push({ ...tag, ok: false, msg: 'lookup: ' + e.message }); return out; }
  const pre = basis === 'Consolidated' ? 'consolidated-' : '';
  const bs = `https://www.moneycontrol.com/financials/${ids.slug}/${pre}balance-sheetVI/${ids.code}`;
  const cf = `https://www.moneycontrol.com/financials/${ids.slug}/${pre}cash-flowVI/${ids.code}`;
  const [b, c] = await Promise.allSettled([fetchText(bs), fetchText(cf)]);
  if (b.status === 'fulfilled') {
    const n = pickSeries(tableRows(b.value), /^total non[\s-]*current liabilities/i, 1);
    if (n.err) log.push({ ...tag, ok: false, msg: 'balance sheet: ' + n.err }); else { out.ncl = { ...latest(n.pts, 1)[0], url: bs, label: n.label }; log.push({ ...tag, ok: true, msg: 'non-current liabilities ' + out.ncl.fy }); }
    const k = pickSeries(tableRows(b.value), /^cash (and|plus|&) cash equivalents$/i, 1);
    if (!k.err) { out.cash = { ...latest(k.pts, 1)[0], url: bs, label: k.label }; log.push({ ...tag, ok: true, msg: 'cash equivalents (balance sheet) ' + out.cash.fy }); }
  } else log.push({ ...tag, ok: false, msg: 'balance sheet page: ' + b.reason.message });
  if (!out.cash) {
    if (c.status === 'fulfilled') {
      const k = pickSeries(tableRows(c.value), /cash and cash equivalents.*(end|closing)/i, 1);
      if (k.err) log.push({ ...tag, ok: false, msg: 'cash flow page: ' + k.err }); else { out.cash = { ...latest(k.pts, 1)[0], url: cf, label: k.label }; log.push({ ...tag, ok: true, msg: 'cash equivalents (cash-flow statement, end of year) ' + out.cash.fy }); }
    } else log.push({ ...tag, ok: false, msg: 'cash flow page: ' + c.reason.message });
  }
  return out;
}

/* ---------- Tickertape: best effort on the static page ---------- */
async function tickertape(symbol, basis, log) {
  const out = {}, tag = { provider: 'Tickertape', basis };
  let slug;
  try {
    const j = await fetchJson('https://api.tickertape.in/search?text=' + encodeURIComponent(symbol) + '&types=stock');
    const s = ((j.data && j.data.stocks) || []).find(x => x.ticker && x.ticker.toUpperCase() === symbol) || ((j.data && j.data.stocks) || [])[0];
    if (!s || !s.slug) throw new Error('company not found in Tickertape search'); slug = s.slug;
  } catch (e) { log.push({ ...tag, ok: false, msg: 'lookup: ' + e.message }); return out; }
  const view = basis.toLowerCase();
  const get = async (stmt, label, re, field) => {
    const url = `https://www.tickertape.in/stocks/${slug}/financials?checklist=basic&period=annual&statement=${stmt}&view=${view}`;
    try {
      const s = pickSeries(tableRows(await fetchText(url)), re, 1);
      if (s.err) log.push({ ...tag, ok: false, msg: label + ': ' + s.err + ' (page is probably rendered by JavaScript)' });
      else { out[field] = { ...latest(s.pts, 1)[0], url, label: s.label }; log.push({ ...tag, ok: true, msg: label + ' ' + out[field].fy }); }
    } catch (e) { log.push({ ...tag, ok: false, msg: label + ': ' + e.message }); }
  };
  await get('balance', 'non-current liabilities', /^total non[\s-]*current liabilities/i, 'ncl');
  await get('balance', 'cash equivalents', /^cash (and|plus|&) cash equivalents$/i, 'cash');
  return out;
}

/* ---------- Providers not implemented (logged so the reason is visible) ---------- */
function notes(log) {
  log.push({ provider: 'Trendlyne', ok: false, msg: 'not fetched: its financial tables are filled in by JavaScript, so a server sees no data (checked)' });
  log.push({ provider: 'Bullkarma', ok: false, msg: 'not fetched: no usable standalone page structure could be identified' });
  log.push({ provider: 'Alphave / Alpha Vantage', ok: false, msg: 'not fetched: needs an API key and does not state standalone vs consolidated' });
}
module.exports = { normPeriod, tableRows, pickSeries, latest, screener, yahoo, moneycontrol, tickertape, notes, key };
