BALADCF website - how to put it online (free, no programming tools needed)

1. Create a free account at https://github.com and click "New repository" (name it baladcf).
2. Open the repository, click "Add file > Upload files", drag in ALL files and folders from this unzipped folder
   (index.html, result.html, engine.js, styles.css, companies.js, package.json, and the api and lib folders).
   If replacing an older version, upload again and overwrite. Click "Commit changes".
3. Create a free account at https://vercel.com (sign in with GitHub).
4. Click "Add New... > Project", choose the baladcf repository, leave every setting as it is, click "Deploy".
   (If it is already deployed, Vercel redeploys by itself after step 2.)
5. Open your Vercel link, pick a company and click Search.

How the data is collected (several websites, per figure, same financial year, known basis)
- Free cash flow:      Screener.in "Free Cash Flow" row -> Moneycontrol (cash from operations - purchase of fixed assets) -> Yahoo.
- Non-current liabilities: Moneycontrol -> Yahoo -> Screener.in (Borrowings + Other Liabilities, labelled PROVISIONAL).
- Cash equivalents:    Moneycontrol -> Yahoo -> Screener.in (Other Assets breakdown).
- Shares:              Moneycontrol -> Screener.in (Equity Capital / Face Value) -> Yahoo.
- Yahoo does not say consolidated or standalone, so it is used for a basis ONLY after its numbers are matched against
  Screener.in's figures for that basis. In practice Yahoo is used for Consolidated.
- Each panel shows the source and year of every figure, and a "Provider log" of what every website returned.
- If a figure is still missing, the panel opens "Inputs" and marks the missing boxes in RED. Type the figure (from Trendlyne,
  the company's results, etc.) and click Run Baladcf.
- Banks and financial companies are not valued; average FCF of zero or less is rejected.
