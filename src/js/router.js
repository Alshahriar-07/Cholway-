import { setState, getState } from './state.js';
import { hideMap } from './map.js';
import { t } from './i18n.js';
import { applyI18n } from './ui.js';

const SCREENS = {
  home: () => import('./screens/home.js'),
  search: () => import('./screens/search.js'),
  navigation: () => import('./screens/navigation.js'),
  route: () => import('./screens/route.js'),
  nav3d: () => import('./screens/nav3d.js'),
  ride: () => import('./screens/ride.js'),
  community: () => import('./screens/community.js'),
  report: () => import('./screens/report.js'),
  profile: () => import('./screens/profile.js'),
  saved: () => import('./screens/saved.js'),
  rider: () => import('./screens/rider.js'),
  offline: () => import('./screens/offline.js'),
  settings: () => import('./screens/settings.js'),
  diagnostics: () => import('./screens/diagnostics.js'),
  auth: () => import('./screens/auth.js')
};

const TITLE_KEYS = {
  search: 'search.title',
  navigation: 'nav.title',
  route: 'route.title',
  nav3d: 'nav.title',
  ride: 'ride.title',
  community: 'community.title',
  report: 'report.title',
  profile: 'profile.title',
  saved: 'profile.savedTitle',
  rider: 'rider.title',
  offline: 'offline.title',
  settings: 'settings.title',
  diagnostics: 'diag.title',
  auth: 'auth.title'
};

const CHROME_HIDDEN = new Set(['nav3d']);
let params = {};
let mounting = false;
let screenCleanup = null;

export function pageFromHash() {
  const raw = (location.hash || '#/home').replace(/^#\/?/, '');
  const page = raw.split('?')[0] || 'home';
  return SCREENS[page] ? page : 'home';
}

export async function navigate(page, nextParams = {}, { replace = false } = {}) {
  const target = SCREENS[page] ? page : 'home';
  params = nextParams || {};
  const hash = `#/${target}`;
  if (location.hash !== hash) {
    if (replace) history.replaceState({ page: target, params }, '', hash);
    else history.pushState({ page: target, params }, '', hash);
  }
  await mount(target, params);
}

export async function renderFromLocation() {
  await mount(pageFromHash(), history.state?.params || {});
}

export async function mount(page, screenParams = {}) {
  if (mounting) return;
  mounting = true;
  params = screenParams;
  setState({ page });

  const view = document.getElementById('view');
  const tabbar = document.getElementById('tabbar');
  const topbar = document.getElementById('topbar');
  if (!view) {
    mounting = false;
    return;
  }

  if (typeof screenCleanup === 'function') {
    try {
      screenCleanup();
    } catch {
      /* a screen cleanup must never block navigation */
    }
  }
  screenCleanup = null;

  document.body.dataset.page = page;
  view.className = 'view';
  view.dataset.page = page;
  view.innerHTML = '';
  hideMap();
  document.title = page === 'home' ? 'CHOLWAY' : `${t(TITLE_KEYS[page] || 'app.name')} — CHOLWAY`;

  const hideChrome = CHROME_HIDDEN.has(page);
  if (tabbar) tabbar.hidden = hideChrome;
  if (topbar) topbar.hidden = hideChrome;

  document.querySelectorAll('[data-tab]').forEach((button) => {
    const active = button.dataset.tab === page;
    button.classList.toggle('active', active);
    if (active) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  });

  window.scrollTo(0, 0);
  view.classList.remove('screen-enter');
  void view.offsetWidth;
  view.classList.add('screen-enter');

  try {
    const module = await SCREENS[page]();
    const render = module.render || module.default;
    const cleanup = await render(view, screenParams);
    if (typeof cleanup === 'function') screenCleanup = cleanup;
    applyI18n(view);
    view.classList.add('screen-enter');
  } catch (err) {
    console.error('[CHOLWAY] screen failed', page, err);
    view.innerHTML = `<div class="page"><div class="notice error">${err?.message || t('error.unknown')}</div>
      <button class="btn btn-secondary btn-block mt" id="routerRetry">${t('app.retry')}</button></div>`;
    view.querySelector('#routerRetry')?.addEventListener('click', () => mount(page, screenParams));
  } finally {
    mounting = false;
  }
}

export function goBack(fallback = 'home') {
  if (history.length > 1) history.back();
  else navigate(fallback, {}, { replace: true });
}

export function currentPage() {
  return getState().page;
}
