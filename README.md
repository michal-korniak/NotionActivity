# NotionActivity

Step and calorie statistics from the Notion database **Aktywność**, read live from the Notion API in the browser. Same setup as NotionFamilyTree: Vite + React + TypeScript + Tailwind, the token and database link are entered on the start screen and kept only in the browser's localStorage, and the last import is cached there. Notion is queried only when connecting and when you press the refresh button; opening the page shows the cached data.

## Running

```
npm install
npm run dev
```

Notion's API sends no CORS headers, so locally the Vite dev/preview server proxies `/notion-api` to `api.notion.com`. The GitHub Pages build (`.github/workflows/deploy.yml`) points `VITE_NOTION_API_BASE` at the Cloudflare Worker proxy instead.

## Connecting

1. Create an internal integration at https://www.notion.so/profile/integrations (read content is enough) and copy its secret.
2. In Notion, open **Aktywność** → `•••` → **Connections** and add the integration.
3. Paste the secret and the database link on the start screen.

The database needs `Data` (date) and `Kroki` (number); `Kalorie` (number), `Urządzenie` and `Dodatkowe informacje` (text) are optional.

## What it shows

Everything switches between steps and calories, and can be filtered by period (including a custom date range) and device; until a device is picked it shows the one used on the most recent day. Settings, the token and the cached data stay in the browser's localStorage. A day reaches the daily minimum when it has at least the chosen steps **or** calories (default 6,000 steps or 300 kcal).

- Average, median, total, typical range (P25–P75), share of days at the minimum, streaks, weekdays vs weekends, with change vs the previous period
- Daily chart with a 7-, 30- or 90-day rolling median
- Calendar heatmap: green when the minimum was reached, orange when missed, with a tooltip per day
- Percentiles (P5–P95, quartiles, maximum with its date, average) with a box plot and comparison to the previous period
- Average and median by day of week, distribution, year over year (median, average, P25–P75), seasonality
- Calories burned per 1,000 steps, top 10 days, records, devices
