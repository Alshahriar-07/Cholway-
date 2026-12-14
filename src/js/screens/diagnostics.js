/**
 * Development-only diagnostics.
 *
 * This screen talks to the same services the app uses and reports what it
 * actually saw. It never shows a token, a key, a password or a secret header.
 * In a production build the screen refuses to run.
 */
import { CONFIG, apiConfigured, liveConfigured, supabaseConfigured, configSummary } from '../config.js';
import { api, live } from '../api.js';
import { getSession, isEmailConfirmed } from '../auth.js';
import { esc, icon, notice } from '../ui.js';
import { t } from '../i18n.js';

const ENABLED = Boolean(import.meta.env.DEV);

function ms(start) {
  return `${Math.round(performance.now() - start)} ms`;
}

async function run(name, fn) {
  const started = performance.now();
  try {
    const detail = await fn();
    return { name, status: 'ok', detail: detail || t('diag.ok'), time: ms(started) };
  } catch (err) {
    return {
      name,
      status: 'error',
      detail: err?.message || t('app.unknown'),
      time: ms(started)
    };
  }
}

function skip(name, detail) {
  return { name, status: 'skip', detail, time: '—' };
}

function row(check) {
  const tone = check.status === 'ok' ? 'ok' : check.status === 'error' ? 'bad' : '';
  const label = check.status === 'ok' ? t('diag.ok') : check.status === 'error' ? t('diag.error') : t('diag.skip');
  return `<div class="list-row">
    <span class="grow">${esc(check.name)}<span class="sub">${esc(check.detail)}</span></span>
    <span class="tag ${tone}">${esc(label)}</span>
    <span class="muted tiny">${esc(check.time)}</span>
  </div>`;
}

export async function render(view) {
  if (!ENABLED) {
    view.innerHTML = `<div class="page"><div class="page-head"><h1 class="page-title">${esc(t('diag.title'))}</h1></div>
      ${notice(esc(t('diag.notBuilt')), 'warn', 'lock')}</div>`;
    return;
  }

  const summary = configSummary();

  view.innerHTML = `<div class="page" aria-label="${esc(t('diag.title'))}">
    <div class="page-head">
      <button type="button" class="back-btn" id="back" aria-label="${esc(t('app.back'))}">${icon('back')}</button>
      <h1 class="page-title">${esc(t('diag.title'))}</h1>
    </div>
    ${notice(esc(t('diag.subtitle')), 'info', 'shield')}

    <div class="section-title"><span>${esc(t('diag.config'))}</span></div>
    <div class="list">
      <div class="list-row"><span class="grow">API base</span><span class="val">${esc(summary.apiBaseUrl || t('app.notConfigured'))}</span></div>
      <div class="list-row"><span class="grow">Live base</span><span class="val">${esc(CONFIG.liveBaseUrl || t('app.notConfigured'))}</span></div>
      <div class="list-row"><span class="grow">Supabase URL</span><span class="val">${esc(summary.supabaseOrigin || t('app.notConfigured'))}</span></div>
      <div class="list-row"><span class="grow">Supabase key</span><span class="val">${esc(summary.supabaseKey)}</span></div>
      <div class="list-row"><span class="grow">App URL</span><span class="val">${esc(summary.appUrl || t('app.notConfigured'))}</span></div>
      <div class="list-row"><span class="grow">Build</span><span class="val">${esc(summary.production ? 'production' : 'development')}</span></div>
    </div>

    <div class="section-title"><span>${esc(t('diag.run'))}</span></div>
    <div id="diagResults" class="list">${notice(esc(t('app.loading')), '')}</div>
    <button type="button" class="btn btn-secondary btn-block mt" id="runChecks">${esc(t('diag.run'))}</button>
  </div>`;

  view.querySelector('#back').addEventListener('click', () => history.back());

  async function checks() {
    const results = [];

    results.push(
      await run(t('diag.api'), async () => {
        if (!apiConfigured) throw new Error(t('diag.noApi'));
        const health = await api.health({ timeout: 8000 });
        const dataset = health?.dataset || {};
        const services = health?.services || {};
        return `ok=${health?.ok === true} · routes=${Number(dataset.routes) || 0} · supabase=${services.supabase === true} · serviceRole=${services.serviceRole === true} · ai=${services.ai === true}`;
      })
    );

    results.push(
      await run(t('diag.transit'), async () => {
        if (!apiConfigured) throw new Error(t('diag.noApi'));
        const data = await api.transit({ timeout: 10000 });
        const routes = Array.isArray(data?.routes) ? data.routes.length : 0;
        const stops = Array.isArray(data?.stops) ? data.stops.length : 0;
        if (!routes || !stops) return `${t('diag.datasetEmpty')} (routes=${routes}, stops=${stops})`;
        return `routes=${routes} · stops=${stops}`;
      })
    );

    results.push(
      await run(t('diag.search'), async () => {
        if (!apiConfigured) throw new Error(t('diag.noApi'));
        const payload = await api.search('mirpur', { timeout: 10000 });
        const count = Array.isArray(payload?.results) ? payload.results.length : 0;
        return count ? `results=${count}` : t('diag.searchEmpty');
      })
    );

    if (!supabaseConfigured) {
      results.push(skip(t('diag.supabase'), t('app.notConfigured')));
    } else {
      results.push(
        await run(t('diag.supabase'), async () => {
          const res = await fetch(`${CONFIG.supabaseUrl}/auth/v1/health`, {
            headers: { apikey: CONFIG.supabaseAnonKey, Accept: 'application/json' },
            cache: 'no-store'
          });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          return `HTTP ${res.status}`;
        })
      );
    }

    results.push(
      await run(t('diag.session'), async () => {
        if (!supabaseConfigured) throw new Error(t('app.notConfigured'));
        const session = await getSession();
        if (!session) return t('diag.signedOut');
        return `${t('diag.signedIn')} · ${isEmailConfirmed(session.user) ? t('diag.confirmed') : t('diag.unconfirmed')}`;
      })
    );

    if (!liveConfigured) {
      results.push(skip(t('diag.worker'), t('diag.noWorker')));
    } else {
      results.push(
        await run(t('diag.worker'), async () => {
          const health = await live.health({ timeout: 8000 });
          return `HTTP ok · ${JSON.stringify(health).slice(0, 120)}`;
        })
      );
    }

    results.push(
      await run(t('diag.map'), async () => {
        if (!CONFIG.mapStyleUrl) throw new Error(t('app.notConfigured'));
        return CONFIG.mapStyleUrl;
      })
    );

    const host = view.querySelector('#diagResults');
    if (!host?.isConnected) return;
    host.innerHTML = results.map(row).join('');
  }

  const button = view.querySelector('#runChecks');
  button.addEventListener('click', async () => {
    button.disabled = true;
    view.querySelector('#diagResults').innerHTML = notice(esc(t('diag.running')), '');
    await checks();
    if (button.isConnected) button.disabled = false;
  });

  await checks();
}
