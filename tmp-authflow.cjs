const puppeteer = require('puppeteer-core');

const BASE = 'http://127.0.0.1:5176';
const USER_ID = '11111111-1111-1111-1111-111111111111';
const USER = {
  id: USER_ID,
  aud: 'authenticated',
  role: 'authenticated',
  email: 'rider@example.com',
  email_confirmed_at: '2026-01-01T00:00:00Z',
  confirmed_at: '2026-01-01T00:00:00Z',
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
  app_metadata: { provider: 'email', providers: ['email'] },
  user_metadata: {},
  identities: []
};
const SESSION = {
  access_token: 'aaa.bbb.ccc',
  token_type: 'bearer',
  expires_in: 3600,
  expires_at: Math.floor(Date.now() / 1000) + 3600,
  refresh_token: 'refresh-token-123',
  user: USER
};

const log = [];
let savedProfiles = [];

function json(req, status, body) {
  req.respond({
    status,
    contentType: 'application/json',
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': '*',
      'Access-Control-Allow-Methods': 'GET,POST,PATCH,DELETE,OPTIONS'
    },
    body: JSON.stringify(body)
  });
}

(async () => {
  const browser = await puppeteer.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: 'new',
    args: ['--no-sandbox']
  });
  const page = await browser.newPage();
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
  const errors = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));

  await page.setRequestInterception(true);
  page.on('request', async (req) => {
    const url = req.url();
    if (!url.includes('mock.supabase.local')) return req.continue();
    const path = url.replace('https://mock.supabase.local', '');
    const method = req.method();
    if (method === 'OPTIONS') {
      req.respond({
        status: 204,
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Headers': '*',
          'Access-Control-Allow-Methods': 'GET,POST,PATCH,DELETE,OPTIONS'
        }
      });
      return;
    }
    log.push(`${method} ${path.split('?')[0]}`);
    if (path.startsWith('/auth/v1/signup')) return json(req, 200, USER); // no session = needs confirmation
    if (path.startsWith('/auth/v1/token')) return json(req, 200, SESSION);
    if (path.startsWith('/auth/v1/user')) return json(req, 200, USER);
    if (path.startsWith('/auth/v1/resend')) return json(req, 200, {});
    if (path.startsWith('/rest/v1/profiles')) {
      if (method === 'POST') {
        const body = JSON.parse(req.postData() || '{}');
        savedProfiles = [body];
        return json(req, 201, [body]);
      }
      return json(req, 200, savedProfiles);
    }
    return json(req, 404, { message: 'not mocked' });
  });

  // ---------- 1. Sign-up shows the verification screen ----------
  await page.goto(`${BASE}/#/auth`, { waitUntil: 'networkidle2' });
  await new Promise((r) => setTimeout(r, 800));
  const initial = await page.evaluate(() => ({
    title: document.querySelector('.page-title')?.textContent.trim(),
    chips: [...document.querySelectorAll('[data-mode]')].map((b) => b.textContent.trim()),
    fields: [...document.querySelectorAll('input')].map((i) => i.id),
    otpField: Boolean(document.querySelector('#code'))
  }));

  await page.click('[data-mode="signup"]');
  await new Promise((r) => setTimeout(r, 200));
  const signupFields = await page.evaluate(() => [...document.querySelectorAll('input')].map((i) => i.id));

  await page.type('#email', 'rider@example.com');
  await page.type('#password', 'secret123');
  await page.type('#confirm', 'secret123');
  await page.click('#submit');
  await new Promise((r) => setTimeout(r, 1500));
  const pending = await page.evaluate(() => ({
    page: document.body.dataset.page,
    heading: document.querySelector('.auth-pending-title')?.textContent.trim(),
    body: document.querySelector('.auth-pending p')?.textContent.trim(),
    buttons: [...document.querySelectorAll('.panel button')].map((b) => b.textContent.trim())
  }));

  // ---------- 2. Sign in, then the phone prompt ----------
  await page.evaluate(() => document.querySelector('#toSignIn')?.click());
  await new Promise((r) => setTimeout(r, 300));
  await page.type('#email', 'rider@example.com');
  await page.type('#password', 'secret123');
  await page.click('#submit');
  await new Promise((r) => setTimeout(r, 2500));

  const afterLogin = await page.evaluate(() => ({
    page: document.body.dataset.page,
    modal: document.querySelector('.modal h2')?.textContent.trim(),
    modalBody: document.querySelector('.modal .muted')?.textContent.trim(),
    phoneInput: Boolean(document.querySelector('.modal input[name="phone"]')),
    cancel: document.querySelector('.modal [data-act="cancel"]')?.textContent.trim()
  }));

  console.log('AFTER LOGIN', JSON.stringify({ afterLogin, current: await page.evaluate(() => document.querySelector('#view')?.textContent.replace(/\s+/g, ' ').slice(0, 200)), bodyText: await page.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').slice(0, 300)), requests: log }, null, 2));

  if (afterLogin.phoneInput) {
    await page.type('.modal input[name="phone"]', '01712345678');
    await page.click('.modal [data-act="ok"]');
    await new Promise((r) => setTimeout(r, 1500));
  }
  const afterPhone = await page.evaluate(() => ({
    modalOpen: Boolean(document.querySelector('.modal')),
    toast: document.querySelector('#toast')?.textContent.trim()
  }));

  // ---------- 3. Ride booking reuses the saved number ----------
  await page.evaluate(() => (location.hash = '#/ride'));
  await new Promise((r) => setTimeout(r, 1500));
  const ride = await page.evaluate(() => ({
    phoneValue: document.querySelector('#contactPhone')?.value || null
  }));

  // ---------- 4. Reload restores the session and skips the prompt ----------
  await page.reload({ waitUntil: 'networkidle2' });
  await new Promise((r) => setTimeout(r, 2500));
  const restored = await page.evaluate(() => ({
    page: document.body.dataset.page,
    modal: Boolean(document.querySelector('.modal')),
    signedIn: !document.querySelector('#signIn')
  }));

  console.log(JSON.stringify({ initial, signupFields, pending, afterLogin, afterPhone, ride, restored, savedProfiles, requests: log, errors }, null, 2));
  await browser.close();
})().catch((err) => {
  console.error('FAIL', err);
  process.exit(1);
});
