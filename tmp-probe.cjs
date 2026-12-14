const puppeteer = require('puppeteer-core');
(async () => {
  const browser = await puppeteer.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: 'new',
    args: ['--no-sandbox']
  });
  const page = await browser.newPage();
  page.on('response', (r) => { if (r.status() >= 400) console.log('HTTP', r.status(), r.url()); });
  page.on('requestfailed', (r) => console.log('failed', r.url(), r.failure()?.errorText));
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await page.goto('http://127.0.0.1:5174/#/home', { waitUntil: 'networkidle2' });
  await new Promise((r) => setTimeout(r, 2500));
  await page.focus('[data-sheet-grip]');
  await page.keyboard.press('End');
  await new Promise((r) => setTimeout(r, 700));
  const metrics = await page.evaluate(() => {
    const s = document.querySelector('#homeSheet').getBoundingClientRect();
    const p = document.querySelector('.map-screen').getBoundingClientRect();
    return { top: Math.round(s.top), height: Math.round(s.height), parentTop: Math.round(p.top), parentBottom: Math.round(p.bottom), state: document.querySelector('#homeSheet').dataset.state };
  });
  console.log('full metrics', JSON.stringify(metrics));
  await page.screenshot({ path: 'tmp-home-full2.png' });
  await browser.close();
})();
