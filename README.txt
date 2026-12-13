BALADCF website - how to put it online (free, no programming tools needed)

1. Create a free account at https://github.com and click "New repository" (name it baladcf).
2. Open the repository, click "Add file > Upload files", drag in ALL files and folders from this unzipped folder
   (index.html, result.html, engine.js, styles.css, companies.js, package.json, and the api and lib folders).
   If you are replacing an older version, upload again and choose to overwrite. Click "Commit changes".
3. Create a free account at https://vercel.com (sign in with GitHub).
4. Click "Add New... > Project", choose the baladcf repository, leave every setting as it is, click "Deploy".
   (If it is already deployed, Vercel redeploys by itself after step 2.)
5. Open your Vercel link, optionally load the full NSE list (Load the full NSE list), pick a company and click Search.

How it works
- Search opens result.html with two panels: Consolidated and Standalone. Data comes ONLY from Screener.in.
- Free cash flow: Screener's "Free Cash Flow" row, the latest 3 annual years (half-year columns are ignored).
- Shares: Equity Capital divided by Face Value (Screener).
- Cash equivalents: the "Cash Equivalents" line inside Screener's Other Assets breakdown. The breakdown is accepted only
  if it adds up to the page's own Other Assets total for that basis, so consolidated and standalone cannot get mixed.
- Non-current liabilities: Screener.in does not publish this exact figure. The site uses Borrowings + Other Liabilities for the
  same year (it can include some current liabilities, so it tends to be conservative). Results are labelled PROVISIONAL for this
  reason. You can type the exact figure into "Inputs" and click Run Baladcf.
- If a figure cannot be found, that panel is skipped and its "Provider log" says exactly what Screener returned.
- Banks and financial companies are not valued; average FCF of zero or less is rejected.
