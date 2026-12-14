import { CONFIG, apiConfigured, liveConfigured } from './config.js';
import { accessToken } from './auth.js';
import { t } from './i18n.js';

export class ApiError extends Error {
  constructor(message, code = 'API_ERROR', status = 0) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
  }
}

const MESSAGES = {
  NOT_CONFIGURED: 'error.notConfigured',
  NETWORK: 'error.network',
  TIMEOUT: 'error.timeout',
  AUTH_REQUIRED: 'error.authRequired',
  RATE_LIMITED: 'error.rateLimited',
  INVALID: 'error.invalid',
  AI_NOT_CONFIGURED: 'error.aiNotConfigured'
};

async function request(base, path, { method = 'GET', body, auth = false } = {}) {
  if (!base) throw new ApiError(t('error.notConfigured'), 'NOT_CONFIGURED');
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (auth) {
    const token = await accessToken();
    if (!token) throw new ApiError(t('error.authRequired'), 'AUTH_REQUIRED', 401);
    headers.Authorization = `Bearer ${token}`;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetch(`${base}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal,
      credentials: 'omit'
    });
    const text = await res.text();
    let payload = null;
    try {
      payload = text ? JSON.parse(text) : null;
    } catch {
      payload = null;
    }
    if (!res.ok) {
      const code = payload?.error || `HTTP_${res.status}`;
      if (payload?.code && MESSAGES[payload.code]) {
        throw new ApiError(t(MESSAGES[payload.code]), payload.code, res.status);
      }
      throw new ApiError(payload?.message || t('error.server'), code, res.status);
    }
    return payload;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    if (err.name === 'AbortError') throw new ApiError(t('error.timeout'), 'TIMEOUT');
    throw new ApiError(t('error.network'), 'NETWORK');
  } finally {
    clearTimeout(timer);
  }
}

export const api = {
  configured: apiConfigured,
  health: () => request(CONFIG.apiBaseUrl, '/health'),
  transit: () => request(CONFIG.apiBaseUrl, '/transit'),
  stops: (query) => request(CONFIG.apiBaseUrl, `/stops${query ? `?q=${encodeURIComponent(query)}` : ''}`),
  search: (query) => request(CONFIG.apiBaseUrl, `/search?q=${encodeURIComponent(query)}`),
  plan: (payload) => request(CONFIG.apiBaseUrl, '/plan', { method: 'POST', body: payload }),
  explain: (payload) => request(CONFIG.apiBaseUrl, '/ai/explain-route', { method: 'POST', body: payload, auth: true }),
  community: (params = '') => request(CONFIG.apiBaseUrl, `/community${params}`),
  createReport: (report) => request(CONFIG.apiBaseUrl, '/community', { method: 'POST', body: report, auth: true }),
  vote: (id, vote) => request(CONFIG.apiBaseUrl, `/community/${encodeURIComponent(id)}/votes`, { method: 'POST', body: { vote }, auth: true }),
  createRide: (payload) => request(CONFIG.apiBaseUrl, '/rides', { method: 'POST', body: payload, auth: true }),
  myRides: () => request(CONFIG.apiBaseUrl, '/rides', { auth: true }),
  rideStatus: (id) => request(CONFIG.apiBaseUrl, `/rides/${encodeURIComponent(id)}`, { auth: true }),
  cancelRide: (id, reason) => request(CONFIG.apiBaseUrl, `/rides/${encodeURIComponent(id)}/cancel`, { method: 'POST', body: { reason }, auth: true }),
  riderDashboard: () => request(CONFIG.apiBaseUrl, '/riders/me', { auth: true }),
  riderAvailability: (payload) => request(CONFIG.apiBaseUrl, '/riders/availability', { method: 'POST', body: payload, auth: true }),
  riderRespond: (id, action) =>
    request(CONFIG.apiBaseUrl, `/riders/requests/${encodeURIComponent(id)}/${action === 'accept' ? 'accept' : 'decline'}`, {
      method: 'POST',
      body: {},
      auth: true
    })
};

export const live = {
  configured: liveConfigured,
  health: () => request(CONFIG.liveBaseUrl, '/health'),
  presence: (payload) => request(CONFIG.liveBaseUrl, '/api/live/presence', { method: 'POST', body: payload, auth: true }),
  location: (payload) => request(CONFIG.liveBaseUrl, '/api/live/location', { method: 'POST', body: payload, auth: true }),
  nearby: () => request(CONFIG.liveBaseUrl, '/api/live/nearby', { auth: true }),
  rideState: (id) => request(CONFIG.liveBaseUrl, `/api/live/rides/${encodeURIComponent(id)}`, { auth: true }),
  rideLocation: (id, payload) => request(CONFIG.liveBaseUrl, `/api/live/rides/${encodeURIComponent(id)}/location`, { method: 'POST', body: payload, auth: true })
};
