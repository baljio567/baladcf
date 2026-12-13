// Screener.in-only data layer for Baladcf. Every figure comes from Screener.in pages for a basis the page itself states.
// Every attempt is logged so failures are visible. Nothing is invented.
const UA = 'Mozilla/5.0 (compatible; BaladcfBot/1.0)';
const MONN = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];

function normPeriod(s) {            // "Mar 25" / "Mar 2025" / "Mar'25" -> "Mar 2025"
  const m = String(s || '').trim().match(/^([A-Za-z]{3,9})[\s'’\-\/]*((?:19|20)?\d{2})$/);
  if (!m) return null;
  const mi = MONN.findIndex(x => x.toLowerCase() === m[1].slice(0, 3).toLowerCase()); if (mi < 0) return null;
  return `${MONN[mi]} ${m[2].length === 2 ? '20' + m[2] : m[2]}`;
}
const num = s => { let t = String(s).replace(/,/g, '').replace(/&nbsp;/g, '').trim(); if (!t || /^-+$/.test(t)) return NaN;
  const neg = /^\(.*\)$/.test(t); t = t.replace(/[()₹%]/g, ''); const v = parseFloat(t); return neg ? -v : v; };
const strip = h => h.replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
const key = fy => { const [m, y] = fy.split(' '); return +y * 12 + MONN.indexOf(m); };

async function fetchText(url, extra) {
  const r = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'en-IN,en;q=0.9', ...(extra || {}) } });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.text();
}
function tableRows(html) {
  const rows = [];
  for (const m of html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) rows.push([...m[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map(c => strip(c[1])));
  return rows;
}
// All rows of a table as {label -> [{fy,value}]}, using the period header row.
function seriesMap(rows) {
  const hi = rows.findIndex(r => r.filter(c => normPeriod(c)).length >= 2);
  if (hi < 0) return null;
  const head = rows[hi], out = {};
  for (const r of rows.slice(hi + 1)) {
    if (!r[0]) continue;
    const pts = []; head.forEach((h, i) => { const fy = normPeriod(h), v = num(r[i] === undefined ? '' : r[i]); if (fy && !isNaN(v)) pts.push({ fy, value: v }); });
    if (pts.length) out[r[0].replace(/\s*\+\s*$/, '')] = pts;
  }
  return { periods: head.map(normPeriod).filter(Boolean), rows: out };
}
const find = (rows, re) => { const k = Object.keys(rows).find(l => re.test(l)); return k ? { label: k, pts: rows[k] } : null; };
const at = (s, fy) => { const p = s && s.pts.find(x => x.fy === fy); return p ? p.value : undefined; };
// Annual periods = those whose month is the company's year-end month (most frequent month among periods)
function annualOf(periods) {
  const cnt = {}; periods.forEach(p => { const m = p.split(' ')[0]; cnt[m] = (cnt[m] || 0) + 1; });
  const fm = Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a])[0];
  return periods.filter(p => p.startsWith(fm + ' ')).sort((a, b) => key(a) - key(b));
}
const section = (html, id) => { const s = html.split(new RegExp('id="' + id + '"'))[1]; return s ? s.split('</table>')[0] + '</table>' : null; };
const ratio = (html, name) => { const m = html.match(new RegExp('<span[^>]*class="name"[^>]*>\\s*' + name + '\\s*</span>([\\s\\S]*?)</li>', 'i')); if (!m) return NaN;
  const n = m[1].match(/<span[^>]*class="number"[^>]*>\s*([\d,\.]+)\s*<\/span>/i); return n ? num(n[1]) : NaN; };

// Expandable "+" breakdown (e.g. Other Assets -> Cash Equivalents). The basis is verified by checking that the
// breakdown adds up to the page's own total for that basis, so a wrong-basis reply can never be used silently.
async function schedule(html, parent, sectionName, pageTotal, fy, url, basis, log) {
  const ids = [...new Set([...html.matchAll(/data-(?:company|warehouse)-id="(\d+)"/g)].map(m => m[1]))];
  if (!ids.length) { log.push({ provider: 'Screener.in', basis, ok: false, msg: `${parent} breakdown: company id not found on page` }); return null; }
  const variants = basis === 'Consolidated' ? ['&consolidated=true', '&consolidated=', ''] : ['', '&consolidated='];
  let lastErr = 'no reply matched the page total';
  for (const id of ids) for (const v of variants) {
    try {
      const text = await fetchText(`https://www.screener.in/api/company/${id}/schedules/?parent=${encodeURIComponent(parent).replace(/%20/g, '+')}&section=${sectionName}${v}`,
        { 'X-Requested-With': 'XMLHttpRequest', 'Referer': url, 'Accept': 'application/json, text/html' });
      const vals = {};
      try { const j = JSON.parse(text);
        for (const [label, byP] of Object.entries(j)) if (byP && typeof byP === 'object') for (const [p, val] of Object.entries(byP)) if (normPeriod(p) === fy) vals[label] = num(val);
      } catch (e) { const sm = seriesMap(tableRows(text)); if (sm) for (const [label, pts] of Object.entries(sm.rows)) { const x = pts.find(q => q.fy === fy); if (x) vals[label] = x.value; } }
      const labels = Object.keys(vals).filter(l => !isNaN(vals[l]));
      if (!labels.length) { lastErr = 'empty breakdown'; continue; }
      const sum = labels.reduce((s, l) => s + vals[l], 0);
      if (Math.abs(sum - pageTotal) <= 0.01 * Math.max(1, Math.abs(pageTotal))) return { vals, labels };
      lastErr = `breakdown total ${sum} did not match page total ${pageTotal} (wrong basis or period)`;
    } catch (e) { lastErr = e.message; }
  }
  log.push({ provider: 'Screener.in', basis, ok: false, msg: `${parent} breakdown: ${lastErr}` });
  return null;
}

