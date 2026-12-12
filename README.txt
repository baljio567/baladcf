BALADCF website - how to put it online (free, no programming tools needed)

1. Create a free account at https://github.com and click "New repository" (name it baladcf, keep it Public or Private).
2. On the new repository page click "uploading an existing file", drag in ALL files and folders from this unzipped folder
   (index.html, companies.js, package.json, and the api folder), then click "Commit changes".
3. Create a free account at https://vercel.com (sign in with GitHub).
4. Click "Add New... > Project", choose your baladcf repository, leave every setting as it is, click "Deploy".
5. Vercel gives you a link like https://baladcf.vercel.app. Open it, load the full NSE list once
   (Load the full NSE list > download the NSE file > choose it), pick a company and click Search.

Notes
- The site fetches data from Yahoo Finance (and Screener.in for FCF if Yahoo has too few years).
- Yahoo does not say whether figures are consolidated or standalone, so results are labelled PROVISIONAL until you confirm the basis.
- If any required field is missing, the valuation is skipped and you can type the missing figure yourself.
- Opening index.html directly from your computer cannot fetch data automatically; use the Vercel link.
