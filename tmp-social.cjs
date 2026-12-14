const puppeteer = require('puppeteer-core');
const fs = require('fs');

const b64 = (file) => fs.readFileSync(file).toString('base64');

(async () => {
  const browser = await puppeteer.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: 'new',
    args: ['--no-sandbox', '--force-color-profile=srgb']
  });
  const page = await browser.newPage();
  await page.setViewport({ width: 1200, height: 630, deviceScaleFactor: 1 });

  const icon = 'data:image/png;base64,' + b64('assets/icon.png');
  const font = (weight) =>
    'data:font/woff2;base64,' +
    b64(`node_modules/@fontsource/inter/files/inter-latin-${weight}-normal.woff2`);

  const html = `<!doctype html><html><head><meta charset="utf-8"><style>
    @font-face { font-family: Inter; font-weight: 400; src: url(${font(400)}) format('woff2'); }
    @font-face { font-family: Inter; font-weight: 600; src: url(${font(600)}) format('woff2'); }
    @font-face { font-family: Inter; font-weight: 700; src: url(${font(700)}) format('woff2'); }
    * { box-sizing: border-box; }
    html, body { margin: 0; width: 1200px; height: 630px; }
    body {
      font-family: Inter, system-ui, sans-serif;
      background: #F7F7F5;
      color: #15171C;
      padding: 68px 76px;
      display: flex;
      flex-direction: column;
      position: relative;
      overflow: hidden;
    }
    .glow {
      position: absolute; right: -140px; top: -160px;
      width: 620px; height: 620px; border-radius: 50%;
      background: radial-gradient(circle at 40% 40%, rgba(243,101,35,0.16), rgba(243,101,35,0) 62%);
    }
    .brand { display: flex; align-items: center; gap: 18px; }
    .brand img { width: 66px; height: 66px; border-radius: 18px; box-shadow: 0 12px 28px rgba(18,20,24,0.18); }
    .brand .name { font-size: 25px; font-weight: 700; letter-spacing: 0.16em; }
    .rule { width: 60px; height: 5px; border-radius: 4px; background: #F36523; margin: 54px 0 26px; }
    h1 { margin: 0; font-size: 74px; line-height: 1.02; letter-spacing: -0.035em; font-weight: 700; max-width: 900px; }
    p { margin: 24px 0 0; font-size: 24px; line-height: 1.42; color: #4A4F58; max-width: 720px; font-weight: 400; }
    .foot { margin-top: auto; display: flex; align-items: center; gap: 12px; font-size: 17px; color: #6B717C; }
    .dot { width: 6px; height: 6px; border-radius: 50%; background: #F36523; }
    .mark { position: absolute; right: 76px; bottom: 62px; font-size: 17px; font-weight: 600; letter-spacing: 0.14em; color: #15171C; opacity: 0.5; }
  </style></head><body>
    <div class="brand"><img src="${icon}" alt=""><span class="name">CHOLWAY</span></div>
    <div class="rule"></div>
    <h1>Smart maps &amp; navigation</h1>
    <p>Public transport routes, offline data and community road updates. Built for Bangladesh.</p>
    <div class="foot"><span class="dot"></span><span>Navigate with confidence</span></div>
  </body></html>`;

  await page.setContent(html, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  await new Promise((r) => setTimeout(r, 300));
  await page.screenshot({ path: 'public/assets/social-preview.png' });
  await browser.close();
})();
