const puppeteer = require('puppeteer-core');
const fs = require('fs');

(async () => {
  const browser = await puppeteer.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: 'new',
    args: ['--no-sandbox']
  });
  const page = await browser.newPage();
  await page.setViewport({ width: 360, height: 360 });
  const data = 'data:image/png;base64,' + fs.readFileSync('assets/icon.png').toString('base64');
  await page.setContent(`<body style="margin:0;display:grid;place-items:center;height:360px;background:#eee"><img src="${data}" style="width:320px;height:320px"></body>`);
  await new Promise((r) => setTimeout(r, 400));
  await page.screenshot({ path: 'tmp-icon.png' });
  await browser.close();
})();
