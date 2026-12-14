const puppeteer = require('puppeteer-core');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const browser = await puppeteer.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: 'new',
    args: ['--no-sandbox']
  });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await page.goto('http://192.168.0.102:5174/#/home', { waitUntil: 'networkidle2' });
  await page.waitForSelector('#homeSheet', { timeout: 20000 });
  await wait(1200);
  const info = await page.evaluate(() => ({
    secure: window.isSecureContext,
    sub: document.querySelector('#sheetSub')?.textContent,
    hasHelp: Boolean(document.querySelector('[data-loc-help]')),
    state: document.querySelector('#homeSheet').dataset.state
  }));
  await page.focus('[data-sheet-toggle]');
  await page.keyboard.press('Enter');
  await wait(500);
  await page.screenshot({ path: 'tmp-home-insecure.png' });
  await page.click('[data-tool="locate"]');
  await wait(500);
  const modal = await page.evaluate(() => ({
    open: Boolean(document.querySelector('.modal')),
    title: document.querySelector('.modal h2')?.textContent
  }));
  console.log(JSON.stringify({ info, modal, errors }, null, 2));
  await browser.close();
})();
