BALADCF website - how to put it online (free, no programming tools needed)

1. Create a free account at https://github.com and click "New repository" (name it baladcf).
2. Open the repository, click "Add file > Upload files", drag in ALL files and folders from this unzipped folder
   (index.html, result.html, engine.js, styles.css, companies.js, package.json, and the api and lib folders).
   If replacing an older version, upload again and overwrite. Click "Commit changes".
3. Create a free account at https://vercel.com (sign in with GitHub).
4. Click "Add New... > Project", choose the baladcf repository, leave every setting as it is, click "Deploy".
   (If it is already deployed, Vercel redeploys by itself after step 2.)
5. Open your Vercel link, pick a company and click Search.

How the data is collected
- Search opens result.html with two panels: Consolidated and Standalone. Moneycontrol is used first.
- Moneycontrol pages used (standalone and consolidated are separate pages, so the basis is certain):
    balance sheet:  Total Non-Current Liabilities, Cash And Cash Equivalents, Equity Share Capital
    cash flow:      Net Cash From Operating Activities and Purchase Of Fixed Assets
    ratios:         Face Value
- Free cash flow = Net Cash From Operating Activities - Purchase Of Fixed Assets (Moneycontrol has no FCF row), latest 3 years.
- Shares = Equity Share Capital / Face Value.
- Screener.in is used ONLY to fill a figure Moneycontrol could not provide, for the same year and basis. The panel says so.
- If a figure is still missing, that panel is skipped and its "Provider log" shows exactly what each website returned.
- Banks and financial companies are not valued; average FCF of zero or less is rejected.
