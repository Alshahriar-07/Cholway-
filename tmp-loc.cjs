const puppeteer = require('puppeteer-core');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const ORIGIN = 'http://127.0.0.1:5174';

async function open(browser, perms, geo) {
  const context = browser.defaultBrowserContext();
  try {
    await context.overridePermissions(ORIGIN, perms);
  } catch {
    /* ignore */
  }
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  if (geo) await page.setGeolocation(geo);
  let promptCalls = 0;
  await page.exposeFunction('__countGeo', () => { promptCalls += 1; });
  await page.evaluateOnNewDocument(() => {
    const original = navigator.geolocation.getCurrentPosition.bind(navigator.geolocation);
    navigator.geolocation.getCurrentPosition = (...args) => {
      window.__countGeo?.();
      return original(...args);
    };
  });
  await page.goto(`${ORIGIN}/#/home`, { waitUntil: 'networkidle2' });
  await page.waitForSelector('#homeSheet');
  await wait(1200);
  return { page, errors, count: () => promptCalls };
}

(async () => {
  const browser = await puppeteer.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: 'new',
    args: ['--no-sandbox']
  });

  // Granted + real emulated coordinates.
  const granted = await open(browser, ['geolocation'], { latitude: 23.7509, longitude: 90.3934, accuracy: 18 });
  await wait(1500);
  const grantedInfo = await granted.page.evaluate(() => ({
    sub: document.querySelector('#sheetSub')?.textContent,
    marker: document.querySelectorAll('.mk-user').length,
    center: document.querySelector('#map')?.dataset.center
  }));
  console.log('granted', JSON.stringify(grantedInfo), 'calls', granted.count(), 'errors', JSON.stringify(granted.errors));
  await granted.page.close();

  // Denied.
  const denied = await open(browser, []);
  const deniedInfo = await denied.page.evaluate(() => ({
    sub: document.querySelector('#sheetSub')?.textContent,
    deniedCard: Boolean(document.querySelector('[data-loc-help]')),
    calls: document.querySelectorAll('[data-loc-enable]').length
  }));
  await wait(1200);
  console.log('denied', JSON.stringify(deniedInfo), 'calls', denied.count(), 'errors', JSON.stringify(denied.errors));
  // Tap the map locate tool: must not re-prompt, must show the help dialog path.
  await denied.page.click('[data-tool="locate"]');
  await wait(900);
  const afterTap = await denied.page.evaluate(() => ({
    modal: Boolean(document.querySelector('.modal')),
    title: document.querySelector('.modal h2')?.textContent,
    sub: document.querySelector('#sheetSub')?.textContent
  }));
  console.log('denied-tap', JSON.stringify(afterTap), 'calls', denied.count());
  await denied.page.close();

  await browser.close();
})();
