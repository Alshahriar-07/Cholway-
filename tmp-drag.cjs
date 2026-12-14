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
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await page.goto('http://127.0.0.1:5174/#/home', { waitUntil: 'networkidle2' });
  await page.waitForSelector('#homeSheet');
  await wait(800);

  await page.evaluate(() => {
    window.__events = [];
    const grip = document.querySelector('[data-sheet-grip]');
    for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel']) {
      grip.addEventListener(type, (e) => window.__events.push(`${type}:${Math.round(e.clientY)}`));
    }
  });

  const drag = async (label, steps) => {
    const box = await (await page.$('[data-sheet-grip]')).boundingBox();
    const x = box.x + box.width / 2;
    const y = box.y + 14;
    await page.mouse.move(x, y);
    await page.mouse.down();
    for (const dy of steps) {
      await page.mouse.move(x, y + dy);
      await wait(16);
    }
    await page.mouse.up();
    await wait(500);
    const info = await page.evaluate(() => ({
      state: document.querySelector('#homeSheet').dataset.state,
      height: Math.round(document.querySelector('#homeSheet').getBoundingClientRect().height),
      events: window.__events.splice(0).length
    }));
    console.log(label, JSON.stringify(info));
  };

  await drag('up-slow', [-40, -80, -120, -160, -200]);
  await drag('down-slow', [40, 90, 140, 190, 240]);
  await drag('down-slow2', [40, 90, 140, 190, 240]);

  const mapInfo = await page.evaluate(() => {
    window.__mapEvents = [];
    const canvas = document.querySelector('#map canvas');
    for (const type of ['mousedown', 'mousemove', 'mouseup']) {
      canvas.addEventListener(type, () => window.__mapEvents.push(type));
    }
    return { center: document.querySelector('#map').dataset.center };
  });
  const bx = 195;
  const by = 260;
  await page.mouse.move(bx, by);
  await page.mouse.down();
  for (let i = 1; i <= 10; i += 1) {
    await page.mouse.move(bx - i * 10, by + i * 4);
    await wait(16);
  }
  await page.mouse.up();
  await wait(900);
  const after = await page.evaluate(() => ({
    center: document.querySelector('#map').dataset.center,
    mapEvents: window.__mapEvents.length,
    state: document.querySelector('#homeSheet').dataset.state
  }));
  console.log('map', JSON.stringify({ before: mapInfo, after }));
  console.log('errors', JSON.stringify(errors));
  await browser.close();
})();
