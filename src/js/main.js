import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/hind-siliguri/400.css';
import '@fontsource/hind-siliguri/500.css';
import '@fontsource/hind-siliguri/700.css';
import { setState, getState } from './state.js';
import { navigate, renderFromLocation, pageFromHash } from './router.js';
import { openDrawer, closeDrawer } from './drawer.js';
import { startSync } from './sync.js';
import { getSession, onAuthChange, currentUser } from './auth.js';
import { initMap } from './map.js';
import { loadDataset } from './transit.js';
import { applyI18n, mountIcons } from './ui.js';
import { t, getLocale, onLocaleChange } from './i18n.js';
import { showIntro } from './intro.js';

function setConnection(online) {
  setState({ online });
  const badge = document.getElementById('connBadge');
  if (badge) badge.hidden = online;
}

async function restoreUser() {
  try {
    const session = await getSession();
    const user = session ? await currentUser() : null;
    setState({ user });
  } catch {
    setState({ user: null });
  }
}

function wireChrome() {
  document.getElementById('menuBtn')?.addEventListener('click', openDrawer);
  document.getElementById('searchBtn')?.addEventListener('click', () => navigate('search', { target: 'to' }));

  document.querySelectorAll('[data-tab]').forEach((button) => {
    button.addEventListener('click', () => {
      const page = button.dataset.tab;
      if (page) navigate(page);
    });
  });

  document.addEventListener('keydown', (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      navigate('search', { target: 'to' });
    }
    if (event.key === 'Escape') closeDrawer();
  });

  window.addEventListener('online', () => setConnection(true));
  window.addEventListener('offline', () => setConnection(false));
  window.addEventListener('popstate', () => renderFromLocation());
  window.addEventListener('hashchange', () => {
    if (pageFromHash() !== getState().page) renderFromLocation();
  });

  onLocaleChange(() => {
    applyI18n(document);
    navigate(getState().page, {}, { replace: true });
  });
}

async function registerServiceWorker() {
  if (!('serviceWorker' in navigator) || location.protocol === 'file:') return;
  if (!import.meta.env.PROD) return;
  try {
    await navigator.serviceWorker.register('/sw.js', { scope: '/' });
  } catch {
    /* the app still works without the offline shell */
  }
}

async function boot() {
  document.documentElement.lang = getLocale();
  setConnection(navigator.onLine);
  applyI18n(document);
  mountIcons();
  wireChrome();
  initMap();
  restoreUser();
  onAuthChange((user) => setState({ user }));
  startSync();
  registerServiceWorker();
  loadDataset().catch(() => {});

  if (!location.hash) history.replaceState({ page: 'home' }, '', '#/home');

  await showIntro(t('intro.tagline'));
  await renderFromLocation();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot, { once: true });
} else {
  boot();
}
