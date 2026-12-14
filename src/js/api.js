import { CONFIG, apiConfigured, liveConfigured } from './config.js';
import { accessToken } from './auth.js';
import { t } from './i18n.js';

export class ApiError extends Error {
  constructor(message, code = 'API_ERROR', status = 0) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
    this.retryable = status === 0 || status === 408 || status === 429 || status >= 500;
  }
}

const CODE_MESSAGES = {
  NOT_CONFIGURED: 'error.notConfigured',
  NETWORK: 'error.network',
  TIMEOUT: 'error.timeout',
  AUTH_REQUIRED: 'error.authRequired',
  RATE_LIMITED: 'error.rateLimited',
  INVALID: 'error.invalid',
  AI_NOT_CONFIGURED: 'error.aiNotConfigured'
};

const DEFAULT_TIMEOUT_MS = 15000;

function buildUrl(base, path, query) {
  let url = `${base}${path}`;
  if (query && typeof query === 'object') {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
      if (value === undefined || value === null || value === '') continue;
      params.set(key, String(value));
    }
    const text = params.toString();
    if (text) url += `${url.includes('?') ? '&' : '?'}${text}`;
  }
  return url;
}

/**
 * The API mounts its dataset routes under /api/v1 but its health probe at the
 * service root (/health). Derive the origin instead of guessing a second base.
 */
function originOf(url) {
  try {
    return url ? new URL(url).origin : '';
  } catch {
    return '';
  }
}

/**
 * One HTTP client for every backend call.
 *
 * - JSON in, JSON out, with a safe parse for empty/non-JSON bodies.
 * - Bearer token for authenticated routes.
 * - A real timeout (never a hanging request) and caller cancellation.
 * - Honest errors: a failed request never looks like a success.
 */
export async function request(base, path, options = {}) {
  const {
    method = 'GET',
    body,
    query = null,
    auth = false,
    signal = null,
    timeout = DEFAULT_TIMEOUT_MS,
    headers: extraHeaders = {}
  } = options;

  if (!base) throw new ApiError(t('error.notConfigured'), 'NOT_CONFIGURED');
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new ApiError(t('error.network'), 'NETWORK');
  }

  const headers = { Accept: 'application/json', ...extraHeaders };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (auth) {
    const token = await accessToken();
    if (!token) throw new ApiError(t('error.authRequired'), 'AUTH_REQUIRED', 401);
    headers.Authorization = `Bearer ${token}`;
  }

  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeout);
  const forwardAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) controller.abort();
    else signal.addEventListener('abort', forwardAbort, { once: true });
  }

  try {
    const res = await fetch(buildUrl(base, path, query), {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal,
      credentials: 'omit',
      cache: 'no-store'
    });

    const text = await res.text();
    let payload = null;
    if (text) {
      try {
        payload = JSON.parse(text);
      } catch {
        payload = null;
      }
    }

    if (!res.ok) {
      const code = String(payload?.error || payload?.code || `HTTP_${res.status}`);
      const translated = CODE_MESSAGES[code];
      const message = translated ? t(translated) : payload?.message || payload?.error_description || t('error.server');
      throw new ApiError(message, code, res.status);
    }
    return payload;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    if (err?.name === 'AbortError') {
      if (timedOut) throw new ApiError(t('error.timeout'), 'TIMEOUT', 408);
      throw new ApiError(t('error.cancelled'), 'CANCELLED');
    }
    throw new ApiError(t('error.network'), 'NETWORK');
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', forwardAbort);
  }
}

function client(base) {
  return {
    request: (path, options) => request(base, path, options),
    get: (path, options = {}) => request(base, path, { ...options, method: 'GET' }),
    post: (path, body, options = {}) => request(base, path, { ...options, method: 'POST', body }),
    put: (path, body, options = {}) => request(base, path, { ...options, method: 'PUT', body }),
    patch: (path, body, options = {}) => request(base, path, { ...options, method: 'PATCH', body }),
    delete: (path, options = {}) => request(base, path, { ...options, method: 'DELETE' })
  };
}

