/** Shared display helpers and small UI primitives. */
import { icon, mountIcons } from './icons.js';
import { t, num, decimal, isBangla, localeTag } from './i18n.js';

export { icon, mountIcons };

export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

export function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/** Apply localized text to static markup. */
export function applyI18n(root = document) {
  root.querySelectorAll('[data-i18n]').forEach((el) => {
    el.textContent = t(el.dataset.i18n);
  });
  root.querySelectorAll('[data-i18n-aria]').forEach((el) => {
    el.setAttribute('aria-label', t(el.dataset.i18nAria));
  });
  mountIcons(root);
}

export function fareText(value) {
  if (value == null || value === '' || Number.isNaN(Number(value))) return t('app.unknown');
  return `৳${num(value)}`;
}

export function durationText(minutes) {
  if (minutes == null) return t('app.unknown');
  const total = Math.max(0, Math.round(minutes));
  if (total < 60) return isBangla() ? `${num(total)} মিনিট` : `${num(total)} min`;
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  if (rest === 0) return isBangla() ? `${num(hours)} ঘণ্টা` : `${num(hours)} hr`;
  return isBangla() ? `${num(hours)} ঘ. ${num(rest)} মি.` : `${num(hours)} hr ${num(rest)} min`;
}

export function distanceText(meters) {
  if (meters == null) return t('app.unknown');
  if (meters < 1000) return `${num(Math.round(meters))} m`;
  return `${decimal(meters / 1000)} km`;
}

export function relativeTime(iso) {
  if (!iso) return t('app.unknown');
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return t('app.unknown');
  const diff = Date.now() - then;
  if (diff < 0) return dateText(iso);
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return t('app.now');
  if (mins < 60) return t('app.minutesAgo', { n: num(mins) });
  const hours = Math.floor(mins / 60);
  if (hours < 24) return t('app.hoursAgo', { n: num(hours) });
  const days = Math.floor(hours / 24);
  if (days === 1) return t('app.yesterday');
  if (days < 7) return t('app.daysAgo', { n: num(days) });
  return dateText(iso);
}

export function dateText(iso) {
  if (!iso) return t('app.unknown');
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return t('app.unknown');
  return new Intl.DateTimeFormat(localeTag(), { day: 'numeric', month: 'short', year: 'numeric' }).format(date);
}

export function toast(message, kind = '') {
  const node = $('#toast');
  if (!node) return;
  node.textContent = message;
  node.className = `toast show ${kind}`.trim();
  clearTimeout(toast._timer);
  toast._timer = setTimeout(() => {
    node.className = 'toast';
  }, 2800);
}

export function notice(text, variant = '', iconName = 'info') {
  return `<div class="notice ${variant}">${icon(iconName)}<div>${text}</div></div>`;
}

export function emptyState(title, hint = '', iconName = 'search') {
  return `<div class="empty">${icon(iconName)}<strong>${esc(title)}</strong>${hint ? `<span>${esc(hint)}</span>` : ''}</div>`;
}

export function skeletonRows(count = 3) {
  return `<div class="stack">${Array.from({ length: count }, () => '<div class="skeleton skeleton-row"></div>').join('')}</div>`;
}

export function loadingLine(label) {
  return `<div class="loading-line"><span class="spinner" aria-hidden="true"></span><span>${esc(label)}</span></div>`;
}

/** Read named inputs from a dialog, including radio groups and checkboxes. */
function dialogValues(root) {
  const values = {};
  root.querySelectorAll('input[name], select[name], textarea[name]').forEach((field) => {
    if (field.type === 'radio') {
      if (field.checked) values[field.name] = field.value;
      return;
    }
    if (field.type === 'checkbox') {
      values[field.name] = field.checked;
      return;
    }
    values[field.name] = field.value;
  });
  return values;
}

/** Modal dialog. Resolves with form values when a [data-modal-form] exists. */
export function modal({ title, body = '', confirmText = t('app.done'), cancelText = t('app.cancel'), danger = false }) {
  return new Promise((resolve) => {
    const host = $('#overlay');
    if (!host) return resolve(null);
    const scrim = document.createElement('div');
    scrim.className = 'modal-wrap';
    scrim.innerHTML = `
      <div class="modal" role="dialog" aria-modal="true" aria-label="${esc(title)}">
        <h2>${esc(title)}</h2>
        <div>${body}</div>
        <div class="actions">
          ${cancelText ? `<button class="btn btn-secondary" data-act="cancel">${esc(cancelText)}</button>` : ''}
          <button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-act="ok">${esc(confirmText)}</button>
        </div>
      </div>`;
    host.append(scrim);

    const close = (value) => {
      scrim.remove();
      document.removeEventListener('keydown', onKey);
      resolve(value);
    };
    const onKey = (event) => {
      if (event.key === 'Escape') close(null);
      if (event.key === 'Tab') {
        const focusables = [...scrim.querySelectorAll('button, input, select, textarea, a[href]')];
        if (!focusables.length) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener('keydown', onKey);
    scrim.addEventListener('click', (event) => {
      if (event.target === scrim) return close(null);
      const button = event.target.closest('[data-act]');
      if (!button) return;
      if (button.dataset.act === 'cancel') return close(null);
      const form = scrim.querySelector('[data-modal-form]');
      if (form) return close(Object.fromEntries(new FormData(form)));
      const values = dialogValues(scrim);
      close(Object.keys(values).length ? values : true);
    });
    setTimeout(() => scrim.querySelector('[data-act="ok"]')?.focus(), 30);
  });
}

export function statusTag(text, variant = '') {
  return `<span class="tag ${variant}">${esc(text)}</span>`;
}

export function sectionTitle(label, action = '') {
  return `<div class="section-title"><span>${esc(label)}</span>${action}</div>`;
}
