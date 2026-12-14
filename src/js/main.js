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
import {
  getSession,
  onAuthChange,
  currentUser,
  authUrlError,
  clearAuthParams,
  recoveryRequested,
  AUTH_BOOT
} from './auth.js';
import { promptForPhone } from './account.js';
import { initMap } from './map.js';
import { loadDataset } from './transit.js';
import { applyI18n, mountIcons } from './ui.js';
import { t, getLocale, onLocaleChange } from './i18n.js';
import { showIntro } from './intro.js';
import { CONFIG } from './config.js';

/** Absolute share metadata, only for a real HTTPS deployment. */
function syncShareMetadata() {
  const configured = CONFIG.appUrl;
  const live = location.protocol === 'https:' && !/(localhost|127\.0\.0\.1)/.test(location.hostname) ? location.origin : '';
  const base = String(configured || live).replace(/\/$/, '');
  if (!base) return;
  const image = `${base}/assets/social-preview.png`;
  const set = (selector, attribute, value) => document.querySelector(selector)?.setAttribute(attribute, value);
  set('link[rel="canonical"]', 'href', `${base}/`);
  set('meta[property="og:url"]', 'content', `${base}/`);
  set('meta[property="og:image"]', 'content', image);
  set('meta[name="twitter:image"]', 'content', image);
}

function setConnection(online) {
  setState({ online });
  const badge = document.getElementById('connBadge');
  if (badge) badge.hidden = online;
}

/**
 * Restore the persisted Supabase session before the first screen is mounted.
 * getSession() reads local storage (works offline) and processes a confirmation
 * link that the SDK found in the URL.
 */
async function restoreUser() {
  try {
    const session = await getSession();
    const user = session ? (session.user || (await currentUser())) : null;
    setState({ user: user || null });
    return user || null;
  } catch {
    setState({ user: null });
    return null;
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

/** After a confirmation/recovery link, choose the correct first screen. */
function resolveAuthLanding() {
  const failed = Boolean(authUrlError());
  const recovery = recoveryRequested();
  const fromLink = AUTH_BOOT.hasSessionParams || Boolean(AUTH_BOOT.type);

  if (recovery) {
    clearAuthParams('#/auth');
    return 'auth';
  }
  if (failed && !getState().user) {
    clearAuthParams('#/auth');
    return 'auth';
  }
  if (fromLink) {
    if (!getState().user) {
      clearAuthParams('#/auth');
      return 'auth';
    }
    clearAuthParams('#/home');
    return 'home';
  }
  return null;
}

async function boot() {
  document.documentElement.lang = getLocale();
  syncShareMetadata();
  setConnection(navigator.onLine);
  applyI18n(document);
  mountIcons();
  wireChrome();
  initMap();

  const user = await restoreUser();

  onAuthChange((nextUser, event) => {
    setState({ user: nextUser });
    if (event === 'SIGNED_OUT') return;
    if (nextUser && document.body.dataset.booted) {
      // A confirmation or sign-in finished in this tab; leave the auth screen.
      if (getState().page === 'auth' && !recoveryRequested()) navigate('home', {}, { replace: true });
      promptForPhone().catch(() => {});
    }
  });

  startSync();
  registerServiceWorker();
  loadDataset().catch(() => {});

  if (!location.hash) history.replaceState({ page: 'home' }, '', '#/home');

  await showIntro(t('intro.tagline'));
  document.body.dataset.booted = '1';

  const landing = resolveAuthLanding();
  if (landing) await navigate(landing, {}, { replace: true });
  else await renderFromLocation();

  if ((user || getState().user) && getState().page !== 'auth') promptForPhone().catch(() => {});
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot, { once: true });
} else {
  boot();
}