/* Everything for one company, per basis, from Screener.in only. */
async function screener(symbol, log) {
  const enc = encodeURIComponent(symbol), base = 'https://www.screener.in/company/' + enc + '/';
  const pages = await Promise.allSettled([base + 'consolidated/', base, base + 'standalone/'].map(async u => ({ u, html: await fetchText(u, { 'Accept': 'text/html' }) })));
  pages.forEach((r, i) => { if (r.status === 'rejected') log.push({ provider: 'Screener.in', ok: false, msg: ['consolidated', 'default', 'standalone'][i] + ' page: ' + r.reason.message }); });
  const out = {};
  for (const r of pages) {
    if (r.status !== 'fulfilled') continue;
    const { u, html } = r.value;
    const basis = /Consolidated Figures/i.test(html) ? 'Consolidated' : /Standalone Figures/i.test(html) ? 'Standalone' : null;
    if (!basis || out[basis]) continue;
    const d = { url: u, notes: [] }; out[basis] = d;
    const tag = { provider: 'Screener.in', basis };
    // --- Free cash flow (3 latest annual) ---
    const cfT = section(html, 'cash-flow'), cf = cfT && seriesMap(tableRows(cfT)), fcfRow = cf && find(cf.rows, /^free cash flow/i);
    if (!fcfRow) log.push({ ...tag, ok: false, msg: 'Free Cash Flow row not found' });
    else {
      const ann = annualOf(cf.periods), pts = ann.map(fy => ({ fy, value: at(fcfRow, fy) })).filter(x => x.value !== undefined).slice(-3);
      if (pts.length < 3) log.push({ ...tag, ok: false, msg: 'fewer than 3 annual FCF values' });
      else { d.fcf = pts; log.push({ ...tag, ok: true, msg: 'FCF ' + pts.map(p => p.fy).join(', ') }); }
    }
    if (!d.fcf) continue;
    const anchor = d.fcf[2].fy; d.anchor = anchor;
    // --- Balance sheet items for the same year ---
    const bsT = section(html, 'balance-sheet'), bs = bsT && seriesMap(tableRows(bsT));
    if (!bs) { log.push({ ...tag, ok: false, msg: 'balance sheet table not found' }); continue; }
    const resv = at(find(bs.rows, /^reserves/i), anchor); const eq = at(find(bs.rows, /^equity capital/i), anchor), borr = at(find(bs.rows, /^borrowings/i), anchor),
          ol = at(find(bs.rows, /^other liabilities/i), anchor), oa = at(find(bs.rows, /^other assets/i), anchor), fv = ratio(html, 'Face Value');
    if (eq !== undefined && resv !== undefined) d.netWorth = eq + resv;
    if (eq !== undefined && fv > 0) { d.shares = { value: eq / fv, detail: `Equity Capital ₹${eq} cr ÷ Face Value ₹${fv}` }; log.push({ ...tag, ok: true, msg: `shares ${(eq / fv).toFixed(4)} crore (Equity Capital ÷ Face Value)` }); }
    else log.push({ ...tag, ok: false, msg: 'shares: Equity Capital or Face Value not found' });
    if (borr !== undefined && ol !== undefined) { d.ncl = { value: borr + ol, detail: `Borrowings ₹${borr} cr + Other Liabilities ₹${ol} cr` }; log.push({ ...tag, ok: true, msg: `non-current liabilities proxy ${(borr + ol).toFixed(2)} (Borrowings + Other Liabilities)` }); }
    else log.push({ ...tag, ok: false, msg: 'Borrowings / Other Liabilities not found for ' + anchor });
    if (oa !== undefined) {
      const sc = await schedule(html, 'Other Assets', 'balance-sheet', oa, anchor, u, basis, log);
      if (sc) { const k = sc.labels.find(l => /^cash equivalents?$/i.test(l.trim())) || sc.labels.find(l => /^cash (and|&|plus) cash equivalents/i.test(l.trim()));
        if (k) { d.cash = { value: sc.vals[k], detail: `"${k}" in Other Assets breakdown` }; log.push({ ...tag, ok: true, msg: `cash equivalents ${sc.vals[k]} (${k})` }); }
        else log.push({ ...tag, ok: false, msg: 'no "Cash Equivalents" line in Other Assets breakdown (lines: ' + sc.labels.join(', ') + ')' }); }
    } else log.push({ ...tag, ok: false, msg: 'Other Assets not found for ' + anchor });
  }
  return out;
}
module.exports = { screener, normPeriod, seriesMap, annualOf, fetchText, tableRows, find, at, key };
