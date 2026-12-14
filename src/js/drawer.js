import { icon } from './icons.js';
import { t } from './i18n.js';
import { esc } from './ui.js';
import { navigate } from './router.js';

function items() {
  return [
    { page: 'community', icon: 'flag', label: t('community.title') },
    { page: 'report', icon: 'warning', label: t('report.title') },
    { page: 'offline', icon: 'download', label: t('offline.title') },
    { page: 'rider', icon: 'route', label: t('rider.title') },
    { page: 'settings', icon: 'settings', label: t('settings.title') }
  ];
}

let open = false;

function close() {
  open = false;
  const overlay = document.getElementById('overlay');
  if (overlay) overlay.innerHTML = '';
  document.getElementById('menuBtn')?.focus({ preventScroll: true });
}

export function openDrawer() {
  if (open) return;
  open = true;
  const overlay = document.getElementById('overlay');
  if (!overlay) return;
  overlay.innerHTML = `
    <div class="scrim" data-close="1">
      <aside class="drawer" role="dialog" aria-modal="true" aria-label="${esc(t('app.menu'))}">
        <div class="drawer-head">
          <img src="/assets/icon.png" alt="" width="40" height="40">
          <div>
            <div class="drawer-name">CHOLWAY</div>
            <div class="drawer-tag">${esc(t('app.tagline'))}</div>
          </div>
          <button type="button" class="drawer-close" data-close="1" aria-label="${esc(t('app.close'))}">${icon('close')}</button>
        </div>
        <nav class="drawer-nav" aria-label="More pages">
          ${items()
            .map(
              (item) => `<button type="button" class="drawer-item" data-goto="${item.page}">
                ${icon(item.icon)}<span>${esc(item.label)}</span>${icon('chevron', 'chev')}
              </button>`
            )
            .join('')}
        </nav>
        <div class="drawer-foot">
          <a class="emergency-btn" href="tel:999">${icon('emergency')} ${esc(t('app.emergency'))}</a>
          <p>${esc(t('app.emergencyNote'))}</p>
        </div>
      </aside>
    </div>`;

  overlay.querySelectorAll('[data-close]').forEach((el) => {
    el.addEventListener('click', (event) => {
      if (event.target === el) close();
    });
  });
  overlay.querySelectorAll('[data-goto]').forEach((button) => {
    button.addEventListener('click', () => {
      close();
      navigate(button.dataset.goto);
    });
  });
  overlay.querySelector('.drawer-close')?.addEventListener('click', close);
  overlay.querySelector('.drawer-item')?.focus({ preventScroll: true });
}

export function closeDrawer() {
  if (open) close();
}

export function isDrawerOpen() {
  return open;
}
