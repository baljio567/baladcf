BALADCF website - how to put it online (free, no programming tools needed)

1. Create a free account at https://github.com and click "New repository" (name it baladcf, keep it Public or Private).
2. On the new repository page click "uploading an existing file", drag in ALL files and folders from this unzipped folder
   (index.html, result.html, engine.js, styles.css, companies.js, package.json, and the api and lib folders), then click "Commit changes".
3. Create a free account at https://vercel.com (sign in with GitHub).
4. Click "Add New... > Project", choose your baladcf repository, leave every setting as it is, click "Deploy".
5. Vercel gives you a link like https://baladcf.vercel.app. Open it, load the full NSE list once
   (Load the full NSE list > download the NSE file > choose it), pick a company and click Search.

Notes
- The site fetches data from Yahoo Finance (and Screener.in for FCF if Yahoo has too few years).
- Yahoo does not say whether figures are consolidated or standalone, so results are labelled PROVISIONAL until you confirm the basis.
- If any required field is missing, the valuation is skipped and you can type the missing figure yourself.
- Opening index.html directly from your computer cannot fetch data automatically; use the Vercel link.

How the two results work
- Search opens result.html, which shows a Consolidated panel and a Standalone panel, plus a summary at the top.
- Screener.in states its basis, so FCF is fetched separately for each. Yahoo Finance does not state a basis, so its balance-sheet
  figures are used for a basis only when Yahoo's FCF matches Screener's FCF for that basis.
- If a panel cannot be completed (often Standalone), it is skipped and says exactly what is missing. Open "Inputs" in that panel,
  type the figures (e.g. from Trendlyne's standalone view) and click Run Baladcf.

Multiple data sources (per field)
- Each required figure is taken from the first website that has it for the SAME financial year as the free cash flow.
- Order: Screener.in (FCF), then Yahoo Finance (only if its FCF matches Screener's for that basis), Moneycontrol, Tickertape.
- Every panel has a "Provider log" showing which website worked, which failed and why. If something fails, copy that log to Claude to fix it.
- Not fetched: Trendlyne (its tables load through JavaScript, so a server sees nothing), Bullkarma (page structure unknown), Alpha Vantage (needs a key and does not state the basis).