const apiClient = client(CONFIG.apiBaseUrl);
const liveClient = client(CONFIG.liveBaseUrl);

export const api = {
  configured: apiConfigured,
  ...apiClient,
  health: (options = {}) => request(originOf(CONFIG.apiBaseUrl), '/health', options),
  transit: (options = {}) => request(CONFIG.apiBaseUrl, '/transit', options),
  stops: (query) => request(CONFIG.apiBaseUrl, '/stops', { query: query ? { q: query } : null }),
  search: (query, options = {}) => request(CONFIG.apiBaseUrl, '/search', { query: { q: query }, ...options }),
  plan: (payload, options = {}) => request(CONFIG.apiBaseUrl, '/plan', { method: 'POST', body: payload, ...options }),
  explain: (payload, options = {}) =>
    request(CONFIG.apiBaseUrl, '/ai/explain-route', { method: 'POST', body: payload, auth: true, ...options }),
  community: (params = '', options = {}) => request(CONFIG.apiBaseUrl, `/community${params}`, options),
  createReport: (report, options = {}) =>
    request(CONFIG.apiBaseUrl, '/community', { method: 'POST', body: report, auth: true, ...options }),
  vote: (id, vote, options = {}) =>
    request(CONFIG.apiBaseUrl, `/community/${encodeURIComponent(id)}/votes`, { method: 'POST', body: { vote }, auth: true, ...options }),
  createRide: (payload, options = {}) =>
    request(CONFIG.apiBaseUrl, '/rides', { method: 'POST', body: payload, auth: true, ...options }),
  myRides: (options = {}) => request(CONFIG.apiBaseUrl, '/rides', { auth: true, ...options }),
  rideStatus: (id, options = {}) => request(CONFIG.apiBaseUrl, `/rides/${encodeURIComponent(id)}`, { auth: true, ...options }),
  cancelRide: (id, reason, options = {}) =>
    request(CONFIG.apiBaseUrl, `/rides/${encodeURIComponent(id)}/cancel`, { method: 'POST', body: { reason }, auth: true, ...options }),
  riderDashboard: (options = {}) => request(CONFIG.apiBaseUrl, '/riders/me', { auth: true, ...options }),
  riderAvailability: (payload, options = {}) =>
    request(CONFIG.apiBaseUrl, '/riders/availability', { method: 'POST', body: payload, auth: true, ...options }),
  riderRespond: (id, action, options = {}) =>
    request(CONFIG.apiBaseUrl, `/riders/requests/${encodeURIComponent(id)}/${action === 'accept' ? 'accept' : 'decline'}`, {
      method: 'POST',
      body: {},
      auth: true,
      ...options
    })
};

export const live = {
  configured: liveConfigured,
  ...liveClient,
  health: (options = {}) => request(CONFIG.liveBaseUrl, '/health', options),
  presence: (payload, options = {}) =>
    request(CONFIG.liveBaseUrl, '/api/live/presence', { method: 'POST', body: payload, auth: true, ...options }),
  location: (payload, options = {}) =>
    request(CONFIG.liveBaseUrl, '/api/live/location', { method: 'POST', body: payload, auth: true, ...options }),
  nearby: (options = {}) => request(CONFIG.liveBaseUrl, '/api/live/nearby', { auth: true, ...options }),
  rideState: (id, options = {}) =>
    request(CONFIG.liveBaseUrl, `/api/live/rides/${encodeURIComponent(id)}`, { auth: true, ...options }),
  rideLocation: (id, payload, options = {}) =>
    request(CONFIG.liveBaseUrl, `/api/live/rides/${encodeURIComponent(id)}/location`, {
      method: 'POST',
      body: payload,
      auth: true,
      ...options
    })
};
