/**
 * Geolocation wrapper with permission-state handling.
 * Real device coordinates only. Never substitutes a hardcoded position.
 */
import { t } from './i18n.js';

export const GEO = {
  GRANTED: 'granted',
  DENIED: 'denied',
  PROMPT: 'prompt',
  UNSUPPORTED: 'unsupported',
  UNAVAILABLE: 'unavailable',
  TIMEOUT: 'timeout'
};

const DENIED_KEY = 'cholway.locationDenied';

export function supported() {
  return typeof navigator !== 'undefined' && 'geolocation' in navigator;
}

/** Permission state: granted | denied | prompt | unsupported. */
export async function permissionState() {
  if (!supported()) return GEO.UNSUPPORTED;
  try {
    if (navigator.permissions?.query) {
      const status = await navigator.permissions.query({ name: 'geolocation' });
      return status.state === 'granted' || status.state === 'denied' ? status.state : GEO.PROMPT;
    }
  } catch {
    /* Safari privacy settings can block the query */
  }
  try {
    if (localStorage.getItem(DENIED_KEY) === '1') return GEO.DENIED;
  } catch {
    /* storage blocked */
  }
  return GEO.PROMPT;
}

export function rememberDenied(denied) {
  try {
    if (denied) localStorage.setItem(DENIED_KEY, '1');
    else localStorage.removeItem(DENIED_KEY);
  } catch {
    /* storage blocked */
  }
}

function toPosition(pos) {
  return {
    lat: pos.coords.latitude,
    lon: pos.coords.longitude,
    accuracy: Number.isFinite(pos.coords.accuracy) ? pos.coords.accuracy : null,
    heading: Number.isFinite(pos.coords.heading) ? pos.coords.heading : null,
    speed: Number.isFinite(pos.coords.speed) ? pos.coords.speed : null,
    at: new Date(pos.timestamp).toISOString()
  };
}

export class GeoError extends Error {
  constructor(code, message) {
    super(message || code);
    this.name = 'GeoError';
    this.code = code;
  }
}

function mapError(err) {
  if (!err) return new GeoError('UNAVAILABLE', t('error.locationUnavailable'));
  if (err.code === 1) return new GeoError(GEO.DENIED, t('error.locationDenied'));
  if (err.code === 2) return new GeoError(GEO.UNAVAILABLE, t('error.locationUnavailable'));
  if (err.code === 3) return new GeoError(GEO.TIMEOUT, t('error.locationTimeout'));
  return new GeoError('UNAVAILABLE', t('error.locationUnavailable'));
}

/** One position request. Call inside a user gesture so browsers show the prompt. */
export function getPosition({ timeout = 12000, maximumAge = 5000, highAccuracy = true } = {}) {
  return new Promise((resolve, reject) => {
    if (!supported()) return reject(new GeoError(GEO.UNSUPPORTED, t('error.locationUnsupported')));
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        rememberDenied(false);
        resolve(toPosition(pos));
      },
      (err) => {
        if (err.code === 1) rememberDenied(true);
        reject(mapError(err));
      },
      { enableHighAccuracy: highAccuracy, timeout, maximumAge }
    );
  });
}

/** Continuous tracking. Returns a cleanup function. */
export function watchPosition(onUpdate, onError, { highAccuracy = true } = {}) {
  if (!supported()) {
    onError?.(new GeoError(GEO.UNSUPPORTED, t('error.locationUnsupported')));
    return () => {};
  }
  const id = navigator.geolocation.watchPosition(
    (pos) => {
      rememberDenied(false);
      onUpdate?.(toPosition(pos));
    },
    (err) => onError?.(mapError(err)),
    { enableHighAccuracy: highAccuracy, maximumAge: 2000, timeout: 15000 }
  );
  return () => navigator.geolocation.clearWatch(id);
}

export function permissionHelp() {
  const ua = navigator.userAgent || '';
  if (/iPhone|iPad|iPod/i.test(ua)) {
    return 'Settings → Safari → Location → Allow. Then reload this page.';
  }
  if (/Android/i.test(ua)) {
    return 'Tap the lock icon in the address bar → Permissions → Location → Allow. Then reload this page.';
  }
  return 'Select the site icon in the address bar → Location → Allow. Then reload this page.';
}

export function accuracyText(meters) {
  if (!Number.isFinite(meters)) return '';
  return `±${Math.round(meters)} m`;
}
