const puppeteer = require('puppeteer-core');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const PAGES = ['home', 'navigation', 'ride', 'profile', 'community', 'report', 'saved', 'offline', 'settings', 'search', 'auth'];
const BASE = process.env.BASE || 'http://127.0.0.1:5174';

(async () => {
  const browser = await puppeteer.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: 'new',
    args: ['--no-sandbox']
  });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.text().includes('404')) errors.push(m.text());
  });
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });

  const rows = [];
  for (const name of PAGES) {
    await page.goto(`${BASE}/#/${name}`, { waitUntil: 'networkidle2' });
    await wait(1500);
    const info = await page.evaluate(() => {
      const doc = document.scrollingElement;
      const wide = [...document.querySelectorAll('body *')].filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.right > window.innerWidth + 1;
      }).length;
      return {
        page: document.body.dataset.page,
        scrollHeight: doc.scrollHeight,
        innerHeight: window.innerHeight,
        wide,
        tabbar: document.querySelector('#tabbar')?.hidden === false,
        sheet: document.querySelector('#homeSheet')?.dataset.state || null
      };
    });
    rows.push({ name, ...info });
  }
  console.log(JSON.stringify(rows, null, 2));
  console.log('errors', JSON.stringify(errors));
  await browser.close();
})();
