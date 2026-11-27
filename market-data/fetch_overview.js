// Opens Olymptrade's public "Assets & Trading Conditions" page like a visitor and saves
// the asset overview that the page itself loads (asset list + 1-day, 5-minute closes).
// Usage: node fetch_overview.js out/olymp_overview.json
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const PAGE = 'https://olymptrade.com/pages/trading/assets/';
const out = process.argv[2] || 'out/olymp_overview.json';

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
  let overview = null;
  page.on('response', async (r) => {
    if (r.url().startsWith('https://gw-plus.olymptrade.com/api/assets/overview/')) {
      try { overview = await r.json(); } catch (e) { /* keep waiting */ }
    }
  });
  await page.goto(PAGE, { waitUntil: 'load', timeout: 60000 });
  for (let i = 0; i < 30 && !overview; i++) await page.waitForTimeout(1000);
  await browser.close();
  if (!overview || !Array.isArray(overview.charts)) {
    console.error('The assets page did not load its overview.');
    process.exit(1);
  }
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, JSON.stringify({ fetched_at: new Date().toISOString(), page: PAGE, ...overview }));
  console.log(`saved ${overview.charts.length} assets to ${out}`);
})();
