const puppeteer = require('puppeteer-core');

const SIZES = [
  { width: 360, height: 800 },
  { width: 375, height: 812 },
  { width: 390, height: 844 },
  { width: 412, height: 915 },
  { width: 430, height: 932 }
];

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const browser = await puppeteer.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: 'new',
    args: ['--no-sandbox', '--hide-scrollbars']
  });
  const report = [];

  for (const size of SIZES) {
    const page = await browser.newPage();
    const errors = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });
    page.on('pageerror', (err) => errors.push(String(err)));
    await page.setViewport({ width: size.width, height: size.height, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await page.goto('http://127.0.0.1:5174/#/home', { waitUntil: 'networkidle2' });
    await page.waitForSelector('#homeSheet', { timeout: 15000 });
    await wait(900);

    const base = await page.evaluate(() => {
      const sheet = document.querySelector('#homeSheet');
      const screen = document.querySelector('.map-screen');
      const tabbar = document.querySelector('#tabbar').getBoundingClientRect();
      const sheetRect = sheet.getBoundingClientRect();
      const canvas = document.querySelector('#map canvas');
      return {
        state: sheet.dataset.state,
        sheetHeight: Math.round(sheetRect.height),
        sheetTop: Math.round(sheetRect.top),
        screenHeight: Math.round(screen.getBoundingClientRect().height),
        tabbarBottom: Math.round(window.innerHeight - tabbar.bottom),
        scrollHeight: document.scrollingElement.scrollHeight,
        innerHeight: window.innerHeight,
        canvas: Boolean(canvas),
        lang: document.documentElement.lang,
        title: document.title,
        og: document.querySelector('meta[property="og:image"]')?.content,
        scale: window.visualViewport?.scale
      };
    });

    // Drag the grip up.
    const grip = await page.$('[data-sheet-grip]');
    const box = await grip.boundingBox();
    const cx = box.x + box.width / 2;
    const cy = box.y + 12;
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    for (let i = 1; i <= 10; i += 1) {
      await page.mouse.move(cx, cy - i * 16);
      await wait(20);
    }
    await page.mouse.up();
    await wait(500);
    const afterUp = await page.evaluate(() => ({
      state: document.querySelector('#homeSheet').dataset.state,
      height: Math.round(document.querySelector('#homeSheet').getBoundingClientRect().height)
    }));

    // Drag down from the grip again.
    const grip2 = await page.$('[data-sheet-grip]');
    const box2 = await grip2.boundingBox();
    const cx2 = box2.x + box2.width / 2;
    const cy2 = box2.y + 12;
    await page.mouse.move(cx2, cy2);
    await page.mouse.down();
    for (let i = 1; i <= 14; i += 1) {
      await page.mouse.move(cx2, cy2 + i * 22);
      await wait(20);
    }
    await page.mouse.up();
    await wait(500);
    const afterDown = await page.evaluate(() => ({
      state: document.querySelector('#homeSheet').dataset.state,
      height: Math.round(document.querySelector('#homeSheet').getBoundingClientRect().height)
    }));

    // Map gesture: drag the map behind the collapsed sheet.
    const mapCenterBefore = await page.evaluate(() => document.querySelector('#map').dataset.center);
    const zoomBefore = Number(await page.evaluate(() => document.querySelector('#map').dataset.zoom || 0));
    await page.mouse.move(size.width / 2, Math.round(size.height * 0.3));
    await page.mouse.down();
    for (let i = 1; i <= 8; i += 1) {
      await page.mouse.move(size.width / 2 - i * 12, Math.round(size.height * 0.3) + i * 6);
      await wait(16);
    }
    await page.mouse.up();
    await wait(700);
    const mapCenterAfter = await page.evaluate(() => document.querySelector('#map').dataset.center);

    await page.evaluate(() => {
      const el = document.querySelector('#map canvas');
      el?.dispatchEvent(new WheelEvent('wheel', { deltaY: -240, bubbles: true, cancelable: true, clientX: 200, clientY: 200 }));
    });
    await wait(600);
    const zoomAfter = Number(await page.evaluate(() => document.querySelector('#map').dataset.zoom || 0));
    const viewScale = await page.evaluate(() => window.visualViewport?.scale);

    const overflow = await page.evaluate(() => {
      const doc = document.scrollingElement;
      const wide = [...document.querySelectorAll('body *')].some((el) => el.getBoundingClientRect().right > window.innerWidth + 1);
      return { scrollHeight: doc.scrollHeight, innerHeight: window.innerHeight, wide };
    });

    report.push({ size, base, afterUp, afterDown, mapMoved: mapCenterBefore !== mapCenterAfter, zoomBefore, zoomAfter, viewScale, overflow, errors });

    if (size.width === 390) {
      await page.screenshot({ path: 'tmp-home-collapsed.png' });
      // Expand with the keyboard path (same as a handle tap cycle).
      await page.focus('[data-sheet-toggle]');
      await page.keyboard.press('End');
      await wait(700);
      await page.screenshot({ path: 'tmp-home-full.png' });
      await page.keyboard.press('Home');
      await wait(500);
    }
    await page.close();
  }

  console.log(JSON.stringify(report, null, 2));
  await browser.close();
})();
